// ============================================================
// scoring.test.js
// ------------------------------------------------------------
// Automated tests for scoring.js. Run these with `npm run test`.
// These tests build small fake data (no real Supabase needed)
// and check that the math comes out exactly right — this is
// what protects the pool's scoring from ever being silently
// wrong after a future code change.
// ============================================================
import { describe, it, expect } from "vitest";
import {
  tournamentEnd,
  getContestWeightingOriginal,
  getContestWeightingStandardBet,
  getContestWeighting,
  enrichContestPicks,
  computeMemberStandings,
  computeSeasonTotals,
} from "./scoring.js";

describe("tournamentEnd", () => {
  it("adds one day to end_date when there's no exact end_datetime", () => {
    const result = tournamentEnd({ end_date: "2026-03-15" });
    expect(result.toISOString().slice(0, 10)).toBe("2026-03-16");
  });

  it("uses end_datetime directly when it's set, ignoring end_date", () => {
    const result = tournamentEnd({ end_date: "2026-03-15", end_datetime: "2026-03-15T23:00:00.000Z" });
    expect(result.toISOString()).toBe("2026-03-15T23:00:00.000Z");
  });
});

describe("getContestWeightingOriginal", () => {
  it("covers every tier boundary", () => {
    expect(getContestWeightingOriginal(1)).toBe(5);
    expect(getContestWeightingOriginal(15)).toBe(5);
    expect(getContestWeightingOriginal(16)).toBe(3);
    expect(getContestWeightingOriginal(30)).toBe(3);
    expect(getContestWeightingOriginal(31)).toBe(0);
    expect(getContestWeightingOriginal(45)).toBe(0);
    expect(getContestWeightingOriginal(46)).toBe(-3);
    expect(getContestWeightingOriginal(60)).toBe(-3);
    expect(getContestWeightingOriginal(61)).toBe(-5);
    expect(getContestWeightingOriginal(300)).toBe(-5);
  });

  it("treats an unranked (amateur) golfer as neutral", () => {
    expect(getContestWeightingOriginal(null)).toBe(0);
    expect(getContestWeightingOriginal(undefined)).toBe(0);
    expect(getContestWeightingOriginal(0)).toBe(0);
  });
});

describe("getContestWeightingStandardBet", () => {
  it("covers every tier boundary", () => {
    expect(getContestWeightingStandardBet(1)).toBe(7);
    expect(getContestWeightingStandardBet(10)).toBe(7);
    expect(getContestWeightingStandardBet(11)).toBe(5);
    expect(getContestWeightingStandardBet(20)).toBe(5);
    expect(getContestWeightingStandardBet(21)).toBe(3);
    expect(getContestWeightingStandardBet(30)).toBe(3);
    expect(getContestWeightingStandardBet(31)).toBe(0);
    expect(getContestWeightingStandardBet(40)).toBe(0);
    expect(getContestWeightingStandardBet(41)).toBe(-3);
    expect(getContestWeightingStandardBet(50)).toBe(-3);
    expect(getContestWeightingStandardBet(51)).toBe(-5);
    expect(getContestWeightingStandardBet(60)).toBe(-5);
    expect(getContestWeightingStandardBet(61)).toBe(-7);
    expect(getContestWeightingStandardBet(300)).toBe(-7);
  });

  it("treats an unranked (amateur) golfer as neutral", () => {
    expect(getContestWeightingStandardBet(null)).toBe(0);
  });
});

describe("getContestWeighting (method dispatcher)", () => {
  it("uses the standard_bet scale when asked", () => {
    expect(getContestWeighting(5, "standard_bet")).toBe(7);
  });

  it("uses the original scale when asked explicitly", () => {
    expect(getContestWeighting(5, "original")).toBe(5);
  });

  it("falls back to the original scale for missing or unknown methods", () => {
    // This fallback is what keeps every tournament created before
    // this feature existed scoring exactly the way it always has.
    expect(getContestWeighting(5, undefined)).toBe(5);
    expect(getContestWeighting(5, null)).toBe(5);
    expect(getContestWeighting(5, "some_future_method_we_havent_built_yet")).toBe(5);
  });
});

describe("enrichContestPicks", () => {
  const field = [
    { player_name: "Rory McIlroy", datagolf_name: "Mcilroy, Rory", owgr_rank: 2, current_position: 1 },
    { player_name: "Some Amateur", datagolf_name: "Amateur, Some", owgr_rank: null, current_position: 0 },
  ];

  it("matches a pick to the live field by datagolf_name first", () => {
    const [result] = enrichContestPicks(
      [{ golfer_name: "Rory McIlroy", datagolf_name: "Mcilroy, Rory" }],
      field,
      "original"
    );
    expect(result.owgr).toBe(2);
    expect(result.weighting).toBe(5);   // top-15 OWGR under the "original" scale
    expect(result.position).toBe(1);
    expect(result.netPoints).toBe(6);   // position (1) + weighting (5)
  });

  it("gives netPoints of 0 when the golfer hasn't posted a live position yet", () => {
    const [result] = enrichContestPicks(
      [{ golfer_name: "Some Amateur", datagolf_name: "Amateur, Some" }],
      field,
      "original"
    );
    expect(result.position).toBe(0);
    expect(result.netPoints).toBe(0);
  });

  it("respects the scoring method passed in", () => {
    const [result] = enrichContestPicks(
      [{ golfer_name: "Rory McIlroy", datagolf_name: "Mcilroy, Rory" }],
      field,
      "standard_bet"
    );
    expect(result.weighting).toBe(7); // top-10 OWGR under the "standard_bet" scale
    expect(result.netPoints).toBe(8); // position (1) + weighting (7)
  });
});

describe("computeMemberStandings", () => {
  // A tiny fake leaderboard: 5 golfers with known ranks/positions,
  // chosen so we can hand-calculate the expected "best 4 of 5" result.
  const field = [
    { player_name: "Golfer A", datagolf_name: "A", owgr_rank: 5,  current_position: 1 },  // netPoints = 1 + 5 = 6
    { player_name: "Golfer B", datagolf_name: "B", owgr_rank: 20, current_position: 5 },  // netPoints = 5 + 3 = 8
    { player_name: "Golfer C", datagolf_name: "C", owgr_rank: 40, current_position: 10 }, // netPoints = 10 + 0 = 10
    { player_name: "Golfer D", datagolf_name: "D", owgr_rank: 50, current_position: 20 }, // netPoints = 20 - 3 = 17
    { player_name: "Golfer E", datagolf_name: "E", owgr_rank: 70, current_position: 50 }, // netPoints = 50 - 5 = 45 (worst — should be dropped)
  ];

  const contestMembers = [
    { id: "alice", name: "Alice" },
    { id: "bob",   name: "Bob" },
    { id: "carol", name: "Carol" }, // Carol never submitted picks for this tournament
  ];

  const contestPicks = [
    ...["A", "B", "C", "D", "E"].map(letter => ({
      member_id: "alice", tournament_id: "t1", golfer_name: `Golfer ${letter}`, datagolf_name: letter,
    })),
    // Bob submitted a pick, but his golfer isn't in the live field yet
    // (no matching entry below), so it hasn't posted a position.
    { member_id: "bob", tournament_id: "t1", golfer_name: "Golfer Z", datagolf_name: "Z" },
  ];

  it("only counts each member's best 4 of 5 picks, dropping the worst", () => {
    const standings = computeMemberStandings(contestMembers, contestPicks, field, "t1", "original");
    const alice = standings.find(s => s.member.id === "alice");
    expect(alice.best4.map(p => p.golfer_name)).toEqual(["Golfer A", "Golfer B", "Golfer C", "Golfer D"]);
    expect(alice.total).toBe(6 + 8 + 10 + 17); // 41 — Golfer E's 45 is excluded
  });

  it("ranks a member with a real score above a member still waiting on scores", () => {
    const standings = computeMemberStandings(contestMembers, contestPicks, field, "t1", "original");
    expect(standings[0].member.id).toBe("alice"); // has a score
    expect(standings[1].member.id).toBe("bob");   // total is still 0 (nobody's teed off)
    expect(standings[1].total).toBe(0);
  });

  it("leaves out members who never submitted picks for this tournament", () => {
    const standings = computeMemberStandings(contestMembers, contestPicks, field, "t1", "original");
    expect(standings.find(s => s.member.id === "carol")).toBeUndefined();
  });

  it("produces a different total under the standard_bet scoring method", () => {
    const original = computeMemberStandings(contestMembers, contestPicks, field, "t1", "original");
    const standardBet = computeMemberStandings(contestMembers, contestPicks, field, "t1", "standard_bet");
    const aliceOriginal = original.find(s => s.member.id === "alice").total;
    const aliceStandardBet = standardBet.find(s => s.member.id === "alice").total;
    expect(aliceStandardBet).not.toBe(aliceOriginal);
  });
});

describe("computeSeasonTotals", () => {
  it("adds up each profile's earnings across all weeks", () => {
    const baggers = [{ name: "Alice" }, { name: "Bob" }];
    const picks = [
      { profiles: { name: "Alice" }, earnings: 100 },
      { profiles: { name: "Alice" }, earnings: 50 },
      { profiles: { name: "Bob" }, earnings: 200 },
    ];
    const { totals, sorted } = computeSeasonTotals(baggers, picks);
    expect(totals).toEqual({ Alice: 150, Bob: 200 });
    expect(sorted).toEqual([["Bob", 200], ["Alice", 150]]); // highest total first
  });

  it("leaves out an event that does not count in this pool", () => {
    const baggers = [{ name: "Alice" }];
    const picks = [
      { profiles: { name: "Alice" }, earnings: 100, tournaments: { counts: true } },
      { profiles: { name: "Alice" }, earnings: 40, counts: false },
    ];
    const { totals } = computeSeasonTotals(baggers, picks);
    expect(totals.Alice).toBe(100);
  });

  it("gives a bagger with no picks yet a total of 0", () => {
    const { totals } = computeSeasonTotals([{ name: "NewGuy" }], []);
    expect(totals.NewGuy).toBe(0);
  });
});
