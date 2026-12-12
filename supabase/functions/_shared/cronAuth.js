// Cron and other server jobs call DataGolf functions with a secret.
// The public anon key is a JWT, so the gateway's verify_jwt check lets it
// through. Matching the bearer to the function's own secret keys stops that
// before any DataGolf call. Nothing here is logged.

const BEARER = /^Bearer\s+(\S+)\s*$/i;

export function bearerToken(req) {
  const header = req.headers?.get?.("Authorization") || "";
  const match = header.match(BEARER);
  return match?.[1] || "";
}

function pushSecret(secrets, value) {
  if (typeof value === "string" && value.length >= 20) secrets.push(value);
}

// SUPABASE_SERVICE_ROLE_KEY is the legacy service-role JWT.
// SUPABASE_SECRET_KEYS is a JSON object of sb_secret_ keys, keyed by name.
export function serviceSecretsFromEnv(env) {
  const secrets = [];
  pushSecret(secrets, env?.get?.("SUPABASE_SERVICE_ROLE_KEY"));
  const raw = env?.get?.("SUPABASE_SECRET_KEYS");
  if (!raw) return secrets;
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === "object") {
      for (const value of Object.values(parsed)) pushSecret(secrets, value);
    }
  } catch {
    // Not a JSON map. Ignore it rather than treating the raw text as a key.
  }
  return secrets;
}

export function serviceSecrets() {
  return serviceSecretsFromEnv(globalThis.Deno?.env);
}

function timingSafeEqual(left, right) {
  const encoder = new TextEncoder();
  const a = encoder.encode(left);
  const b = encoder.encode(right);
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a[i] ^ b[i];
  return diff === 0;
}

export function isTrustedServiceCaller(req, secrets) {
  if (!secrets?.length) return false;
  const candidates = [];
  const bearer = bearerToken(req);
  if (bearer) candidates.push(bearer);
  const apiKey = req.headers?.get?.("apikey") || "";
  if (apiKey && apiKey !== bearer) candidates.push(apiKey);
  for (const candidate of candidates) {
    for (const secret of secrets) {
      if (timingSafeEqual(candidate, secret)) return true;
    }
  }
  return false;
}
