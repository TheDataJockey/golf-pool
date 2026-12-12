import { describe, expect, it } from "vitest";
import { buildPickReminders, lastCallWouldBeOvernight, reminderKind } from "./select.js";

const pool = {
  id: "p1",
  name: "Baggers",
  slug: "baggers",
  status: "active",
  pool_type: "season",
  pick_reminders_enabled: true,
};
const other = {
  id: "p2",
  name: "Weekend",
  slug: "weekend",
  status: "active",
  pool_type: "season",
  pick_reminders_enabled: true,
};

// Thursday 8:00 AM Eastern (EDT). 13:00 UTC is 9:00 AM EDT, so 12:00 UTC is 8:00 AM.
const deadline = "2026-05-21T12:00:00Z";
const event = {
  pool_id: "p1",
  tournament_id: "t1",
  week_number: 17,
  name: "THE CJ CUP Byron Nelson",
  course: "TPC Craig Ranch",
  counts: true,
  picks_locked: false,
  deadline,
};

function member(overrides = {}) {
  return {
    pool_id: "p1",
    profile_id: "a",
    status: "active",
    name: "Casey",
    email: "casey@example.com",
    pick_reminders: true,
    ...overrides,
  };
}

function plan(now, extra = {}) {
  return buildPickReminders({
    now: new Date(now),
    master: true,
    pools: [pool, other],
    events: [event],
    members: [member(), member({ pool_id: "p2", profile_id: "a" })],
    picks: [],
    sends: [],
    ...extra,
  });
}

describe("reminderKind", () => {
  it("sends the morning-before note at 9:00 AM Eastern the day before an 8:00 AM deadline", () => {
    expect(reminderKind(deadline, new Date("2026-05-20T13:00:00Z"))).toBe("day_before");
  });

  it("sends the evening last call when a few-hours warning would be overnight", () => {
    expect(lastCallWouldBeOvernight(deadline)).toBe(true);
    expect(reminderKind(deadline, new Date("2026-05-20T23:00:00Z"))).toBe("hours_before");
  });

  it("stays quiet at 6:00 AM and at noon the day before", () => {
    expect(reminderKind(deadline, new Date("2026-05-21T10:00:00Z"))).toBe(null);
    expect(reminderKind(deadline, new Date("2026-05-20T16:00:00Z"))).toBe(null);
  });

  it("uses the same windows in winter, when 13:00 UTC is 8:00 AM Eastern", () => {
    const winter = "2026-02-05T13:00:00Z";
    expect(reminderKind(winter, new Date("2026-02-04T14:00:00Z"))).toBe("day_before");
    expect(reminderKind(winter, new Date("2026-02-05T00:00:00Z"))).toBe("hours_before");
  });

  it("sends a few hours before an evening deadline, during the day", () => {
    const evening = "2026-05-20T22:00:00Z";
    expect(lastCallWouldBeOvernight(evening)).toBe(false);
    expect(reminderKind(evening, new Date("2026-05-19T13:00:00Z"))).toBe("day_before");
    expect(reminderKind(evening, new Date("2026-05-20T18:00:00Z"))).toBe("hours_before");
    expect(reminderKind(evening, new Date("2026-05-20T23:00:00Z"))).toBe(null);
  });
});

describe("buildPickReminders", () => {
  it("plans one note per open pool for someone who has not picked", () => {
    const rows = plan("2026-05-20T13:00:00Z", {
      events: [event, { ...event, pool_id: "p2", tournament_id: "t1" }],
    });
    expect(rows.map(row => row.poolSlug).sort()).toEqual(["baggers", "weekend"]);
    expect(rows[0].kind).toBe("day_before");
    expect(rows[0].email).toBe("casey@example.com");
  });

  it("skips a picked member, an opt-out, a locked event, and a pool that is off", () => {
    const rows = buildPickReminders({
      now: new Date("2026-05-20T13:00:00Z"),
      master: true,
      pools: [pool, { ...other, pick_reminders_enabled: false }],
      events: [
        event,
        { ...event, pool_id: "p2" },
        { ...event, tournament_id: "t-locked", picks_locked: true, name: "Locked" },
        { ...event, tournament_id: "t-skip", counts: false },
      ],
      members: [
        member(),
        member({ profile_id: "b", email: "pat@example.com", pick_reminders: false }),
        member({ profile_id: "c", email: "ina@example.com", status: "inactive" }),
        member({ profile_id: "d", email: "" }),
      ],
      picks: [{ pool_id: "p1", profile_id: "a", tournament_id: "t1" }],
      sends: [],
    });
    expect(rows).toEqual([]);
  });

  it("does not plan a second copy, and does retry a failed or stale claim", () => {
    const sent = buildPickReminders({
      now: new Date("2026-05-20T14:00:00Z"),
      master: true,
      pools: [pool],
      events: [event],
      members: [member()],
      picks: [],
      sends: [{ pool_id: "p1", profile_id: "a", tournament_id: "t1", kind: "day_before", status: "sent" }],
    });
    expect(sent).toEqual([]);

    const fresh = buildPickReminders({
      now: new Date("2026-05-20T14:00:00Z"),
      master: true,
      pools: [pool],
      events: [event],
      members: [member()],
      picks: [],
      sends: [{
        pool_id: "p1",
        profile_id: "a",
        tournament_id: "t1",
        kind: "day_before",
        status: "pending",
        claimed_at: "2026-05-20T13:50:00Z",
      }],
    });
    expect(fresh).toEqual([]);

    const retry = buildPickReminders({
      now: new Date("2026-05-20T14:00:00Z"),
      master: true,
      pools: [pool],
      events: [event],
      members: [member()],
      picks: [],
      sends: [{
        pool_id: "p1",
        profile_id: "a",
        tournament_id: "t1",
        kind: "day_before",
        status: "failed",
        claimed_at: "2026-05-20T13:00:00Z",
      }],
    });
    expect(retry).toHaveLength(1);

    const stale = buildPickReminders({
      now: new Date("2026-05-20T14:00:00Z"),
      master: true,
      pools: [pool],
      events: [event],
      members: [member()],
      picks: [],
      sends: [{
        pool_id: "p1",
        profile_id: "a",
        tournament_id: "t1",
        kind: "day_before",
        status: "pending",
        claimed_at: "2026-05-20T13:00:00Z",
      }],
    });
    expect(stale).toHaveLength(1);
  });

  it("sends nothing while the site switch is off, unless this is a dry run", () => {
    expect(plan("2026-05-20T13:00:00Z", { master: false })).toEqual([]);
    expect(plan("2026-05-20T13:00:00Z", { master: false, preview: true })).toHaveLength(1);
  });

  it("only reminds for the event whose deadline is in the window", () => {
    const rows = buildPickReminders({
      now: new Date("2026-05-20T13:00:00Z"),
      master: true,
      pools: [pool],
      events: [
        event,
        { ...event, tournament_id: "later", deadline: "2026-05-28T12:00:00Z", name: "Later" },
      ],
      members: [member()],
      picks: [],
      sends: [],
    });
    expect(rows.map(row => row.tournamentId)).toEqual(["t1"]);
  });
});
