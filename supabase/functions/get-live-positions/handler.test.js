import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { handleEdgeRequest } from "../_shared/cors.js";
import { handleLivePositions, LIVE_FRESH_SECONDS } from "./handler.js";

const SECRET = "sb_secret_test_key_0123456789abcd";
const ANON_JWT = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJyb2xlIjoiYW5vbiJ9.signature";

function request(method, origin, headers = {}) {
  return new Request("https://iijfldracspwgezcwhtg.supabase.co/functions/v1/get-live-positions", {
    method,
    headers: { Origin: origin, ...headers },
  });
}

function deps(overrides = {}) {
  const calls = [];
  const base = {
    calls,
    secrets: [SECRET],
    serviceClient() {
      calls.push("client");
      throw new Error("service client should not be created");
    },
    findTournamentWindow() {
      calls.push("window");
      throw new Error("window should not be read");
    },
    claimJob() {
      calls.push("claim");
      throw new Error("claim should not run");
    },
    datagolfGet() {
      calls.push("datagolf");
      throw new Error("DataGolf should not be called");
    },
  };
  return { ...base, ...overrides, calls };
}

describe("get-live-positions", () => {
  it("keeps the gateway JWT check on", () => {
    const toml = readFileSync("supabase/config.toml", "utf8");
    const block = toml.split("[functions.get-live-positions]")[1].split("\n[")[0];
    expect(block).toMatch(/verify_jwt\s*=\s*true/);
  });

  it("answers OPTIONS for the pool origins and does no work", async () => {
    for (const origin of ["https://baggersgolf.com", "https://baggers-golf-demo.vercel.app", "http://localhost:5173"]) {
      const used = deps();
      const response = await handleEdgeRequest(
        request("OPTIONS", origin),
        (req) => handleLivePositions(req, used),
      );
      expect(response.status).toBe(200);
      expect(response.headers.get("Access-Control-Allow-Origin")).toBe(origin);
      expect(used.calls).toEqual([]);
    }
    const blocked = deps();
    const response = await handleEdgeRequest(
      request("OPTIONS", "https://evil.example"),
      (req) => handleLivePositions(req, blocked),
    );
    expect(response.headers.get("Access-Control-Allow-Origin")).toBe(null);
    expect(blocked.calls).toEqual([]);
  });

  it("rejects the anon JWT before any database or DataGolf call", async () => {
    const used = deps();
    const response = await handleEdgeRequest(
      request("POST", "https://baggersgolf.com", { Authorization: `Bearer ${ANON_JWT}`, apikey: ANON_JWT }),
      (req) => handleLivePositions(req, used),
    );
    expect(response.status).toBe(401);
    expect(response.headers.get("Access-Control-Allow-Origin")).toBe("https://baggersgolf.com");
    expect(used.calls).toEqual([]);
    expect(await response.json()).toEqual({ error: "not authorized" });
  });

  it("skips DataGolf when no event is live and when a refresh is still fresh", async () => {
    const idle = deps({
      serviceClient() {
        idle.calls.push("client");
        return { from() { throw new Error("no query"); } };
      },
      async findTournamentWindow() {
        idle.calls.push("window");
        return null;
      },
    });
    const idleResponse = await handleLivePositions(
      request("POST", "https://baggersgolf.com", { Authorization: `Bearer ${SECRET}` }),
      idle,
    );
    expect(idleResponse.status).toBe(200);
    expect(await idleResponse.json()).toEqual({ message: "No active tournament" });
    expect(idle.calls).toEqual(["client", "window"]);

    const fresh = deps({
      serviceClient() {
        fresh.calls.push("client");
        return {};
      },
      async findTournamentWindow() {
        fresh.calls.push("window");
        return { id: "t1", name: "Sony Open", datagolf_event_id: 10 };
      },
      async claimJob(_supabase, job, seconds) {
        fresh.calls.push(`claim:${job}:${seconds}`);
        return false;
      },
    });
    const freshResponse = await handleEdgeRequest(
      request("POST", "https://baggers-golf-demo.vercel.app", { apikey: SECRET }),
      (req) => handleLivePositions(req, fresh),
    );
    expect(freshResponse.status).toBe(200);
    expect(freshResponse.headers.get("Access-Control-Allow-Origin")).toBe("https://baggers-golf-demo.vercel.app");
    expect(await freshResponse.json()).toEqual({ skipped: true, reason: "fresh" });
    expect(fresh.calls).toEqual(["client", "window", `claim:live-positions:${LIVE_FRESH_SECONDS}`]);
  });

  it("stops on the first DataGolf 429", async () => {
    const used = deps({
      serviceClient() { return {}; },
      async findTournamentWindow() {
        return { id: "t1", name: "Sony Open", datagolf_event_id: 10 };
      },
      async claimJob() { return true; },
      async datagolfGet() {
        used.calls.push("datagolf");
        return { status: 429, ok: false, body: null };
      },
    });
    const response = await handleLivePositions(
      request("POST", "http://127.0.0.1:5173", { Authorization: `Bearer ${SECRET}` }),
      used,
    );
    expect(response.status).toBe(429);
    expect(await response.json()).toEqual({ skipped: true, reason: "rate_limited" });
    expect(used.calls).toEqual(["datagolf"]);
  });
});
