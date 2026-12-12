import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  MIN_PASSWORD,
  authErrorFromHash,
  createAccount,
  interpretSignUp,
  nameFromUser,
  currentSiteOrigin,
  signupRedirect,
  validateSignup,
} from "./accounts.js";
import { JOIN_AUTO_KEY, clearJoinCode, readJoinAuto, readJoinCode, storeJoinCode } from "./route.js";
import { createDemoClient } from "../demo/demoClient.js";

const good = { name: "Sam", email: "sam@example.com", password: "longenough1", confirm: "longenough1" };

describe("validateSignup", () => {
  it("accepts a complete form", () => {
    expect(validateSignup(good)).toBeNull();
  });
  it("requires a name, a valid email, a long password and a matching confirmation", () => {
    expect(validateSignup({ ...good, name: "  " })).toMatch(/name/i);
    expect(validateSignup({ ...good, email: "nope" })).toMatch(/email/i);
    expect(validateSignup({ ...good, password: "short", confirm: "short" })).toMatch(String(MIN_PASSWORD));
    expect(validateSignup({ ...good, confirm: "different1" })).toMatch(/match/i);
  });
});

describe("signupRedirect", () => {
  it("returns to baggersgolf.com and keeps the invite code", () => {
    expect(signupRedirect("pickens")).toBe("https://baggersgolf.com/join/pickens");
    expect(signupRedirect("a b")).toBe("https://baggersgolf.com/join/a%20b");
    expect(signupRedirect(null)).toBe("https://baggersgolf.com/");
    expect(signupRedirect("enter")).toBe("https://baggersgolf.com/");
  });
});

describe("currentSiteOrigin", () => {
  it("uses the page origin and falls back to the live site", () => {
    expect(currentSiteOrigin({ origin: "http://localhost:5173" })).toBe("http://localhost:5173");
    expect(currentSiteOrigin({ origin: "https://golf-pool-zeta.vercel.app" })).toBe("https://golf-pool-zeta.vercel.app");
    expect(currentSiteOrigin(undefined)).toBe("https://baggersgolf.com");
    expect(currentSiteOrigin({ origin: "" })).toBe("https://baggersgolf.com");
  });
});

describe("nameFromUser", () => {
  it("reads the sign-up name from user_metadata", () => {
    expect(nameFromUser({ user_metadata: { name: " Sam " } })).toBe("Sam");
    expect(nameFromUser({ user_metadata: {} })).toBeNull();
    expect(nameFromUser(null)).toBeNull();
  });
});

describe("interpretSignUp", () => {
  it("says check your email when confirmation is pending", () => {
    const out = interpretSignUp({ data: { user: { identities: [{ id: 1 }] }, session: null }, error: null });
    expect(out.kind).toBe("confirm");
    expect(out.message).toMatch(/check your email/i);
  });
  it("detects a signed-in result (confirmation off)", () => {
    expect(interpretSignUp({ data: { user: {}, session: {} }, error: null }).kind).toBe("signedin");
  });
  it("detects an already registered email, both ways Supabase reports it", () => {
    expect(interpretSignUp({ data: { user: { identities: [] }, session: null }, error: null }).kind).toBe("exists");
    expect(interpretSignUp({ data: {}, error: { code: "user_already_exists", message: "User already registered" } }).kind).toBe("exists");
    expect(interpretSignUp({ data: {}, error: { message: "User already registered" } }).kind).toBe("exists");
  });
  it("detects sign-up disabled and points at the commissioner", () => {
    const out = interpretSignUp({ data: {}, error: { code: "signup_disabled", message: "Signups not allowed for this instance" } });
    expect(out.kind).toBe("disabled");
    expect(out.message).toMatch(/commissioner/i);
  });
  it("detects weak passwords and rate limits", () => {
    expect(interpretSignUp({ data: {}, error: { code: "weak_password", message: "Password should be at least 8 characters." } }).kind).toBe("weak");
    expect(interpretSignUp({ data: {}, error: { status: 429, code: "over_email_send_rate_limit", message: "email rate limit exceeded" } }).kind).toBe("rate");
  });
  it("falls back to the server message", () => {
    expect(interpretSignUp({ data: {}, error: { message: "boom" } })).toEqual({ kind: "error", message: "boom" });
  });
});

describe("createAccount", () => {
  it("calls signUp with the name, redirect and trimmed email", async () => {
    const signUp = vi.fn().mockResolvedValue({ data: { user: { identities: [{}] }, session: null }, error: null });
    const out = await createAccount({ auth: { signUp } }, { name: " Sam ", email: " sam@example.com ", password: "longenough1", code: "pickens" });
    expect(out.kind).toBe("confirm");
    expect(signUp).toHaveBeenCalledWith({
      email: "sam@example.com",
      password: "longenough1",
      options: { data: { name: "Sam" }, emailRedirectTo: "https://baggersgolf.com/join/pickens" },
    });
  });
  it("does not call signUp when the form is invalid", async () => {
    const signUp = vi.fn();
    const out = await createAccount({ auth: { signUp } }, { name: "", email: "x@y.co", password: "longenough1", code: null });
    expect(out.kind).toBe("error");
    expect(signUp).not.toHaveBeenCalled();
  });
});

describe("authErrorFromHash", () => {
  it("explains an expired link and ignores normal hashes", () => {
    expect(authErrorFromHash("#error=access_denied&error_code=otp_expired&error_description=x")).toMatch(/expired/i);
    expect(authErrorFromHash("#error=access_denied&error_description=Nope")).toBe("Nope");
    expect(authErrorFromHash("#access_token=abc&type=signup")).toBe("");
    expect(authErrorFromHash("")).toBe("");
  });
});

describe("saved invite code and auto-join flag", () => {
  let store;
  beforeEach(() => {
    store = new Map();
    vi.stubGlobal("sessionStorage", {
      getItem: key => (store.has(key) ? store.get(key) : null),
      setItem: (key, value) => store.set(key, String(value)),
      removeItem: key => store.delete(key),
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it("only auto-joins when the code came from a sign-up confirmation", () => {
    storeJoinCode("pickens");
    expect(readJoinCode()).toBe("pickens");
    expect(readJoinAuto()).toBe(false);
    storeJoinCode("pickens", { auto: true });
    expect(readJoinAuto()).toBe(true);
  });
  it("clears both together", () => {
    storeJoinCode("pickens", { auto: true });
    clearJoinCode();
    expect(readJoinCode()).toBeNull();
    expect(store.has(JOIN_AUTO_KEY)).toBe(false);
  });
});

describe("demo client", () => {
  it("answers signUp in memory, with no network", async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    const client = createDemoClient();
    const out = interpretSignUp(await client.auth.signUp({ email: "a@b.co", password: "x" }));
    expect(out.kind).toBe("demo");
    expect(fetchSpy).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });
});
