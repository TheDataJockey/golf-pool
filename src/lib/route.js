// ============================================================
// route.js
// ------------------------------------------------------------
// The site has no router library. main.jsx uses this to decide
// which screen to mount. Matching is exact on purpose: a pool
// slug or invite code that merely contains "pick" must not open
// the emailed pick page. /reminders/off is the unsubscribe link.
// ============================================================

export const JOIN_CODE_KEY = "baggers.join";
export const JOIN_AUTO_KEY = "baggers.join.auto";
export const POOL_STORAGE_KEY = "baggers.pool";

// `hash` is window.location.hash. When someone confirms a new account,
// Supabase sends them to /join/<code>#access_token=...&type=signup.
// That arrival means "they just created this account from an invite",
// so the app joins the pool for them instead of asking again.
export function resolveRoute(pathname, hash = "") {
  const raw = pathname || "/";
  const path = raw.length > 1 ? raw.replace(/\/+$/, "") : raw;
  if (path === "/pick") return { kind: "pick" };
  if (path === "/reminders/off") return { kind: "reminders" };
  const join = path.match(/^\/join\/([^/]+)$/);
  if (join) {
    return { kind: "join", code: decodeURIComponent(join[1]), fromSignup: /(^|[#&])type=signup(&|$)/.test(hash || "") };
  }
  return { kind: "app" };
}

export function storeJoinCode(code, { auto = false } = {}) {
  if (!code || typeof sessionStorage === "undefined") return;
  sessionStorage.setItem(JOIN_CODE_KEY, code);
  if (auto) sessionStorage.setItem(JOIN_AUTO_KEY, "1");
}

export function readJoinAuto() {
  if (typeof sessionStorage === "undefined") return false;
  return sessionStorage.getItem(JOIN_AUTO_KEY) === "1";
}

export function readJoinCode() {
  if (typeof sessionStorage === "undefined") return null;
  return sessionStorage.getItem(JOIN_CODE_KEY);
}

export function clearJoinCode() {
  if (typeof sessionStorage === "undefined") return;
  sessionStorage.removeItem(JOIN_CODE_KEY);
  sessionStorage.removeItem(JOIN_AUTO_KEY);
}
