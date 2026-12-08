import { describe, expect, it } from "vitest";
import { buildPickRequests, nextOpenEvent } from "./recipients.js";

const event = {
  id: "t1",
  week_number: 17,
  name: "THE CJ CUP Byron Nelson",
  course: "TPC Craig Ranch",
  purse: 9900000,
  start_date: "2026-05-21",
  end_date: "2026-05-24",
  pick_deadline: "2026-05-21T12:00:00Z",
  picks_locked: false,
};

describe("send-pick-request recipients", () => {
  it("sends one email per active pool and skips a locked pool", () => {
    const requests = buildPickRequests({
      event,
      now: new Date("2026-05-19T15:00:00Z"),
      pools: [
        { id: "p1", name: "Baggers", slug: "baggers", status: "active" },
        { id: "p2", name: "Weekend Warriors", slug: "weekend-warriors", status: "active" },
        { id: "p3", name: "Closed", slug: "closed", status: "archived" },
      ],
      links: [
        { pool_id: "p1", counts: true, picks_locked: false, pick_deadline: null },
        { pool_id: "p2", counts: true, picks_locked: true, pick_deadline: null },
        { pool_id: "p3", counts: true, picks_locked: false, pick_deadline: null },
      ],
      memberships: [
        { pool_id: "p1", profile_id: "a", status: "active", profiles: { id: "a", name: "Casey", email: "casey@example.com" } },
        { pool_id: "p2", profile_id: "a", status: "active", profiles: { id: "a", name: "Casey", email: "casey@example.com" } },
        { pool_id: "p1", profile_id: "b", status: "inactive", profiles: { id: "b", name: "Pat", email: "pat@example.com" } },
      ],
    });

    expect(requests).toHaveLength(1);
    expect(requests[0].poolSlug).toBe("baggers");
    expect(requests[0].subject).toContain("Baggers");
    expect(requests[0].url).toBe("https://baggersgolf.com/pick?bagger=a&week=17&pool=baggers");
    expect(JSON.stringify(requests).includes("pat@example.com")).toBe(false);
  });

  it("picks the next open event", () => {
    const next = nextOpenEvent([
      { week_number: 3, picks_locked: true, pick_deadline: "2026-06-01T00:00:00Z" },
      { week_number: 5, picks_locked: false, pick_deadline: "2026-01-01T00:00:00Z" },
      { week_number: 4, picks_locked: false, pick_deadline: "2026-06-01T00:00:00Z" },
    ], new Date("2026-05-19T00:00:00Z"));
    expect(next.week_number).toBe(4);
  });
});
