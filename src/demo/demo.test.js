// ============================================================
// demo.test.js
// ------------------------------------------------------------
// Checks the demo fixtures and the in-memory client.
// People must be synthetic. Golf results must be the exported
// 2026 numbers, including The Open's partial purse.
// ============================================================

import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { ADMIN_EMAIL } from "../lib/constants.js";
import { computeSeasonTotals } from "../lib/scoring.js";
import { createDemoClient } from "./demoClient.js";
import {
  DEMO_ADMIN_EMAIL,
  DEMO_MEMBER_EMAIL,
  DEMO_NOW,
  DEMO_OPEN_WEEK,
} from "./identity.js";
import { isBlockedDemoUrl } from "./networkGuard.js";
import { installDemoClock } from "./runtime.js";
import meta from "./fixtures/meta.json";
import tournaments from "./fixtures/tournaments.json";
import results from "./fixtures/tournament_results.json";
import weeklyField from "./fixtures/weekly_field.json";
import field from "./fixtures/field.json";
import baggers from "./fixtures/baggers.json";
import contestMembers from "./fixtures/contest_members.json";
import picks from "./fixtures/picks.json";
import contestPicks from "./fixtures/contest_picks.json";
import posts from "./fixtures/posts.json";

const fixtureDir = join(dirname(fileURLToPath(import.meta.url)), "fixtures");

function norm(value) {
  return (value || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
}

describe("demo fixtures", () => {
  it("uses example.com addresses and never the real admin email", () => {
    const people = [...baggers, ...contestMembers, ...posts];
    const blob = JSON.stringify(people);
    expect(blob.includes(ADMIN_EMAIL)).toBe(false);
    expect(blob.toLowerCase().includes("@gmail.")).toBe(false);
    expect(blob.toLowerCase().includes("supabase.co")).toBe(false);
    for (const person of [...baggers, ...contestMembers]) {
      expect(person.email.endsWith("@example.com")).toBe(true);
      expect(person.ghin_number.startsWith("9001")).toBe(true);
    }
    for (const file of readdirSync(fixtureDir)) {
      const text = readFileSync(join(fixtureDir, file), "utf8").toLowerCase();
      expect(text.includes(ADMIN_EMAIL.toLowerCase())).toBe(false);
      expect(text.includes("@gmail.")).toBe(false);
    }
  });

  it("keeps the demo member in both pools and the admin off the production address", () => {
    const member = baggers.find(b => b.email === DEMO_MEMBER_EMAIL);
    const admin = baggers.find(b => b.email === DEMO_ADMIN_EMAIL);
    expect(member.pools).toEqual(["main", "contest"]);
    expect(member.is_active).toBe(true);
    expect(admin.pools).toContain("main");
    expect(DEMO_ADMIN_EMAIL).not.toBe(ADMIN_EMAIL);
    expect(contestMembers.some(m => m.email === DEMO_MEMBER_EMAIL)).toBe(true);
    expect(meta.memberBaggerId).toBe(member.id);
    expect(meta.pickLink).toBe(`/pick?bagger=${member.id}&week=${DEMO_OPEN_WEEK}`);
  });

  it("gives the demo member a full completed-week history and an open week to pick", () => {
    const member = baggers.find(b => b.email === DEMO_MEMBER_EMAIL);
    const contest = contestMembers.find(m => m.email === DEMO_MEMBER_EMAIL);
    const mine = picks.filter(p => p.bagger_id === member.id);
    const byWeek = new Map(tournaments.map(t => [t.id, t]));
    const weeks = mine.map(p => byWeek.get(p.tournament_id).week_number);
    expect(weeks.slice().sort((a, b) => a - b)).toEqual(meta.completedPoolWeeks);
    expect(weeks).not.toContain(DEMO_OPEN_WEEK);
    expect(new Set(mine.map(p => norm(p.golfer_name))).size).toBe(mine.length);

    const contestWeeks = contestPicks
      .filter(p => p.member_id === contest.id)
      .map(p => byWeek.get(p.tournament_id).week_number);
    for (const week of meta.completedPoolWeeks) {
      expect(contestWeeks.filter(value => value === week)).toHaveLength(5);
    }
    expect(contestWeeks).not.toContain(DEMO_OPEN_WEEK);
  });

  it("copies earnings and finishes from the exported results", () => {
    const byTournament = new Map();
    for (const row of results) {
      if (!byTournament.has(row.tournament_id)) byTournament.set(row.tournament_id, new Map());
      byTournament.get(row.tournament_id).set(norm(row.player_name), row);
    }
    const open = tournaments.find(t => t.week_number === DEMO_OPEN_WEEK);
    for (const pick of picks) {
      const tournament = tournaments.find(t => t.id === pick.tournament_id);
      const result = byTournament.get(pick.tournament_id).get(norm(pick.golfer_name));
      expect(result).toBeTruthy();
      if (tournament.week_number === DEMO_OPEN_WEEK) {
        expect(pick.earnings).toBe(0);
        expect(pick.finish_position).toBeNull();
      } else {
        expect(pick.earnings).toBe(Number(result.earnings || 0));
        expect(pick.finish_position).toBe(result.finish_position);
      }
    }
    expect(field.map(player => player.player_name).slice().sort()).toEqual(
      results.filter(row => row.tournament_id === open.id).map(row => row.player_name).slice().sort()
    );
    expect(field.every(player => player.current_position == null && player.owgr_rank == null)).toBe(true);
  });

  it("leaves The Open purse ratio as stored, about 78 percent", () => {
    const open = tournaments.find(t => t.name === "The Open");
    const sum = results
      .filter(row => row.tournament_id === open.id)
      .reduce((total, row) => total + Number(row.earnings || 0), 0);
    expect(sum / open.purse).toBeGreaterThan(0.75);
    expect(sum / open.purse).toBeLessThan(0.82);
  });

  it("keeps the raw weekly_field export separate from the open-week field", () => {
    expect(new Set(weeklyField.map(row => row.event_name))).toEqual(
      new Set(["PGA TOUR Q-School presented by Korn Ferry"])
    );
    expect(field[0].event_name).toBe("THE CJ CUP Byron Nelson");
    expect(results).toHaveLength(3381);
    expect(tournaments).toHaveLength(33);
  });
});

describe("demo client", () => {
  it("joins picks the way the app selects them", async () => {
    const client = createDemoClient();
    const { data, error } = await client
      .from("picks")
      .select("*, baggers(name, avatar_url), tournaments(week_number, name)");
    expect(error).toBeNull();
    const mine = data.filter(row => row.baggers.name === "Casey Morgan");
    expect(mine.length).toBe(meta.completedPoolWeeks.length);
    expect(mine[0].tournaments.week_number).toBeTypeOf("number");
    const { sorted } = computeSeasonTotals(
      baggers,
      data,
    );
    expect(sorted[0][1]).toBeGreaterThan(0);
  });

  it("orders null world ranks last and still returns every golfer", async () => {
    const client = createDemoClient();
    const { data } = await client
      .from("weekly_field")
      .select("*")
      .order("owgr_rank", { ascending: true, nullsFirst: false });
    expect(data).toHaveLength(field.length);
    expect(data[0].player_name <= data[data.length - 1].player_name).toBe(true);
  });

  it("finds one tournament when the week number arrives as a string", async () => {
    const client = createDemoClient();
    const { data, error } = await client
      .from("tournaments")
      .select("*")
      .eq("week_number", String(DEMO_OPEN_WEEK))
      .single();
    expect(error).toBeNull();
    expect(data.name).toBe("THE CJ CUP Byron Nelson");
    const masters = await client.from("tournaments").select("logo_url").eq("name", "Masters Tournament").single();
    expect(tournaments.find(row => row.name === "Masters Tournament").logo_url).toMatch(/^https:/);
    expect(masters.data.logo_url).toBeNull();
  });

  it("saves a pick in memory, replaces it, and forgets it in a fresh client", async () => {
    const client = createDemoClient();
    const member = baggers.find(b => b.email === DEMO_MEMBER_EMAIL);
    const open = tournaments.find(t => t.week_number === DEMO_OPEN_WEEK);
    const first = await client.from("picks").upsert({
      bagger_id: member.id,
      tournament_id: open.id,
      golfer_name: "Wyndham Clark",
      earnings: 0,
    }, { onConflict: "bagger_id,tournament_id" });
    expect(first.error).toBeNull();
    await client.from("picks").upsert({
      bagger_id: member.id,
      tournament_id: open.id,
      golfer_name: "Scottie Scheffler",
      earnings: 0,
    }, { onConflict: "bagger_id,tournament_id" });
    const { data } = await client.from("picks").select("*").eq("bagger_id", member.id).eq("tournament_id", open.id);
    expect(data).toHaveLength(1);
    expect(data[0].golfer_name).toBe("Scottie Scheffler");

    const fresh = createDemoClient();
    const again = await fresh.from("picks").select("*").eq("bagger_id", member.id).eq("tournament_id", open.id);
    expect(again.data).toHaveLength(0);
  });

  it("returns updated rows from update().select() and signs in only the two sample people", async () => {
    const client = createDemoClient();
    const open = tournaments.find(t => t.week_number === DEMO_OPEN_WEEK);
    const { data, error } = await client
      .from("tournaments")
      .update({ contest_scoring_method: "standard_bet" })
      .eq("id", open.id)
      .select();
    expect(error).toBeNull();
    expect(data).toHaveLength(1);
    expect(data[0].contest_scoring_method).toBe("standard_bet");

    const rejected = await client.auth.signInWithPassword({ email: "someone@example.com", password: "nope" });
    expect(rejected.error).toBeTruthy();
    const member = await client.auth.signInWithPassword({ email: DEMO_MEMBER_EMAIL, password: "demo" });
    expect(member.error).toBeNull();
    expect(member.data.session.user.email).toBe(DEMO_MEMBER_EMAIL);
    await client.auth.signOut();
    const admin = await client.auth.signInWithPassword({ email: DEMO_ADMIN_EMAIL, password: "demo" });
    expect(admin.data.session.user.email).toBe(DEMO_ADMIN_EMAIL);
    const reset = await client.auth.resetPasswordForEmail(DEMO_MEMBER_EMAIL);
    expect(reset.error.message).toMatch(/does not send email/);
  });

  it("does not call the network for a blocked host", () => {
    expect(isBlockedDemoUrl("https://iijfldracspwgezcwhtg.supabase.co/functions/v1/get-live-positions")).toBe(true);
    expect(isBlockedDemoUrl("https://api.datagolf.com/preds/live-tournament-stats")).toBe(true);
    expect(isBlockedDemoUrl("https://api.resend.com/emails")).toBe(true);
    expect(isBlockedDemoUrl("/Baggers_Logo.png")).toBe(false);
    expect(isBlockedDemoUrl("https://fonts.googleapis.com/css2?family=DM+Sans")).toBe(false);
  });
});

describe("demo clock", () => {
  it("freezes new Date() and still parses explicit timestamps", () => {
    const RealDate = Date;
    try {
      installDemoClock(DEMO_NOW);
      expect(new Date().toISOString()).toBe(DEMO_NOW);
      expect(Date.now()).toBe(RealDate.parse(DEMO_NOW));
      expect(new Date("2026-05-21T12:00:00.000Z").toISOString()).toBe("2026-05-21T12:00:00.000Z");
    } finally {
      globalThis.Date = RealDate;
    }
  });
});
