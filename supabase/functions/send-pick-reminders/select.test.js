import { describe, expect, it } from "vitest";
import { buildPickReminders, fieldMonday, reminderKinds } from "./select.js";

// Thursday, May 21, 2026. Monday is May 18. The day before round 1 is Wednesday, May 20.
const start = "2026-05-21";
const deadline = "2026-05-21T12:00:00Z";

const pool = {
  id: "p1",
  name: "Baggers",
  slug: "baggers",
  status: "active",
  pool_type: "season",
  pick_reminders_enabled: true,
};

const event = {
  pool_id: "p1",
  tournament_id: "t1",
  week_number: 17,
  name: "THE CJ CUP Byron Nelson",
  course: "TPC Craig Ranch",
  counts: true,
  picks_locked: false,
  start_date: start,
  deadline,
  datagolf_event_id: 17,
};

const field = [
  { event_id: "17", event_name: "THE CJ CUP Byron Nelson", player_name: "Scheffler", owgr_rank: 1 },
  { event_id: "17", event_name: "THE CJ CUP Byron Nelson", player_name: "Schauffele", owgr_rank: 2 },
  { event_id: "99", event_name: "Some Other Event", player_name: "Wrong Week", owgr_rank: 3 },
];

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
    pools: [pool],
    events: [event],
    members: [member(), member({ profile_id: "b", email: "pat@example.com" })],
    picks: [],
    sends: [],
    field,
    ...extra,
  });
}

describe("field Monday", () => {
  it("is three days before a Thursday start, and the Monday before any other start", () => {
    expect(fieldMonday("2026-05-21")).toEqual({ year: 2026, month: 5, day: 18 });
    expect(fieldMonday("2026-05-22")).toEqual({ year: 2026, month: 5, day: 18 });
    expect(fieldMonday("2026-02-05")).toEqual({ year: 2026, month: 2, day: 2 });
  });
});

describe("reminderKinds", () => {
  it("sends the field note on Monday morning once the field exists", () => {
    expect(reminderKinds({ startDate: start, deadline, fieldReady: true }, new Date("2026-05-18T14:00:00Z")))
      .toEqual(["field_set"]);
  });

  it("waits until the field exists, including a later daytime run", () => {
    expect(reminderKinds({ startDate: start, deadline, fieldReady: false }, new Date("2026-05-18T14:00:00Z")))
      .toEqual([]);
    expect(reminderKinds({ startDate: start, deadline, fieldReady: true }, new Date("2026-05-19T14:00:00Z")))
      .toEqual(["field_set"]);
  });

  it("stays quiet overnight", () => {
    expect(reminderKinds({ startDate: start, deadline, fieldReady: true }, new Date("2026-05-18T10:00:00Z")))
      .toEqual([]);
  });

  it("sends the morning reminder the day before round 1, and the field note too if it has not gone yet", () => {
    expect(reminderKinds({ startDate: start, deadline, fieldReady: true }, new Date("2026-05-20T13:00:00Z")))
      .toEqual(["field_set", "morning_before"]);
    expect(reminderKinds({ startDate: start, deadline, fieldReady: false }, new Date("2026-05-20T13:00:00Z")))
      .toEqual(["morning_before"]);
  });

  it("sends the 6 PM last call the day before round 1", () => {
    expect(reminderKinds({ startDate: start, deadline, fieldReady: false }, new Date("2026-05-20T22:00:00Z")))
      .toEqual(["last_call"]);
    expect(reminderKinds({ startDate: start, deadline, fieldReady: false }, new Date("2026-05-20T23:00:00Z")))
      .toEqual([]);
  });

  it("uses the day before round 1 when the event does not start Thursday", () => {
    const friday = "2026-05-22";
    expect(reminderKinds({ startDate: friday, deadline: "2026-05-22T12:00:00Z", fieldReady: false }, new Date("2026-05-21T13:00:00Z")))
      .toEqual(["morning_before"]);
    expect(reminderKinds({ startDate: friday, deadline: "2026-05-22T12:00:00Z", fieldReady: false }, new Date("2026-05-21T22:00:00Z")))
      .toEqual(["last_call"]);
  });

  it("uses the same Monday and Wednesday windows in winter", () => {
    const winter = "2026-02-05";
    const winterDeadline = "2026-02-05T13:00:00Z";
    expect(reminderKinds({ startDate: winter, deadline: winterDeadline, fieldReady: true }, new Date("2026-02-02T15:00:00Z")))
      .toEqual(["field_set"]);
    expect(reminderKinds({ startDate: winter, deadline: winterDeadline, fieldReady: false }, new Date("2026-02-04T14:00:00Z")))
      .toEqual(["morning_before"]);
    expect(reminderKinds({ startDate: winter, deadline: winterDeadline, fieldReady: false }, new Date("2026-02-04T23:00:00Z")))
      .toEqual(["last_call"]);
  });

  it("stops the field note once round 1's day begins", () => {
    expect(reminderKinds({ startDate: start, deadline, fieldReady: true }, new Date("2026-05-21T14:00:00Z")))
      .toEqual([]);
  });
});

describe("buildPickReminders", () => {
  it("emails every opted-in member when the field is set, including someone who already picked", () => {
    const rows = plan("2026-05-18T14:00:00Z", {
      picks: [{ pool_id: "p1", profile_id: "a", tournament_id: "t1" }],
    });
    expect(rows.map(row => row.profileId).sort()).toEqual(["a", "b"]);
    expect(rows.every(row => row.kind === "field_set")).toBe(true);
    expect(rows[0].fieldCount).toBe(2);
    expect(rows[0].fieldNames).toEqual(["Scheffler", "Schauffele"]);
  });

  it("on Wednesday morning, nags only the members who have not picked", () => {
    const rows = plan("2026-05-20T13:00:00Z", {
      picks: [{ pool_id: "p1", profile_id: "a", tournament_id: "t1" }],
      sends: [{ pool_id: "p1", profile_id: "a", tournament_id: "t1", kind: "field_set", status: "sent" },
        { pool_id: "p1", profile_id: "b", tournament_id: "t1", kind: "field_set", status: "sent" }],
    });
    expect(rows.map(row => row.profileId)).toEqual(["b"]);
    expect(rows[0].kind).toBe("morning_before");
  });

  it("skips an opt-out, a locked event, and a pool that is off", () => {
    const rows = buildPickReminders({
      now: new Date("2026-05-20T22:00:00Z"),
      master: true,
      pools: [pool, { ...pool, id: "p2", slug: "off", pick_reminders_enabled: false }],
      events: [event, { ...event, pool_id: "p2" }, { ...event, tournament_id: "locked", picks_locked: true }],
      members: [
        member(),
        member({ profile_id: "b", email: "pat@example.com", pick_reminders: false }),
      ],
      picks: [],
      sends: [],
      field: [],
    });
    expect(rows.map(row => row.profileId)).toEqual(["a"]);
    expect(rows[0].kind).toBe("last_call");
  });

  it("does not send a second copy, and does retry a failed claim inside the window", () => {
    const sent = plan("2026-05-20T14:00:00Z", {
      sends: [
        { pool_id: "p1", profile_id: "a", tournament_id: "t1", kind: "field_set", status: "sent" },
        { pool_id: "p1", profile_id: "b", tournament_id: "t1", kind: "field_set", status: "sent" },
        { pool_id: "p1", profile_id: "a", tournament_id: "t1", kind: "morning_before", status: "sent" },
        { pool_id: "p1", profile_id: "b", tournament_id: "t1", kind: "morning_before", status: "sent" },
      ],
    });
    expect(sent).toEqual([]);

    const retry = plan("2026-05-20T14:00:00Z", {
      sends: [{
        pool_id: "p1",
        profile_id: "a",
        tournament_id: "t1",
        kind: "morning_before",
        status: "failed",
        claimed_at: "2026-05-20T13:00:00Z",
      }],
      members: [member()],
    });
    expect(retry.map(row => row.kind)).toContain("morning_before");
  });

  it("sends nothing while the site switch is off, unless this is a dry run", () => {
    expect(plan("2026-05-18T14:00:00Z", { master: false })).toEqual([]);
    expect(plan("2026-05-18T14:00:00Z", { master: false, preview: true }).length).toBeGreaterThan(0);
  });
});
