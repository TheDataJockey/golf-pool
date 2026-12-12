import { describe, expect, it } from "vitest";
import { isTrustedServiceCaller, serviceSecretsFromEnv } from "./cronAuth.js";

const SERVICE_JWT = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJyb2xlIjoic2VydmljZV9yb2xlIn0.signature";
const ANON_JWT = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJyb2xlIjoiYW5vbiJ9.signature";
const USER_JWT = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJyb2xlIjoiYXV0aGVudGljYXRlZCJ9.signature";
const SECRET = "sb_secret_test_key_0123456789abcd";

function request(headers) {
  return new Request("https://baggersgolf.com/functions/v1/get-live-positions", { headers });
}

describe("service caller check", () => {
  it("reads the legacy service key and every named secret key", () => {
    const secrets = serviceSecretsFromEnv({
      get(name) {
        if (name === "SUPABASE_SERVICE_ROLE_KEY") return SERVICE_JWT;
        if (name === "SUPABASE_SECRET_KEYS") return JSON.stringify({ default: SECRET, billing: "sb_secret_other_key_0123456789" });
        return undefined;
      },
    });
    expect(secrets).toEqual([SERVICE_JWT, SECRET, "sb_secret_other_key_0123456789"]);
  });

  it("ignores a secret map that is not JSON and ignores short values", () => {
    const secrets = serviceSecretsFromEnv({
      get(name) {
        if (name === "SUPABASE_SERVICE_ROLE_KEY") return "too-short";
        if (name === "SUPABASE_SECRET_KEYS") return "not-json";
        return undefined;
      },
    });
    expect(secrets).toEqual([]);
  });

  it("accepts the service JWT or a matching secret key, and rejects the anon key", () => {
    const secrets = [SERVICE_JWT, SECRET];
    expect(isTrustedServiceCaller(request({ Authorization: `Bearer ${SERVICE_JWT}` }), secrets)).toBe(true);
    expect(isTrustedServiceCaller(request({ Authorization: `Bearer ${SECRET}` }), secrets)).toBe(true);
    expect(isTrustedServiceCaller(request({ apikey: SECRET }), secrets)).toBe(true);
    expect(isTrustedServiceCaller(request({ Authorization: `Bearer ${ANON_JWT}`, apikey: ANON_JWT }), secrets)).toBe(false);
    expect(isTrustedServiceCaller(request({ Authorization: `Bearer ${USER_JWT}` }), secrets)).toBe(false);
    expect(isTrustedServiceCaller(request({ Authorization: "Bearer sb_secret_not_the_real_one_xxxxx" }), secrets)).toBe(false);
    expect(isTrustedServiceCaller(request({}), secrets)).toBe(false);
    expect(isTrustedServiceCaller(request({ Authorization: `Bearer ${SECRET}` }), [])).toBe(false);
  });
});
