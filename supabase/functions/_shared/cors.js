// Shared browser CORS for every edge function.
// OPTIONS is answered here, before auth, DataGolf, or Resend.

const EXACT_ORIGINS = new Set([
  "https://baggersgolf.com",
  "https://baggers-golf-demo.vercel.app",
]);

export const ALLOW_HEADERS = "authorization, x-client-info, apikey, content-type, x-region";
export const ALLOW_METHODS = "GET, POST, OPTIONS";

export function isAllowedOrigin(origin) {
  if (!origin || typeof origin !== "string") return false;
  if (EXACT_ORIGINS.has(origin)) return true;
  let url;
  try {
    url = new URL(origin);
  } catch {
    return false;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return false;
  return url.hostname === "localhost" || url.hostname === "127.0.0.1";
}

export function corsHeaders(origin) {
  const headers = {
    "Access-Control-Allow-Headers": ALLOW_HEADERS,
    "Access-Control-Allow-Methods": ALLOW_METHODS,
    Vary: "Origin",
  };
  if (isAllowedOrigin(origin)) headers["Access-Control-Allow-Origin"] = origin;
  return headers;
}

export function withCors(req, response) {
  const headers = new Headers(response.headers);
  for (const [key, value] of Object.entries(corsHeaders(req.headers.get("Origin")))) {
    headers.set(key, value);
  }
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

// Preflight returns before `handler` runs. Every function goes through this.
export async function handleEdgeRequest(req, handler) {
  if (req.method === "OPTIONS") {
    return new Response("ok", { status: 200, headers: corsHeaders(req.headers.get("Origin")) });
  }
  const response = await handler(req);
  return withCors(req, response);
}

export function serveEdge(handler) {
  const serve = globalThis.Deno?.serve;
  if (typeof serve !== "function") throw new Error("serveEdge runs inside a Supabase edge function");
  return serve(req => handleEdgeRequest(req, handler));
}
