// ============================================================
// accounts.js
// ------------------------------------------------------------
// Create-account helpers. Pure functions plus one thin wrapper
// around supabase.auth.signUp, so the rules are unit-tested.
//
// Flow: person fills name / email / password -> signUp sends a
// confirmation email -> the link opens baggersgolf.com/join/<code>
// (or just baggersgolf.com) -> first sign-in runs claim_profile
// with the saved name -> a saved invite code joins the pool.
// ============================================================

import { publicErrorMessage } from "./publicCopy.js";

export const SITE_URL = "https://baggersgolf.com";

// The invite link should match the site the person is actually on,
// including the demo and preview hosts. Fall back to the live site
// when there is no browser location.
export function currentSiteOrigin(loc = typeof window === "undefined" ? undefined : window.location) {
  const origin = loc?.origin;
  if (typeof origin === "string" && /^https?:\/\//.test(origin)) return origin.replace(/\/$/, "");
  return SITE_URL;
}
export const MIN_PASSWORD = 8;

const EMAIL_PATTERN = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

// Returns an error string for the first problem, or null if the form is fine.
export function validateSignup({ name, email, password, confirm }) {
  if (!String(name || "").trim()) return "Enter your name.";
  if (!EMAIL_PATTERN.test(String(email || "").trim())) return "Enter a valid email address.";
  if (String(password || "").length < MIN_PASSWORD) return `Use at least ${MIN_PASSWORD} characters for your password.`;
  if (password !== confirm) return "The two passwords don't match.";
  return null;
}

// Where the confirmation link sends them. Keeps the invite code so the
// pool can be joined even if the email opens on another device.
export function signupRedirect(code) {
  const clean = String(code || "").trim();
  if (!clean || clean === "enter") return `${SITE_URL}/`;
  return `${SITE_URL}/join/${encodeURIComponent(clean)}`;
}

// The name saved on the login at sign-up. claim_profile uses it when it
// has to create a brand-new profile.
export function nameFromUser(user) {
  const raw = user?.user_metadata?.name;
  const name = typeof raw === "string" ? raw.trim() : "";
  return name || null;
}

// Turn a signUp result into something the screen can show.
//   kind: "confirm" | "signedin" | "exists" | "disabled" | "weak" | "rate" | "demo" | "error"
export function interpretSignUp({ data, error } = {}) {
  if (error) {
    const code = String(error.code || "");
    const text = String(error.message || "");
    if (code === "demo_unavailable") {
      return { kind: "demo", message: text || "Creating an account isn't available in the demo." };
    }
    if (code === "signup_disabled" || /sign-?ups? (is|are)? ?(not allowed|disabled)/i.test(text)) {
      return { kind: "disabled", message: "New sign-ups are turned off right now. Ask your commissioner to add you." };
    }
    if (code === "user_already_exists" || code === "email_exists" || /already (been )?registered|already exists/i.test(text)) {
      return { kind: "exists", message: "That email already has an account." };
    }
    if (code === "weak_password" || /password.*(weak|short|at least|characters|easy|pwned|compromised)/i.test(text)) {
      return { kind: "weak", message: publicErrorMessage(text, `Pick a stronger password (at least ${MIN_PASSWORD} characters).`) };
    }
    if (error.status === 429 || code === "over_email_send_rate_limit" || code === "over_request_rate_limit" || /rate limit/i.test(text)) {
      return { kind: "rate", message: "Too many sign-up emails right now. Wait a few minutes and try again." };
    }
    return { kind: "error", message: publicErrorMessage(text, "Couldn't create the account. Try again.") };
  }
  // With email confirmation on, Supabase answers "ok" for an address that already
  // has an account, but the returned user has no identities. Treat that as exists.
  if (Array.isArray(data?.user?.identities) && data.user.identities.length === 0) {
    return { kind: "exists", message: "That email already has an account." };
  }
  if (data?.session) return { kind: "signedin", message: "" };
  return { kind: "confirm", message: "Check your email to confirm your account." };
}

export async function createAccount(supabase, { name, email, password, code }) {
  const problem = validateSignup({ name, email, password, confirm: password });
  if (problem) return { kind: "error", message: problem };
  const result = await supabase.auth.signUp({
    email: String(email).trim(),
    password,
    options: {
      data: { name: String(name).trim() },
      emailRedirectTo: signupRedirect(code),
    },
  });
  return interpretSignUp(result);
}

// Supabase puts failures from an email link in the URL hash, for example
// #error=access_denied&error_code=otp_expired&error_description=...
export function authErrorFromHash(hash) {
  const raw = String(hash || "").replace(/^#/, "");
  if (!raw.includes("error")) return "";
  const params = new URLSearchParams(raw);
  if (!params.get("error")) return "";
  if (params.get("error_code") === "otp_expired") {
    return "That email link has expired. Sign in, or use Forgot Password to get a new one.";
  }
  return params.get("error_description") || "That email link didn't work. Try signing in.";
}
