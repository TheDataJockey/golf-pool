// ============================================================
// route.js
// ------------------------------------------------------------
// The site has no router library. main.jsx uses this to decide
// which screen to mount. Matching is exact on purpose: a pool
// slug or invite code that merely contains "pick" must not open
// the emailed pick page.
// ============================================================

export const JOIN_CODE_KEY = "baggers.join";
export const POOL_STORAGE_KEY = "baggers.pool";

export function resolveRoute(pathname) {
  const raw = pathname || "/";
  const path = raw.length > 1 ? raw.replace(/\/+$/, "") : raw;
  if (path === "/pick") return { kind: "pick" };
  const join = path.match(/^\/join\/([^/]+)$/);
  if (join) return { kind: "join", code: decodeURIComponent(join[1]) };
  return { kind: "app" };
}

export function storeJoinCode(code) {
  if (!code || typeof sessionStorage === "undefined") return;
  sessionStorage.setItem(JOIN_CODE_KEY, code);
}

export function readJoinCode() {
  if (typeof sessionStorage === "undefined") return null;
  return sessionStorage.getItem(JOIN_CODE_KEY);
}

export function clearJoinCode() {
  if (typeof sessionStorage === "undefined") return;
  sessionStorage.removeItem(JOIN_CODE_KEY);
}
