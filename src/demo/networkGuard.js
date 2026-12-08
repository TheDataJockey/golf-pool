// ============================================================
// networkGuard.js
// ------------------------------------------------------------
// Last line of defense for the demo. If any leftover call still
// tries to reach Supabase, Datagolf, or Resend, it is answered
// locally and never leaves the browser.
// ============================================================

const BLOCKED_HOSTS = ["supabase.co", "supabase.in", "datagolf.com", "resend.com"];

export function isBlockedDemoUrl(url) {
  if (!url) return false;
  let host = "";
  try {
    host = new URL(String(url), "http://demo.local").hostname.toLowerCase();
  } catch {
    return false;
  }
  return BLOCKED_HOSTS.some(blocked => host === blocked || host.endsWith(`.${blocked}`));
}

export function installDemoFetchGuard() {
  const original = globalThis.fetch?.bind(globalThis);
  globalThis.fetch = async (input, init) => {
    const url = typeof input === "string" ? input : input?.url;
    if (isBlockedDemoUrl(url)) {
      return new Response(JSON.stringify({ ok: true, demo: true }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }
    if (!original) throw new Error("fetch is unavailable");
    return original(input, init);
  };
}
