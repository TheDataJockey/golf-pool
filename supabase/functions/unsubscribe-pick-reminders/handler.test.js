import { describe, expect, it } from "vitest";
import { handleUnsubscribe } from "./handler.js";

function deps(result) {
  return {
    supabaseUrl: "https://example.supabase.co",
    supabaseKey: "service",
    createClient: () => ({
      rpc(fn, args) {
        result.calls.push({ fn, args });
        return Promise.resolve({ data: result.data, error: result.error || null });
      },
    }),
  };
}

describe("handleUnsubscribe", () => {
  it("turns reminders off for a token and does not repeat the token", async () => {
    const result = { data: "unsubscribed", calls: [] };
    const token = "11111111-1111-4111-8111-111111111111";
    const res = await handleUnsubscribe(
      new Request(`https://example.supabase.co/functions/v1/unsubscribe-pick-reminders?token=${token}`),
      deps(result),
    );
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain("Pick reminders are off");
    expect(html).not.toContain(token);
    expect(result.calls[0].fn).toBe("unsubscribe_pick_reminders");
  });

  it("answers one-click POST with an empty 200", async () => {
    const result = { data: "already", calls: [] };
    const res = await handleUnsubscribe(
      new Request("https://example.supabase.co/functions/v1/unsubscribe-pick-reminders?token=11111111-1111-4111-8111-111111111111", {
        method: "POST",
        body: "List-Unsubscribe=One-Click",
      }),
      deps(result),
    );
    expect(res.status).toBe(200);
    expect(await res.text()).toBe("");
  });

  it("rejects a token that is not a uuid", async () => {
    const result = { data: "unsubscribed", calls: [] };
    const res = await handleUnsubscribe(
      new Request("https://example.supabase.co/functions/v1/unsubscribe-pick-reminders?token=nope"),
      deps(result),
    );
    expect(res.status).toBe(400);
    expect(result.calls).toEqual([]);
  });
});
