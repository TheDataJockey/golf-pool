import { describe, expect, it } from "vitest";
import { handlePickReminders } from "./handler.js";

const inputs = {
  pools: [{
    id: "p1",
    name: "Baggers",
    slug: "baggers",
    status: "active",
    pool_type: "season",
    pick_reminders_enabled: true,
  }],
  events: [{
    pool_id: "p1",
    tournament_id: "t1",
    week_number: 17,
    name: "THE CJ CUP",
    course: "TPC Craig Ranch",
    counts: true,
    picks_locked: false,
    start_date: "2026-05-21",
    deadline: "2026-05-21T12:00:00Z",
    datagolf_event_id: 17,
  }],
  members: [{
    pool_id: "p1",
    profile_id: "a",
    status: "active",
    name: "Casey",
    email: "casey@example.com",
    pick_reminders: true,
  }],
  picks: [],
  sends: [],
  field: [],
};

function client(state) {
  return {
    rpc(fn, args) {
      state.calls.push({ fn, args });
      if (fn === "pick_reminders_master_enabled") return Promise.resolve({ data: state.master, error: null });
      if (fn === "pick_reminder_inputs") return Promise.resolve({ data: inputs, error: null });
      if (fn === "claim_pick_reminders") {
        return Promise.resolve({
          data: [{
            id: 7,
            pool_id: "p1",
            profile_id: "a",
            tournament_id: "t1",
            kind: "morning_before",
            email: "casey@example.com",
            member_name: "Casey",
            pool_name: "Baggers",
            pool_slug: "baggers",
            week_number: 17,
            event_name: "THE CJ CUP",
            course: "TPC Craig Ranch",
            deadline: "2026-05-21T12:00:00Z",
            token: "11111111-1111-4111-8111-111111111111",
          }],
          error: null,
        });
      }
      if (fn === "finish_pick_reminder") return Promise.resolve({ data: null, error: null });
      return Promise.resolve({ data: null, error: { message: "unknown" } });
    },
  };
}

function request(body) {
  return new Request("https://example.test/send-pick-reminders", {
    method: "POST",
    body: JSON.stringify(body),
  });
}

describe("handlePickReminders", () => {
  it("returns before reading members while the site switch is off", async () => {
    const state = { master: false, calls: [] };
    const sent = [];
    const res = await handlePickReminders(request({}), {
      supabaseUrl: "https://example.supabase.co",
      supabaseKey: "service",
      resendApiKey: "re_test",
      createClient: () => client(state),
      fetchImpl: async () => { sent.push(true); return new Response("no", { status: 500 }); },
      paceMs: 0,
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, sent: 0, reason: "off" });
    expect(state.calls.map(call => call.fn)).toEqual(["pick_reminders_master_enabled"]);
    expect(sent).toEqual([]);
  });

  it("dry-runs counts without reserving or sending", async () => {
    const state = { master: false, calls: [] };
    const sent = [];
    const res = await handlePickReminders(request({ dry_run: true, now: "2026-05-20T13:00:00Z" }), {
      supabaseUrl: "https://example.supabase.co",
      supabaseKey: "service",
      resendApiKey: "re_test",
      createClient: () => client(state),
      fetchImpl: async () => { sent.push(true); return new Response("{}", { status: 200 }); },
      paceMs: 0,
    });
    const body = await res.json();
    expect(body).toEqual({
      ok: true,
      dry_run: true,
      master: false,
      would_send: 1,
      pools: [{ slug: "baggers", count: 1 }],
    });
    expect(JSON.stringify(body)).not.toContain("casey@example.com");
    expect(state.calls.map(call => call.fn)).toEqual(["pick_reminders_master_enabled", "pick_reminder_inputs"]);
    expect(sent).toEqual([]);
  });

  it("sends one reserved note and marks it sent", async () => {
    const state = { master: true, calls: [] };
    const sent = [];
    const res = await handlePickReminders(request({ now: "2026-05-20T13:00:00Z" }), {
      supabaseUrl: "https://example.supabase.co",
      supabaseKey: "service",
      resendApiKey: "re_test",
      createClient: () => client(state),
      fetchImpl: async (url, init) => {
        sent.push({ url, init });
        return new Response("{}", { status: 200 });
      },
      paceMs: 0,
    });
    expect(await res.json()).toEqual({ ok: true, sent: 1, failed: 0 });
    expect(sent).toHaveLength(1);
    expect(sent[0].url).toBe("https://api.resend.com/emails");
    expect(sent[0].init.headers["Idempotency-Key"]).toBe("pick-reminder/p1/a/t1/morning_before");
    const payload = JSON.parse(sent[0].init.body);
    expect(payload.from).toBe("picks@baggersgolf.com");
    expect(payload.reply_to).toBe("help@baggersgolf.com");
    expect(payload.to).toBe("casey@example.com");
    expect(payload.headers["List-Unsubscribe-Post"]).toBe("List-Unsubscribe=One-Click");
    const finish = state.calls.find(call => call.fn === "finish_pick_reminder");
    expect(finish.args).toEqual({ p_id: 7, p_status: "sent" });
  });

  it("marks a rejected send failed and does not claim when mail is not configured", async () => {
    const state = { master: true, calls: [] };
    const res = await handlePickReminders(request({ now: "2026-05-20T13:00:00Z" }), {
      supabaseUrl: "https://example.supabase.co",
      supabaseKey: "service",
      resendApiKey: "",
      createClient: () => client(state),
      fetchImpl: async () => new Response("{}", { status: 200 }),
      paceMs: 0,
    });
    expect(res.status).toBe(500);
    expect(state.calls.map(call => call.fn)).not.toContain("claim_pick_reminders");
  });
});
