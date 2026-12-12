import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { MAJORS_2027, SIGNATURE_2027 } from "../demo/signature2027.js";
import {
  TIER_LAYOUT_LOCKED,
  applyTierRuleUpdate,
  assignTiers,
  buildTierStandings,
  cardOwnerLabel,
  cardScore,
  defaultTierDeadline,
  formatWinPct,
  nextPickChange,
  rulesSummary,
  scoreSettledCard,
  validateTierRules,
} from "./tierPool.js";

const players = [
  { player_name: "P01", win_pct: 0.22, dg_id: 1 },
  { player_name: "P02", win_pct: 0.18, dg_id: 2 },
  { player_name: "P03", win_pct: 0.15, dg_id: 3 },
  { player_name: "P04", win_pct: 0.12, dg_id: 4 },
  { player_name: "P05", win_pct: 0.10, dg_id: 5 },
  { player_name: "P06", win_pct: 0.08, dg_id: 6 },
  { player_name: "P07", win_pct: 0.06, dg_id: 7 },
  { player_name: "P08", win_pct: 0.05, dg_id: 8 },
  { player_name: "P09", win_pct: 0.04, dg_id: 9 },
  { player_name: "P10", win_pct: 0.03, dg_id: 10 },
  { player_name: "P11", win_pct: 0.02, dg_id: 11 },
  { player_name: "P12", win_pct: 0.01, dg_id: 12 },
];

function fieldResults() {
  const finish = { P01: 1, P02: 8, P03: 2, P04: 9, P05: 3, P06: 10, P07: 4, P08: 11, P09: 5, P10: 12 };
  return players.map(player => ({
    event_id: 50,
    player_name: player.player_name,
    dg_id: player.dg_id,
    finish_position: finish[player.player_name] ?? null,
  }));
}

describe("assignTiers", () => {
  it("puts the shortest odds in tier 1 and splits 12 golfers into six pairs", () => {
    const tiers = assignTiers(players, 6);
    expect(tiers.filter(row => row.tier === 1).map(row => row.player_name)).toEqual(["P01", "P02"]);
    expect(tiers.filter(row => row.tier === 6).map(row => row.player_name)).toEqual(["P11", "P12"]);
    expect(tiers).toHaveLength(12);
  });

  it("gives leftover golfers to the earliest tiers", () => {
    const tiers = assignTiers(players.slice(0, 13).concat([{ player_name: "P13", win_pct: 0.005 }]), 6);
    expect(tiers.filter(row => row.tier === 1)).toHaveLength(3);
    expect(tiers.filter(row => row.tier === 6)).toHaveLength(2);
  });

  it("breaks equal odds by name", () => {
    const tiers = assignTiers([
      { player_name: "Zed", win_pct: 0.1 },
      { player_name: "Amy", win_pct: 0.1 },
    ], 2);
    expect(tiers.map(row => row.player_name)).toEqual(["Amy", "Zed"]);
  });

  it("skips a golfer with no win odds", () => {
    expect(assignTiers([{ player_name: "No Odds", win_pct: null }], 2)).toEqual([]);
  });
});

describe("scoring", () => {
  const rules = { tier_count: 6, picks_per_tier: 1, scores_that_count: 4, tiebreaker: "next_best" };
  const results = fieldResults();

  it("counts the best 4 of 6 and treats a missed cut as one worse than the field", () => {
    const favorites = ["P01", "P03", "P05", "P07", "P09", "P11"].map(player_name => ({ player_name }));
    const longshots = ["P02", "P04", "P06", "P08", "P10", "P12"].map(player_name => ({ player_name }));
    expect(scoreSettledCard(favorites, results, rules).counting).toBe(10);
    expect(scoreSettledCard(favorites, results, rules).nextBest).toBe(5);
    expect(scoreSettledCard(longshots, results, rules).counting).toBe(38);
    expect(scoreSettledCard(longshots, results, rules).nextBest).toBe(12);
  });

  it("pads a short card with missed-cut scores", () => {
    const card = scoreSettledCard([{ player_name: "P01" }], results, rules);
    expect(card.counting).toBe(1 + 13 + 13 + 13);
  });

  it("ranks a lower total first and breaks the tie on the next finish", () => {
    const standings = buildTierStandings({
      rules,
      events: [{ id: 7, name: "Sample", counts: true, golf_event_id: 50, winner_name: "P01" }],
      results,
      members: [
        { profile_id: "a", name: "Ada", status: "active" },
        { profile_id: "b", name: "Bea", status: "active" },
        { profile_id: "c", name: "Cy", status: "inactive" },
      ],
      picks: [
        ...["P01", "P03", "P05", "P07", "P09", "P11"].map(player_name => ({ profile_id: "a", pool_event_id: 7, player_name })),
        ...["P02", "P04", "P06", "P08", "P10", "P12"].map(player_name => ({ profile_id: "b", pool_event_id: 7, player_name })),
        ...["P01"].map(player_name => ({ profile_id: "c", pool_event_id: 7, player_name })),
      ],
    });
    expect(standings.map(row => [row.name, row.season_score, row.season_rank])).toEqual([
      ["Ada", 10, 1],
      ["Bea", 38, 2],
    ]);
    expect(JSON.stringify(standings)).not.toContain("P01");
  });

  it("uses the sum of every pick when that tiebreaker is selected", () => {
    expect(cardScore([1, 2, 3, 9], 2)).toEqual({ counting: 3, nextBest: 3, total: 15 });
  });

  it("keeps the highest earnings in money mode and scores a missed cut as zero", () => {
    const rules = { tier_count: 2, picks_per_tier: 1, scores_that_count: 1, tiebreaker: "next_best", score_mode: "money" };
    const results = [
      { event_id: 1, player_name: "Rich", earnings: 5000, made_cut: true, finish_position: 1 },
      { event_id: 1, player_name: "Mid", earnings: 1000, made_cut: true, finish_position: 2 },
      { event_id: 1, player_name: "Cut", earnings: null, made_cut: false, finish_position: null },
    ];
    const card = scoreSettledCard(
      [{ player_name: "Rich" }, { player_name: "Cut" }],
      results,
      rules,
    );
    expect(card.counting).toBe(5000);
    expect(card.nextBest).toBe(0);
    const standings = buildTierStandings({
      rules,
      events: [{ id: 1, name: "Purse", counts: true, golf_event_id: 1, winner_name: "Rich" }],
      results,
      members: [
        { profile_id: "low", name: "Low", status: "active" },
        { profile_id: "high", name: "High", status: "active" },
      ],
      picks: [
        { profile_id: "low", pool_event_id: 1, player_name: "Mid" },
        { profile_id: "low", pool_event_id: 1, player_name: "Cut" },
        { profile_id: "high", pool_event_id: 1, player_name: "Rich" },
        { profile_id: "high", pool_event_id: 1, player_name: "Mid" },
      ],
    });
    expect(standings.map(row => [row.name, row.season_score, row.season_rank])).toEqual([
      ["High", 5000, 1],
      ["Low", 1000, 2],
    ]);
  });
});

describe("rules", () => {
  it("accepts the default card and rejects a layout that does not fit", () => {
    expect(validateTierRules({ tier_count: 6, picks_per_tier: 1, scores_that_count: 4, tiebreaker: "next_best" })).toBeNull();
    expect(validateTierRules({ tier_count: 1, picks_per_tier: 1, scores_that_count: 1 })).toMatch(/2 to 8/);
    expect(validateTierRules({ tier_count: 6, picks_per_tier: 1, scores_that_count: 7 })).toMatch(/between 1 and/);
    expect(validateTierRules({ tier_count: 8, picks_per_tier: 3, scores_that_count: 4 })).toMatch(/12/);
  });

  it("saves the other rules when cards exist and leaves the layout alone", () => {
    const current = { tier_count: 6, picks_per_tier: 1, scores_that_count: 4, tiebreaker: "next_best", score_mode: "finish" };
    const saved = applyTierRuleUpdate(current, { tier_count: 4, scores_that_count: 5, tiebreaker: "total", score_mode: "money" }, true);
    expect(saved.error).toBeNull();
    expect(saved.layoutRefused).toBe(true);
    expect(saved.settings.tier_count).toBe(6);
    expect(saved.settings.picks_per_tier).toBe(1);
    expect(saved.settings.scores_that_count).toBe(5);
    expect(saved.settings.score_mode).toBe("money");
    expect(TIER_LAYOUT_LOCKED.startsWith("Tiers and picks per tier")).toBe(true);
    expect(applyTierRuleUpdate(current, { tier_count: 4 }, false).layoutRefused).toBe(false);
    expect(applyTierRuleUpdate(current, { tier_count: 4 }, false).settings.tier_count).toBe(4);
  });

  it("names someone else's card and keeps Your card for yourself", () => {
    expect(cardOwnerLabel("Casey Morgan", false)).toBe("Casey Morgan's card");
    expect(cardOwnerLabel("Casey Morgan", true)).toBe("Your card");
  });

  it("describes the card without money", () => {
    const text = rulesSummary({ event_set: "signature", tier_count: 6, picks_per_tier: 1, scores_that_count: 4 });
    expect(text).toContain("Signature events");
    expect(text).toContain("best 4 of 6");
    expect(text.toLowerCase()).not.toContain("fee");
    expect(text.toLowerCase()).not.toContain("payout");
  });
});

describe("picks and deadlines", () => {
  it("fills the next open slot, replaces the last slot when the tier is full, and clears a tap on the same golfer", () => {
    expect(nextPickChange([], 1, "Ada", 1)).toEqual({ action: "insert", slot: 1 });
    const first = { id: "row-1", tier: 1, slot: 1, player_name: "Ada" };
    expect(nextPickChange([first], 1, "Bea", 1)).toMatchObject({ action: "update", id: "row-1" });
    expect(nextPickChange([first], 1, "Ada", 1)).toEqual({ action: "delete", id: "row-1" });
    expect(nextPickChange([first], 2, "Ada", 1).action).toBe("reject");
  });

  it("locks the default deadline at New York midnight", () => {
    expect(defaultTierDeadline("2026-04-09")).toBe("2026-04-09T04:00:00.000Z");
    expect(defaultTierDeadline("2026-01-15")).toBe("2026-01-15T05:00:00.000Z");
  });

  it("prints win odds as a percent", () => {
    expect(formatWinPct(0.042)).toBe("4.2%");
  });
});

describe("2027 event list", () => {
  const sql = readFileSync(
    join(dirname(fileURLToPath(import.meta.url)), "../../supabase/migrations/20261212140000_tier_pools.sql"),
    "utf8",
  );

  it("keeps the migration seed lined up with the nine signature events", () => {
    expect(SIGNATURE_2027).toHaveLength(9);
    expect(SIGNATURE_2027.some(event => event.datagolf_event_id === 11 && event.name === "THE PLAYERS Championship")).toBe(true);
    for (const event of SIGNATURE_2027) {
      expect(sql).toContain(event.name);
      expect(sql).toContain(String(event.datagolf_event_id));
      if (event.start_date) expect(sql).toContain(event.start_date);
      if (event.end_date) expect(sql).toContain(event.end_date);
    }
    expect(sql).toContain("(2027, 'signature', 11, 'THE PLAYERS Championship', date '2027-03-11', date '2027-03-14', 4, true)");
    expect(sql).toContain("date '2027-04-08', date '2027-04-11'");
    expect(sql).toContain("date '2027-05-20', date '2027-05-23'");
    expect(sql).toContain("date '2027-06-17', date '2027-06-20'");
    expect(sql).toContain("date '2027-07-15', date '2027-07-18'");
    for (const event of MAJORS_2027) {
      expect(sql).toContain(event.name);
      expect(sql).toContain(String(event.datagolf_event_id));
    }
  });
});
