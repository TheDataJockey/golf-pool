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
import { computeSeasonTotals } from "../lib/scoring.js";
import { canManagePool, showPoolSwitcher } from "../lib/pools.js";
import { createDemoClient } from "./demoClient.js";
import { TIER_POOL_ID } from "./tierFixture.js";
import {
  DEMO_ADMIN_EMAIL,
  DEMO_COMMISSIONER_EMAIL,
  DEMO_NEW_EMAIL,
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
import profiles from "./fixtures/profiles.json";
import pools from "./fixtures/pools.json";
import memberships from "./fixtures/pool_memberships.json";
import contestMembers from "./fixtures/contest_members.json";
import picks from "./fixtures/picks.json";
import contestPicks from "./fixtures/contest_picks.json";
import posts from "./fixtures/posts.json";

const REAL_ADMIN_EMAIL = "kjbialek@gmail.com";
const fixtureDir = join(dirname(fileURLToPath(import.meta.url)), "fixtures");
const samplePool = pools.find(pool => pool.slug === "baggers-sample");
const weekendPool = pools.find(pool => pool.slug === "weekend-warriors");

function norm(value) {
  return (value || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
}

describe("demo fixtures", () => {
  it("uses example.com addresses and never the real admin email", () => {
    const people = [...profiles, ...contestMembers, ...posts];
    const blob = JSON.stringify(people);
    expect(blob.includes(REAL_ADMIN_EMAIL)).toBe(false);
    expect(blob.toLowerCase().includes("@gmail.")).toBe(false);
    expect(blob.toLowerCase().includes("supabase.co")).toBe(false);
    for (const person of [...profiles, ...contestMembers]) {
      expect(person.email.endsWith("@example.com")).toBe(true);
      expect(person.ghin_number.startsWith("9001")).toBe(true);
    }
    for (const file of readdirSync(fixtureDir)) {
      const text = readFileSync(join(fixtureDir, file), "utf8").toLowerCase();
      expect(text.includes(REAL_ADMIN_EMAIL.toLowerCase())).toBe(false);
      expect(text.includes("@gmail.")).toBe(false);
    }
  });

  it("keeps the demo member in both pools and the admin off the production address", () => {
    const member = profiles.find(b => b.email === DEMO_MEMBER_EMAIL);
    const admin = profiles.find(b => b.email === DEMO_ADMIN_EMAIL);
    const commissioner = profiles.find(b => b.email === DEMO_COMMISSIONER_EMAIL);
    expect(member.pools).toEqual(["main", "contest"]);
    expect(member.is_active).toBe(true);
    expect(admin.pools).toContain("main");
    expect(admin.is_platform_admin).toBe(true);
    expect(commissioner.is_platform_admin).toBe(false);
    const seasonPools = memberships.filter(row => row.profile_id === member.id && row.status === "active");
    expect(seasonPools).toHaveLength(2);
    expect(DEMO_ADMIN_EMAIL).not.toBe(REAL_ADMIN_EMAIL);
    expect(contestMembers.some(m => m.email === DEMO_MEMBER_EMAIL)).toBe(true);
    expect(meta.memberBaggerId).toBe(member.id);
    expect(meta.pickLink).toBe(`/pick?bagger=${member.id}&week=${DEMO_OPEN_WEEK}&pool=baggers-sample`);
  });

  it("gives the demo member a full completed-week history and an open week to pick", () => {
    const member = profiles.find(b => b.email === DEMO_MEMBER_EMAIL);
    const contest = contestMembers.find(m => m.email === DEMO_MEMBER_EMAIL);
    const mine = picks.filter(p => p.bagger_id === member.id && p.pool_id === samplePool.id);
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
      .select("*, profiles(name, avatar_url), tournaments(week_number, name)")
      .eq("pool_id", samplePool.id);
    expect(error).toBeNull();
    const mine = data.filter(row => row.profiles.name === "Casey Morgan");
    expect(mine.length).toBe(meta.completedPoolWeeks.length);
    expect(mine[0].tournaments.week_number).toBeTypeOf("number");
    const members = profiles.filter(person => memberships.some(row => row.pool_id === samplePool.id && row.profile_id === person.id));
    const { sorted } = computeSeasonTotals(members, data);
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
    const RealDate = Date;
    installDemoClock(DEMO_NOW);
    try {
      const client = createDemoClient();
      await client.auth.signInWithPassword({ email: DEMO_MEMBER_EMAIL, password: "demo" });
      const member = profiles.find(b => b.email === DEMO_MEMBER_EMAIL);
      const open = tournaments.find(t => t.week_number === DEMO_OPEN_WEEK);
      const first = await client.from("picks").upsert({
        pool_id: samplePool.id,
        bagger_id: member.id,
        tournament_id: open.id,
        golfer_name: "Wyndham Clark",
        earnings: 5000,
        finish_position: 1,
      }, { onConflict: "pool_id,bagger_id,tournament_id" });
      expect(first.error).toBeNull();
      await client.from("picks").upsert({
        pool_id: samplePool.id,
        bagger_id: member.id,
        tournament_id: open.id,
        golfer_name: "Scottie Scheffler",
        earnings: 9000,
      }, { onConflict: "pool_id,bagger_id,tournament_id" });
      const { data } = await client.from("picks").select("*").eq("bagger_id", member.id).eq("tournament_id", open.id);
      expect(data).toHaveLength(1);
      expect(data[0].golfer_name).toBe("Scottie Scheffler");
      expect(data[0].earnings).toBe(0);
      expect(data[0].finish_position).toBeNull();

      const fresh = createDemoClient();
      const again = await fresh.from("picks").select("*").eq("bagger_id", member.id).eq("tournament_id", open.id);
      expect(again.data).toHaveLength(0);
    } finally {
      globalThis.Date = RealDate;
    }
  });

  it("returns updated rows from update().select() and signs in the sample people", async () => {
    const client = createDemoClient();
    await client.auth.signInWithPassword({ email: DEMO_MEMBER_EMAIL, password: "demo" });
    const open = tournaments.find(t => t.week_number === DEMO_OPEN_WEEK);
    const blocked = await client.from("tournaments").update({ purse: 1 }).eq("id", open.id).select();
    expect(blocked.error).toBeTruthy();
    const { data, error } = await client
      .from("tournaments")
      .update({ contest_scoring_method: "standard_bet" })
      .eq("id", open.id)
      .select();
    expect(error).toBeNull();
    expect(data).toHaveLength(1);
    expect(data[0].contest_scoring_method).toBe("standard_bet");
    await client.auth.signOut();

    const rejected = await client.auth.signInWithPassword({ email: "someone@example.com", password: "nope" });
    expect(rejected.error).toBeTruthy();
    const member = await client.auth.signInWithPassword({ email: DEMO_MEMBER_EMAIL, password: "demo" });
    expect(member.error).toBeNull();
    expect(member.data.session.user.email).toBe(DEMO_MEMBER_EMAIL);
    await client.auth.signOut();
    const admin = await client.auth.signInWithPassword({ email: DEMO_ADMIN_EMAIL, password: "demo" });
    expect(admin.data.session.user.email).toBe(DEMO_ADMIN_EMAIL);
    await client.auth.signOut();
    const commissioner = await client.auth.signInWithPassword({ email: DEMO_COMMISSIONER_EMAIL, password: "demo" });
    expect(commissioner.data.session.user.email).toBe(DEMO_COMMISSIONER_EMAIL);
    const reset = await client.auth.resetPasswordForEmail(DEMO_MEMBER_EMAIL);
    expect(reset.error.message).toMatch(/does not send email/);
  });

  it("hides private columns on the safe views except for the viewer and the admin", async () => {
    const client = createDemoClient();
    const hidden = await client.from("profiles_safe").select("*");
    expect(hidden.data.every(row => row.email == null && row.dob == null && row.ghin_number == null && row.driver == null)).toBe(true);
    expect(hidden.data.every(row => row.name && row.id)).toBe(true);

    await client.auth.signInWithPassword({ email: DEMO_MEMBER_EMAIL, password: "demo" });
    const asMember = await client.from("profiles_safe").select("*");
    const mine = asMember.data.find(row => row.name === "Casey Morgan");
    const other = asMember.data.find(row => row.name === "Riley Chen");
    expect(mine.email).toBe(DEMO_MEMBER_EMAIL);
    expect(mine.ghin_number).toBe("9001001");
    expect(mine.dob).toBeTruthy();
    expect(other.email).toBeNull();
    expect(other.ghin_number).toBeNull();
    expect(other.driver).toBeNull();

    const lookup = await client.from("profiles_safe").select("id, name, email").eq("email", DEMO_MEMBER_EMAIL).single();
    expect(lookup.error).toBeNull();
    expect(lookup.data.name).toBe("Casey Morgan");
    const missed = await client.from("contest_members_safe").select("*").eq("email", "riley.chen@example.com");
    expect(missed.data).toHaveLength(0);

    await client.auth.signOut();
    await client.auth.signInWithPassword({ email: DEMO_ADMIN_EMAIL, password: "demo" });
    const asAdmin = await client.from("profiles_safe").select("email");
    expect(asAdmin.data.every(row => row.email?.endsWith("@example.com"))).toBe(true);
    const contest = await client.from("contest_members_safe").select("*");
    expect(contest.data.find(row => row.name === "Parker Walsh").email).toBe("parker.walsh@example.com");
    expect(contest.data.find(row => row.name === "Parker Walsh").ghin_number).toBe("9001011");
  });

  it("lets a member change an open pick and blocks a closed one", async () => {
    const RealDate = Date;
    installDemoClock(DEMO_NOW);
    try {
      const client = createDemoClient();
      await client.auth.signInWithPassword({ email: DEMO_MEMBER_EMAIL, password: "demo" });
      const member = profiles.find(b => b.email === DEMO_MEMBER_EMAIL);
      const closed = tournaments.find(t => t.week_number === 1);
      const closedWrite = await client.from("picks").upsert({
        pool_id: samplePool.id,
        bagger_id: member.id,
        tournament_id: closed.id,
        golfer_name: "Someone Else",
        earnings: 0,
      }, { onConflict: "pool_id,bagger_id,tournament_id" });
      expect(closedWrite.error?.message).toMatch(/closed/);

      await client.auth.signOut();
      await client.auth.signInWithPassword({ email: DEMO_ADMIN_EMAIL, password: "demo" });
      const adminWrite = await client.from("picks").upsert({
        pool_id: samplePool.id,
        bagger_id: member.id,
        tournament_id: closed.id,
        golfer_name: "Wyndham Clark",
        earnings: 10,
      }, { onConflict: "pool_id,bagger_id,tournament_id" });
      expect(adminWrite.error).toBeNull();
    } finally {
      globalThis.Date = RealDate;
    }
  });

  it("gives Casey three pools with different standings, and keeps a pick in one pool", async () => {
    const RealDate = Date;
    installDemoClock(DEMO_NOW);
    try {
      const client = createDemoClient();
      await client.auth.signInWithPassword({ email: DEMO_MEMBER_EMAIL, password: "demo" });
      const { data: mine } = await client.from("v_my_pools").select("*");
      expect(showPoolSwitcher(mine)).toBe(true);
      expect(mine.map(pool => pool.slug).sort()).toEqual(["baggers-sample", "sunday-majors", "weekend-warriors"]);

      const sample = await client.from("picks").select("*, profiles(name)").eq("pool_id", samplePool.id);
      const weekend = await client.from("picks").select("*, profiles(name)").eq("pool_id", weekendPool.id);
      const sampleMembers = profiles.filter(person => memberships.some(row => row.pool_id === samplePool.id && row.profile_id === person.id && row.status === "active"));
      const weekendMembers = profiles.filter(person => memberships.some(row => row.pool_id === weekendPool.id && row.profile_id === person.id && row.status === "active"));
      const sampleTotal = computeSeasonTotals(sampleMembers, sample.data).totals["Casey Morgan"];
      const weekendTotal = computeSeasonTotals(weekendMembers, weekend.data).totals["Casey Morgan"];
      expect(sampleTotal).not.toBe(weekendTotal);

      const member = profiles.find(person => person.email === DEMO_MEMBER_EMAIL);
      const open = tournaments.find(t => t.week_number === DEMO_OPEN_WEEK);
      const before = await client.from("picks").select("*").eq("pool_id", samplePool.id).eq("bagger_id", member.id).eq("tournament_id", open.id);
      await client.from("picks").upsert({
        pool_id: weekendPool.id,
        bagger_id: member.id,
        tournament_id: open.id,
        golfer_name: "Scottie Scheffler",
        earnings: 0,
      }, { onConflict: "pool_id,bagger_id,tournament_id" });
      const after = await client.from("picks").select("*").eq("pool_id", samplePool.id).eq("bagger_id", member.id).eq("tournament_id", open.id);
      expect(after.data).toEqual(before.data);
    } finally {
      globalThis.Date = RealDate;
    }
  });

  it("lets Riley manage Weekend Warriors only, and hides the other pool's picks", async () => {
    const client = createDemoClient();
    await client.auth.signInWithPassword({ email: DEMO_COMMISSIONER_EMAIL, password: "demo" });
    const { data: mine } = await client.from("v_my_pools").select("*");
    const warriors = mine.find(pool => pool.slug === "weekend-warriors");
    const baggersPool = mine.find(pool => pool.slug === "baggers-sample");
    expect(baggersPool).toBeUndefined();
    const profile = { is_platform_admin: false };
    expect(canManagePool(profile, warriors)).toBe(true);
    const denied = await client.rpc("pool_set_member", { p_pool: samplePool.id, p_profile: profiles[0].id, p_status: "inactive" });
    expect(denied.error.message).toMatch(/commissioners only/);
    const allowed = await client.rpc("pool_set_member", {
      p_pool: weekendPool.id,
      p_profile: memberships.find(row => row.pool_id === weekendPool.id && row.role === "member").profile_id,
      p_status: "inactive",
    });
    expect(allowed.error).toBeNull();
    const other = await client.from("picks").select("*").eq("pool_id", samplePool.id);
    expect(other.data).toEqual([]);
  });

  it("starts a brand-new player with no pool and lets them create one", async () => {
    const client = createDemoClient();
    await client.auth.signInWithPassword({ email: DEMO_NEW_EMAIL, password: "demo" });
    const none = await client.from("v_my_pools").select("*");
    expect(none.data).toEqual([]);
    const created = await client.rpc("create_pool", { p_name: "Tuesday Night", p_season: 2026 });
    expect(created.error).toBeNull();
    const mine = await client.from("v_my_pools").select("*");
    expect(mine.data).toHaveLength(1);
    expect(mine.data[0].role).toBe("commissioner");
    expect(mine.data[0].name).toBe("Tuesday Night");
    const invites = await client.rpc("prepare_pool_invites", {
      p_pool: created.data,
      p_emails: ["pat@example.com", "pat@example.com", "nope"],
    });
    expect(invites.data.map(row => row.outcome)).toEqual(["send", "duplicate", "invalid"]);
  });

  it("does not call the network for a blocked host", () => {
    expect(isBlockedDemoUrl("https://iijfldracspwgezcwhtg.supabase.co/functions/v1/get-live-positions")).toBe(true);
    expect(isBlockedDemoUrl("https://api.datagolf.com/preds/live-tournament-stats")).toBe(true);
    expect(isBlockedDemoUrl("https://api.resend.com/emails")).toBe(true);
    expect(isBlockedDemoUrl("/Baggers_Logo.png")).toBe(false);
    expect(isBlockedDemoUrl("https://fonts.googleapis.com/css2?family=DM+Sans")).toBe(false);
  });
});

describe("tier pool demo", () => {
  it("keeps Casey on her own card, scores the best 4, and locks the closed major", async () => {
    const RealDate = Date;
    installDemoClock(DEMO_NOW);
    try {
      const client = createDemoClient();
      await client.auth.signInWithPassword({ email: DEMO_MEMBER_EMAIL, password: "demo" });
      const casey = profiles.find(person => person.email === DEMO_MEMBER_EMAIL);
      const avery = profiles.find(person => person.name === "Avery Brooks");
      const own = await client.from("tier_picks").select("*").eq("pool_id", TIER_POOL_ID);
      expect(own.data.some(row => row.profile_id === avery.id && row.pool_event_id === 1)).toBe(true);
      const hidden = await client.from("tier_picks").insert({
        pool_id: TIER_POOL_ID,
        profile_id: avery.id,
        pool_event_id: 2,
        tier: 1,
        slot: 1,
        player_name: "Ace Fairway",
        dg_id: 91001,
      });
      expect(hidden.error?.message).toMatch(/own picks/);
      expect(own.data.some(row => row.profile_id === casey.id)).toBe(true);

      const standings = await client.rpc("tier_standings", { p_pool: TIER_POOL_ID });
      const caseyRow = standings.data.find(row => row.profile_id === casey.id);
      const averyRow = standings.data.find(row => row.profile_id === avery.id);
      expect(caseyRow.season_score).toBe(10);
      expect(caseyRow.season_rank).toBe(1);
      expect(averyRow.season_score).toBe(38);
      expect(JSON.stringify(standings.data)).not.toContain("Ace Fairway");

      const closed = await client.from("tier_picks").update({ player_name: "Blair Rough" }).eq("pool_id", TIER_POOL_ID).eq("profile_id", casey.id).eq("tier", 1);
      expect(closed.error?.message).toMatch(/closed/);

      const openEvent = (await client.from("tier_pool_events").select("*").eq("pool_id", TIER_POOL_ID)).data.find(row => row.name === "Sample Open");
      const saved = await client.from("tier_picks").insert({
        pool_id: TIER_POOL_ID,
        profile_id: casey.id,
        pool_event_id: openEvent.id,
        tier: 1,
        slot: 1,
        player_name: "Ace Fairway",
        dg_id: 91001,
      });
      expect(saved.error).toBeNull();
    } finally {
      globalThis.Date = RealDate;
    }
  });

  it("lets the commissioner fix a locked card, and a new signature pool starts with nine events", async () => {
    const client = createDemoClient();
    await client.auth.signInWithPassword({ email: DEMO_ADMIN_EMAIL, password: "demo" });
    const casey = profiles.find(person => person.email === DEMO_MEMBER_EMAIL);
    const fixed = await client.from("tier_picks").update({ player_name: "Blair Rough", dg_id: 91002 }).eq("pool_id", TIER_POOL_ID).eq("profile_id", casey.id).eq("tier", 1);
    expect(fixed.error).toBeNull();

    await client.auth.signOut();
    await client.auth.signInWithPassword({ email: DEMO_MEMBER_EMAIL, password: "demo" });
    const created = await client.rpc("create_pool", { p_name: "Elevated 2027", p_season: 2027, p_pool_type: "signature" });
    expect(created.error).toBeNull();
    const events = await client.from("tier_pool_events").select("*").eq("pool_id", created.data);
    expect(events.data).toHaveLength(9);
    expect(events.data.map(row => row.name)).toContain("Cadillac Championship");
    expect(events.data.map(row => row.name)).toContain("THE PLAYERS Championship");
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
