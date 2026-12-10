import { describe, expect, it } from "vitest";
import { handleEdgeRequest } from "./cors.js";
import { handlePoolInvites } from "../send-pool-invites/handler.js";

function inviteRequest(method, origin, headers = {}, body) {
  return new Request("https://baggersgolf.com/functions/v1/send-pool-invites", {
    method,
    headers: { Origin: origin, ...headers },
    body,
  });
}

function trackingDeps() {
  const calls = [];
  return {
    calls,
    supabaseUrl: "http://127.0.0.1:54321",
    anonKey: "anon",
    resendApiKey: "re_test",
    createClient() {
      calls.push("client");
      throw new Error("client should not be created");
    },
    fetchImpl() {
      calls.push("resend");
      throw new Error("resend should not be called");
    },
  };
}

describe("edge CORS", () => {
  it("answers OPTIONS without running the invite handler", async () => {
    const deps = trackingDeps();
    let ran = false;
    const response = await handleEdgeRequest(
      inviteRequest("OPTIONS", "http://localhost:5173", { "Access-Control-Request-Method": "POST" }),
      (req) => {
        ran = true;
        return handlePoolInvites(req, deps);
      },
    );
    expect(ran).toBe(false);
    expect(deps.calls).toEqual([]);
    expect(response.status).toBe(200);
    expect(await response.text()).toBe("ok");
    expect(response.headers.get("Access-Control-Allow-Origin")).toBe("http://localhost:5173");
    expect(response.headers.get("Access-Control-Allow-Headers")).toContain("authorization");
    expect(response.headers.get("Access-Control-Allow-Methods")).toContain("POST");
    expect(response.headers.get("Access-Control-Allow-Methods")).toContain("OPTIONS");
  });

  it("allows the production and demo origins", async () => {
    for (const origin of ["https://baggersgolf.com", "https://baggers-golf-demo.vercel.app", "http://127.0.0.1:5173"]) {
      const response = await handleEdgeRequest(
        inviteRequest("OPTIONS", origin),
        () => { throw new Error("handler ran"); },
      );
      expect(response.headers.get("Access-Control-Allow-Origin")).toBe(origin);
    }
    const blocked = await handleEdgeRequest(
      inviteRequest("OPTIONS", "https://evil.example"),
      () => { throw new Error("handler ran"); },
    );
    expect(blocked.status).toBe(200);
    expect(await blocked.text()).toBe("ok");
    expect(blocked.headers.get("Access-Control-Allow-Origin")).toBe(null);
  });

  it("rejects a POST that has no JWT before any side effect", async () => {
    const deps = trackingDeps();
    const response = await handleEdgeRequest(
      inviteRequest("POST", "https://baggersgolf.com", { "Content-Type": "application/json" }, JSON.stringify({
        pool_id: "pool-1",
        emails: ["sam@example.com"],
      })),
      (req) => handlePoolInvites(req, deps),
    );
    expect(response.status).toBe(401);
    expect(deps.calls).toEqual([]);
    expect(response.headers.get("Access-Control-Allow-Origin")).toBe("https://baggersgolf.com");
    const body = await response.json();
    expect(body.error).toMatch(/sign in/i);
  });

  it("rejects a secret key and accepts a JWT-shaped bearer", async () => {
    const secret = trackingDeps();
    const denied = await handleEdgeRequest(
      inviteRequest("POST", "https://baggers-golf-demo.vercel.app", {
        Authorization: "Bearer sb_secret_example",
        "Content-Type": "application/json",
      }, JSON.stringify({ pool_id: "pool-1", emails: ["sam@example.com"] })),
      (req) => handlePoolInvites(req, secret),
    );
    expect(denied.status).toBe(401);
    expect(secret.calls).toEqual([]);

    const calls = [];
    const query = (data) => {
      const builder = {
        select() { return builder; },
        eq() { return builder; },
        then(resolve, reject) {
          return Promise.resolve({ data, error: null }).then(resolve, reject);
        },
      };
      return builder;
    };
    const response = await handleEdgeRequest(
      inviteRequest("POST", "https://baggersgolf.com", {
        Authorization: "Bearer aaa.bbb.ccc",
        "Content-Type": "application/json",
      }, JSON.stringify({ pool_id: "pool-1", emails: ["sam@example.com"] })),
      (req) => handlePoolInvites(req, {
        supabaseUrl: "http://127.0.0.1:54321",
        anonKey: "anon",
        resendApiKey: "re_test",
        createClient() {
          calls.push("client");
          return {
            rpc: async () => ({ data: [{ outcome: "already_member", email: "sam@example.com" }], error: null }),
            from(table) {
              calls.push(table);
              return query(table === "my_profile" ? [{ name: "Alex" }] : [{ invite_code: "pickens", name: "Tuesday" }]);
            },
          };
        },
        fetchImpl() {
          calls.push("resend");
          return { ok: true };
        },
      }),
    );
    expect(response.status).toBe(200);
    expect(calls).toContain("client");
    expect(calls).not.toContain("resend");
    const body = await response.json();
    expect(body.results).toEqual([{ outcome: "already_member" }]);
  });
});
