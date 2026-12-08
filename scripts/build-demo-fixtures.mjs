// ============================================================
// build-demo-fixtures.mjs
// ------------------------------------------------------------
// Builds the SYNTHETIC half of the demo (members, picks, posts,
// and the open-week field list) from the committed golf fixtures.
//
// Golf files are not invented here:
//   src/demo/fixtures/tournaments.json
//   src/demo/fixtures/tournament_results.json
//   src/demo/fixtures/weekly_field.json   (raw export; not the field the demo shows)
//
// Refresh those three with scripts/export-demo-golf.mjs, then
// re-run this file. People, emails, GHIN numbers, birthdays,
// and every pick are generated below — never copied from the
// live member tables.
//
//   node scripts/build-demo-fixtures.mjs
// ============================================================

import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  DEMO_ADMIN_EMAIL,
  DEMO_COMMISSIONER_EMAIL,
  DEMO_MEMBER_EMAIL,
  DEMO_NOW,
  DEMO_OPEN_WEEK,
} from "../src/demo/identity.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const dir = path.join(root, "src/demo/fixtures");

const tournaments = JSON.parse(fs.readFileSync(path.join(dir, "tournaments.json"), "utf8"));
const results = JSON.parse(fs.readFileSync(path.join(dir, "tournament_results.json"), "utf8"));

function id(seed) {
  const h = createHash("sha256").update(seed).digest("hex");
  const variant = (8 + (parseInt(h.slice(16, 18), 16) % 4)).toString(16);
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-${variant}${h.slice(18, 21)}-${h.slice(21, 33)}`;
}

function hash(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function norm(str) {
  return (str || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
}

function endedBeforeDemo(tournament) {
  const end = tournament.end_datetime
    ? Date.parse(tournament.end_datetime)
    : Date.parse(`${tournament.end_date}T00:00:00Z`) + 24 * 60 * 60 * 1000;
  return end < Date.parse(DEMO_NOW);
}

function submittedAt(tournament) {
  const start = new Date(`${tournament.start_date}T15:00:00Z`);
  start.setUTCDate(start.getUTCDate() - 3);
  return start.toISOString();
}

// Invented roster. `contestOnly` is a Mookie's Pool member who is
// not in the season pool. `active: false` keeps historical picks
// but drops the person from "current" lists, matching the app.
const ROSTER = [
  { key: "casey",  name: "Casey Morgan",   email: DEMO_MEMBER_EMAIL, username: "caseym",  role: "member", pools: ["main", "contest"], emoji: "🏌️", dob: "1991-04-18", ghin: "9001001", active: true,  driver: "TaylorMade Qi10", fairway: "TaylorMade Qi10 3-wood", irons: "Titleist T150", putter: "Scotty Cameron Special Select", ball: "Titleist Pro V1", shirt: ["Peter Millar"], pant: ["Peter Millar"], shoe: ["FootJoy"], weather: ["Galvin Green"] },
  { key: "jordan", name: "Jordan Hale",    email: DEMO_ADMIN_EMAIL,  username: "jordanh", role: "admin",  pools: ["main", "contest"], emoji: "👑", dob: "1984-11-02", ghin: "9001002", active: true,  driver: "Ping G430 Max", fairway: "Ping G430 3-wood", irons: "Ping i530", putter: "Ping PLD Anser", ball: "Titleist Pro V1x", shirt: ["Nike"], pant: ["Nike"], shoe: ["Nike"], weather: ["Zero Restriction"] },
  { key: "riley",  name: "Riley Chen",     email: "riley.chen@example.com", username: "rileyc", role: "member", pools: ["main", "contest"], emoji: "🎯", dob: "1993-07-09", ghin: "9001003", active: true, driver: "Callaway Paradym", fairway: "Callaway Paradym 3-wood", irons: "Callaway Apex", putter: "Odyssey Ai-One", ball: "Callaway Chrome Soft", shirt: ["Travis Mathew"], pant: ["Travis Mathew"], shoe: ["Adidas"], weather: ["Sun Ice"] },
  { key: "sam",    name: "Sam Okonkwo",    email: "sam.okonkwo@example.com", username: "samok", role: "member", pools: ["main", "contest"], emoji: "🔥", dob: "1988-01-22", ghin: "9001004", active: true, driver: "Titleist GT2", fairway: "Titleist GT2 3-wood", irons: "Titleist T200", putter: "Scotty Cameron Phantom", ball: "Titleist Pro V1", shirt: ["Malbon"], pant: ["Malbon"], shoe: ["G/FORE"], weather: ["Galvin Green"] },
  { key: "avery",  name: "Avery Brooks",   email: "avery.brooks@example.com", username: "averyb", role: "member", pools: ["main"], emoji: "⛳", dob: "1996-09-30", ghin: "9001005", active: true, driver: "Cobra Darkspeed", fairway: "Cobra Darkspeed 3-wood", irons: "Mizuno JPX 925", putter: "TaylorMade Spider", ball: "TaylorMade TP5", shirt: ["Polo Ralph Lauren"], pant: ["Polo Ralph Lauren"], shoe: ["FootJoy"], weather: ["Peter Millar"] },
  { key: "quinn",  name: "Quinn Patel",    email: "quinn.patel@example.com", username: "quinnp", role: "member", pools: ["main", "contest"], emoji: "🦅", dob: "1990-12-14", ghin: "9001006", active: true, driver: "Titleist TSR3", fairway: "Titleist TSR2 5-wood", irons: "Srixon ZX5", putter: "Bettinardi Queen B", ball: "Srixon Z-Star", shirt: ["Greyson"], pant: ["Greyson"], shoe: ["Ecco"], weather: ["Galvin Green"] },
  { key: "morgan", name: "Morgan Ellis",   email: "morgan.ellis@example.com", username: "morgane", role: "member", pools: ["main", "contest"], emoji: "💪", dob: "1986-05-27", ghin: "9001007", active: true, driver: "TaylorMade Qi35", fairway: "TaylorMade Qi35 3-wood", irons: "TaylorMade P790", putter: "TaylorMade Spider Tour", ball: "TaylorMade TP5x", shirt: ["Lululemon"], pant: ["Lululemon"], shoe: ["FootJoy"], weather: ["Patagonia"] },
  { key: "taylor", name: "Taylor Nguyen",  email: "taylor.nguyen@example.com", username: "taylorn", role: "member", pools: ["main"], emoji: "😎", dob: "1994-03-03", ghin: "9001008", active: true, driver: "Callaway Elyte", fairway: "Callaway Elyte 3-wood", irons: "Ping Blueprint S", putter: "Odyssey White Hot", ball: "Callaway Chrome Tour", shirt: ["Johnnie-O"], pant: ["Johnnie-O"], shoe: ["Puma"], weather: ["Sun Ice"] },
  { key: "drew",   name: "Drew Alvarez",   email: "drew.alvarez@example.com", username: "drewa", role: "member", pools: ["main", "contest"], emoji: "🏆", dob: "1982-08-19", ghin: "9001009", active: true, driver: "Ping G440", fairway: "Ping G440 3-wood", irons: "Titleist T100", putter: "Scotty Cameron Newport", ball: "Titleist Pro V1", shirt: ["Peter Millar"], pant: ["FootJoy"], shoe: ["FootJoy"], weather: ["Galvin Green"] },
  { key: "reese",  name: "Reese Dalton",   email: "reese.dalton@example.com", username: "reesed", role: "member", pools: ["main", "contest"], emoji: "🦬", dob: "1979-06-11", ghin: "9001010", active: false, driver: "Cobra Aerojet", fairway: "Cobra Aerojet 3-wood", irons: "Cobra King Tour", putter: "Ping Tyne", ball: "Vice Pro", shirt: ["Adidas"], pant: ["Adidas"], shoe: ["Adidas"], weather: ["Zero Restriction"] },
  { key: "parker", name: "Parker Walsh",   email: "parker.walsh@example.com", username: "parkerw", role: "member", pools: ["contest"], contestOnly: true, emoji: "🦁", dob: "1998-02-25", ghin: "9001011", active: true, driver: "Mizuno ST-Max", fairway: "Mizuno ST-Max 3-wood", irons: "Mizuno Pro 245", putter: "Mizuno M.Craft", ball: "Mizuno RB Tour", shirt: ["Criquet"], pant: ["Criquet"], shoe: ["Nike"], weather: ["Patagonia"] },
];

for (const person of ROSTER) {
  if (!person.email.endsWith("@example.com")) {
    throw new Error(`Refusing non-example.com email for ${person.key}`);
  }
}

function profileFrom(person, keyPrefix = "bagger") {
  return {
    id: id(`${keyPrefix}:${person.key}`),
    name: person.name,
    email: person.email,
    created_at: "2026-01-05T15:00:00.000Z",
    avatar_url: person.emoji,
    username: person.username,
    dob: person.dob,
    ghin_number: person.ghin,
    driver: person.driver,
    fairway_wood: person.fairway,
    irons: person.irons,
    putter: person.putter,
    golf_ball: person.ball,
    shirt_brands: person.shirt,
    pant_brands: person.pant,
    shoe_brands: person.shoe,
    weather_gear_brands: person.weather,
    custom_shirt: null,
    custom_pant: null,
    custom_shoe: null,
    custom_weather: null,
    pools: person.pools,
    is_active: person.active,
    is_platform_admin: person.role === "admin",
    can_create_pools: person.role === "admin",
    auth_user_id: id(`auth:${person.key}`),
  };
}

const baggers = ROSTER.filter(p => !p.contestOnly).map(p => profileFrom(p));

// Second sample pool. Riley Park runs it. Casey is in both season
// pools so the switcher shows up. The other five are new people.
const WEEKEND = [
  { key: "rileypark", name: "Riley Park", email: DEMO_COMMISSIONER_EMAIL, username: "rileypark", role: "commissioner", pools: ["main"], emoji: "⛳", dob: "1987-10-08", ghin: "9001012", active: true, commissioner: true, driver: "Titleist GT3", fairway: "Titleist GT3 3-wood", irons: "Titleist T100", putter: "Scotty Cameron Newport 2", ball: "Titleist Pro V1", shirt: ["Peter Millar"], pant: ["Peter Millar"], shoe: ["FootJoy"], weather: ["Galvin Green"] },
  { key: "noah", name: "Noah Kim", email: "noah.kim@example.com", username: "noahk", role: "member", pools: ["main"], emoji: "🎯", dob: "1992-02-14", ghin: "9001013", active: true, driver: "Callaway Paradym Ai Smoke", fairway: "Callaway Ai Smoke 3-wood", irons: "Callaway Apex Pro", putter: "Odyssey Ai-One", ball: "Callaway Chrome Tour", shirt: ["Malbon"], pant: ["Malbon"], shoe: ["Adidas"], weather: ["Sun Ice"] },
  { key: "harper", name: "Harper Singh", email: "harper.singh@example.com", username: "harpers", role: "member", pools: ["main"], emoji: "🦅", dob: "1995-06-21", ghin: "9001014", active: true, driver: "Ping G430", fairway: "Ping G430 3-wood", irons: "Ping i230", putter: "Ping Anser", ball: "Titleist Pro V1x", shirt: ["Nike"], pant: ["Nike"], shoe: ["Nike"], weather: ["Zero Restriction"] },
  { key: "logan", name: "Logan Reyes", email: "logan.reyes@example.com", username: "loganr", role: "member", pools: ["main"], emoji: "🔥", dob: "1989-09-03", ghin: "9001015", active: true, driver: "TaylorMade Qi10", fairway: "TaylorMade Qi10 5-wood", irons: "TaylorMade P7MC", putter: "TaylorMade Spider", ball: "TaylorMade TP5", shirt: ["Travis Mathew"], pant: ["Travis Mathew"], shoe: ["Puma"], weather: ["Peter Millar"] },
  { key: "skyler", name: "Skyler Ward", email: "skyler.ward@example.com", username: "skylerw", role: "member", pools: ["main"], emoji: "🏆", dob: "1997-01-17", ghin: "9001016", active: true, driver: "Cobra Darkspeed", fairway: "Cobra Darkspeed 3-wood", irons: "Mizuno Pro 243", putter: "Bettinardi Studio", ball: "Srixon Z-Star", shirt: ["Greyson"], pant: ["Greyson"], shoe: ["FootJoy"], weather: ["Galvin Green"] },
  { key: "jules", name: "Jules Romero", email: "jules.romero@example.com", username: "julesr", role: "member", pools: ["main"], emoji: "😎", dob: "1991-12-05", ghin: "9001017", active: true, driver: "Titleist TSR2", fairway: "Titleist TSR2 3-wood", irons: "Srixon ZX7", putter: "Scotty Cameron Phantom", ball: "Titleist Pro V1", shirt: ["Johnnie-O"], pant: ["Johnnie-O"], shoe: ["Ecco"], weather: ["Patagonia"] },
];

for (const person of WEEKEND) {
  if (!person.email.endsWith("@example.com")) throw new Error(`Refusing non-example.com email for ${person.key}`);
}

const weekendProfiles = WEEKEND.map(person => profileFrom(person, "weekend"));
const profiles = [...baggers, ...weekendProfiles];
const POOL_BAGGERS = id("pool:baggers-sample");
const POOL_WW = id("pool:weekend-warriors");

const baggerByKey = Object.fromEntries(ROSTER.filter(p => !p.contestOnly).map(p => [p.key, baggers.find(b => b.email === p.email)]));

const contestMembers = ROSTER.filter(p => p.pools.includes("contest")).map(p => ({
  id: id(`contest:${p.key}`),
  name: p.name,
  email: p.email,
  bagger_id: p.contestOnly ? null : baggerByKey[p.key].id,
  created_at: "2026-01-05T15:00:00.000Z",
  pools: p.contestOnly ? ["contest"] : ["contest"],
  avatar_url: p.emoji,
  username: p.username,
  dob: p.dob,
  ghin_number: p.ghin,
  driver: p.driver,
  fairway_wood: p.fairway,
  irons: p.irons,
  putter: p.putter,
  golf_ball: p.ball,
  shirt_brands: p.shirt,
  pant_brands: p.pant,
  shoe_brands: p.shoe,
  weather_gear_brands: p.weather,
  custom_shirt: null,
  custom_pant: null,
  custom_shoe: null,
  custom_weather: null,
  is_active: p.active,
}));

const resultsByTournament = new Map();
for (const row of results) {
  if (!resultsByTournament.has(row.tournament_id)) resultsByTournament.set(row.tournament_id, []);
  resultsByTournament.get(row.tournament_id).push(row);
}

const completed = tournaments
  .filter(t => t.is_pool_event !== false && endedBeforeDemo(t) && (resultsByTournament.get(t.id) || []).length > 0)
  .sort((a, b) => a.week_number - b.week_number);

const openTournament = tournaments.find(t => t.week_number === DEMO_OPEN_WEEK);
if (!openTournament) throw new Error(`Missing open week ${DEMO_OPEN_WEEK}`);
if (completed.some(t => t.week_number === DEMO_OPEN_WEEK)) {
  throw new Error("Open week was classified as completed. Check DEMO_NOW.");
}

function band(players, baggerIndex, weekNumber) {
  const sorted = players
    .filter(p => p.player_name)
    .slice()
    .sort((a, b) => (a.finish_position ?? 999) - (b.finish_position ?? 999) || a.player_name.localeCompare(b.player_name));
  const slot = (baggerIndex * 3 + weekNumber) % 7;
  let slice;
  if (slot <= 1) slice = sorted.filter(p => p.finish_position && p.finish_position <= 10);
  else if (slot <= 4) slice = sorted.filter(p => p.finish_position && p.finish_position > 10 && p.finish_position <= 40);
  else slice = sorted.filter(p => !p.finish_position || p.finish_position > 40);
  return slice.length ? slice : sorted;
}

function choose(players, used, seed) {
  if (!players.length) return null;
  const start = hash(seed) % players.length;
  for (let k = 0; k < players.length; k++) {
    const player = players[(start + k) % players.length];
    const key = norm(player.player_name);
    if (!used.has(key)) return player;
  }
  return null;
}

const picks = [];
for (let i = 0; i < baggers.length; i++) {
  const bagger = baggers[i];
  const person = ROSTER.find(p => p.email === bagger.email);
  const used = new Set();
  for (const tournament of completed) {
    const field = resultsByTournament.get(tournament.id) || [];
    const player = choose(band(field, i, tournament.week_number), used, `${bagger.id}:${tournament.id}`)
      || choose(field.filter(p => p.player_name), used, `${bagger.id}:${tournament.id}:fallback`);
    if (!player) throw new Error(`No golfer left for ${bagger.name} week ${tournament.week_number}`);
    used.add(norm(player.player_name));
    picks.push({
      id: id(`pick:${bagger.id}:${tournament.id}`),
      pool_id: POOL_BAGGERS,
      bagger_id: bagger.id,
      tournament_id: tournament.id,
      golfer_name: player.player_name,
      earnings: Number(player.earnings || 0),
      submitted_at: submittedAt(tournament),
      finish_position: player.finish_position,
      datagolf_name: player.datagolf_name,
    });
  }

  // The open week has not been played. A few sample members already
  // have a pick in; the demo member does not, so a visitor can make one.
  // Earnings stay 0 — we do not copy this event's eventual finish.
  if (person.key !== "casey" && person.active) {
    const field = resultsByTournament.get(openTournament.id) || [];
    const player = choose(field.filter(p => p.player_name), used, `${bagger.id}:${openTournament.id}:open`);
    if (!player) throw new Error(`No open-week golfer for ${bagger.name}`);
    used.add(norm(player.player_name));
    picks.push({
      id: id(`pick:${bagger.id}:${openTournament.id}`),
      pool_id: POOL_BAGGERS,
      bagger_id: bagger.id,
      tournament_id: openTournament.id,
      golfer_name: player.player_name,
      earnings: 0,
      submitted_at: submittedAt(openTournament),
      finish_position: null,
      datagolf_name: player.datagolf_name,
    });
  }
}

const caseyProfile = baggers.find(b => b.email === DEMO_MEMBER_EMAIL);
const wwRoster = [...weekendProfiles, caseyProfile];
for (let i = 0; i < wwRoster.length; i++) {
  const bagger = wwRoster[i];
  const used = new Set();
  for (const tournament of completed) {
    const field = resultsByTournament.get(tournament.id) || [];
    const player = choose(band(field, i + 5, tournament.week_number), used, `ww:${bagger.id}:${tournament.id}`)
      || choose(field.filter(p => p.player_name), used, `ww:${bagger.id}:${tournament.id}:fallback`);
    if (!player) throw new Error(`No Weekend Warriors golfer for ${bagger.name} week ${tournament.week_number}`);
    used.add(norm(player.player_name));
    picks.push({
      id: id(`pick:ww:${bagger.id}:${tournament.id}`),
      pool_id: POOL_WW,
      bagger_id: bagger.id,
      tournament_id: tournament.id,
      golfer_name: player.player_name,
      earnings: Number(player.earnings || 0),
      submitted_at: submittedAt(tournament),
      finish_position: player.finish_position,
      datagolf_name: player.datagolf_name,
    });
  }
  if (bagger.email === DEMO_MEMBER_EMAIL) continue;
  const field = resultsByTournament.get(openTournament.id) || [];
  const player = choose(field.filter(p => p.player_name), used, `ww:${bagger.id}:${openTournament.id}:open`);
  if (!player) throw new Error(`No open-week golfer for ${bagger.name}`);
  picks.push({
    id: id(`pick:ww:${bagger.id}:${openTournament.id}`),
    pool_id: POOL_WW,
    bagger_id: bagger.id,
    tournament_id: openTournament.id,
    golfer_name: player.player_name,
    earnings: 0,
    submitted_at: submittedAt(openTournament),
    finish_position: null,
    datagolf_name: player.datagolf_name,
  });
}

function seasonTotal(poolId, profileId) {
  return picks
    .filter(pick => pick.pool_id === poolId && pick.bagger_id === profileId)
    .reduce((sum, pick) => sum + Number(pick.earnings || 0), 0);
}
if (seasonTotal(POOL_BAGGERS, caseyProfile.id) === seasonTotal(POOL_WW, caseyProfile.id)) {
  throw new Error("Casey should have different standings in the two sample pools");
}

const contestPicks = [];
for (let i = 0; i < contestMembers.length; i++) {
  const member = contestMembers[i];
  const person = ROSTER.find(p => p.email === member.email);
  for (const tournament of completed) {
    const field = (resultsByTournament.get(tournament.id) || []).filter(p => p.player_name);
    const ordered = field.slice().sort((a, b) => a.player_name.localeCompare(b.player_name));
    const start = hash(`${member.id}:${tournament.id}`) % ordered.length;
    const chosen = [];
    for (let k = 0; chosen.length < 5 && k < ordered.length; k++) {
      chosen.push(ordered[(start + k * 17) % ordered.length]);
    }
    const unique = [];
    const seen = new Set();
    for (const player of chosen) {
      if (seen.has(player.player_name)) continue;
      seen.add(player.player_name);
      unique.push(player);
    }
    while (unique.length < 5) {
      const extra = ordered.find(p => !seen.has(p.player_name));
      if (!extra) break;
      seen.add(extra.player_name);
      unique.push(extra);
    }
    const tiebreaker = (hash(`${member.id}:${tournament.id}:tb`) % 25) - 12;
    for (const player of unique) {
      contestPicks.push({
        id: id(`cp:${member.id}:${tournament.id}:${player.player_name}`),
        member_id: member.id,
        tournament_id: tournament.id,
        golfer_name: player.player_name,
        datagolf_name: player.datagolf_name,
        submitted_at: submittedAt(tournament),
        tiebreaker,
      });
    }
  }

  // Everyone except the demo member already locked 5 picks for the
  // open week, so standings have other names once the visitor submits.
  if (person.key === "casey" || !person.active) continue;
  const field = (resultsByTournament.get(openTournament.id) || []).filter(p => p.player_name);
  const ordered = field.slice().sort((a, b) => a.player_name.localeCompare(b.player_name));
  const start = hash(`${member.id}:${openTournament.id}:open`) % ordered.length;
  const unique = [];
  const seen = new Set();
  for (let k = 0; unique.length < 5 && k < ordered.length; k++) {
    const player = ordered[(start + k * 13) % ordered.length];
    if (seen.has(player.player_name)) continue;
    seen.add(player.player_name);
    unique.push(player);
  }
  const tiebreaker = (hash(`${member.id}:${openTournament.id}:tb`) % 21) - 10;
  for (const player of unique) {
    contestPicks.push({
      id: id(`cp:${member.id}:${openTournament.id}:${player.player_name}`),
      member_id: member.id,
      tournament_id: openTournament.id,
      golfer_name: player.player_name,
      datagolf_name: player.datagolf_name,
      submitted_at: submittedAt(openTournament),
      tiebreaker,
    });
  }
}

const openField = (resultsByTournament.get(openTournament.id) || [])
  .filter(r => r.player_name)
  .slice()
  .sort((a, b) => a.player_name.localeCompare(b.player_name))
  .map(r => ({
    id: id(`field:${r.id}`),
    player_name: r.player_name,
    dg_id: r.dg_id,
    // tournament_results does not store OWGR. The only rank snapshot
    // in the database is weekly_field, and on export day that table
    // was a different event (Q-School). Ranks are left blank rather
    // than copied from the wrong event.
    owgr_rank: null,
    amateur: false,
    updated_at: "2026-05-18T12:00:00.000Z",
    event_name: openTournament.name,
    event_id: String(openTournament.datagolf_event_id),
    display_name: r.player_name,
    datagolf_name: r.datagolf_name,
    current_position: null,
    current_score: null,
    score_r1: null,
    score_r2: null,
    score_r3: null,
    score_r4: null,
    total_score: null,
    score_to_par: null,
    total_to_par: null,
    current_round_score: null,
    thru: null,
    r1: null,
    r2: null,
    r3: null,
    r4: null,
    made_cut: null,
  }));

const posts = [
  {
    id: id("post:1"),
    pool_id: POOL_BAGGERS,
    bagger_name: "Riley Chen",
    content: "PGA Championship week was a rollercoaster. Who is jumping into the CJ Cup?",
    category: "banter",
    reactions: { "🔥": 3, "🏌️": 2 },
    created_at: "2026-05-18T18:12:00.000Z",
    image_url: null,
  },
  {
    id: id("post:2"),
    pool_id: POOL_BAGGERS,
    bagger_name: "Sam Okonkwo",
    content: "Picks are open for THE CJ CUP Byron Nelson. Don't wait until Thursday morning.",
    category: "announcement",
    reactions: { "👏": 2 },
    created_at: "2026-05-18T20:40:00.000Z",
    image_url: null,
  },
  {
    id: id("post:3"),
    pool_id: POOL_BAGGERS,
    bagger_name: "Quinn Patel",
    content: "Still sitting on one golfer I haven't used yet. @Casey Morgan any leans?",
    category: "pick",
    reactions: { "😂": 1 },
    created_at: "2026-05-19T13:05:00.000Z",
    image_url: null,
  },
  {
    id: id("post:4"),
    pool_id: POOL_BAGGERS,
    bagger_name: "Avery Brooks",
    content: "Season leaderboard is tighter than it looks. One hot week changes everything.",
    category: "banter",
    reactions: { "💀": 2, "⛳": 1 },
    created_at: "2026-05-17T22:18:00.000Z",
    image_url: null,
  },
  {
    id: id("post:5"),
    pool_id: POOL_BAGGERS,
    bagger_name: "Morgan Ellis",
    content: "Mookie's Pool tiebreakers are going to matter if the top of the board stays bunched.",
    category: "pick",
    reactions: { "🏆": 1 },
    created_at: "2026-05-19T14:22:00.000Z",
    image_url: null,
  },
  {
    id: id("post:ww1"),
    pool_id: POOL_WW,
    bagger_name: "Riley Park",
    content: "Weekend Warriors is live. Different picks, same golf. Don't copy the other pool.",
    category: "announcement",
    reactions: { "⛳": 2 },
    created_at: "2026-05-18T16:00:00.000Z",
    image_url: null,
  },
  {
    id: id("post:ww2"),
    pool_id: POOL_WW,
    bagger_name: "Noah Kim",
    content: "Casey, your Baggers pick is not your pick here. We already used that golfer.",
    category: "banter",
    reactions: { "😂": 1 },
    created_at: "2026-05-19T12:10:00.000Z",
    image_url: null,
  },
];

const jordan = baggers.find(b => b.email === DEMO_ADMIN_EMAIL);
const rileyPark = weekendProfiles.find(b => b.email === DEMO_COMMISSIONER_EMAIL);
function inviteCode(seed) {
  return createHash("sha256").update(seed).digest("hex").slice(0, 16);
}
const pools = [
  {
    id: POOL_BAGGERS,
    name: "Baggers (sample)",
    slug: "baggers-sample",
    season: 2026,
    pool_type: "season",
    status: "active",
    owner_id: jordan.id,
    invite_code: inviteCode("baggers-sample"),
    invite_enabled: true,
    invite_expires_at: null,
    settings: {},
    created_at: "2026-01-05T15:00:00.000Z",
    archived_at: null,
  },
  {
    id: POOL_WW,
    name: "Weekend Warriors 2026",
    slug: "weekend-warriors",
    season: 2026,
    pool_type: "season",
    status: "active",
    owner_id: rileyPark.id,
    invite_code: inviteCode("weekend-warriors"),
    invite_enabled: true,
    invite_expires_at: null,
    settings: {},
    created_at: "2026-02-01T15:00:00.000Z",
    archived_at: null,
  },
];

const poolMemberships = [
  ...baggers.map(person => ({
    pool_id: POOL_BAGGERS,
    profile_id: person.id,
    role: person.is_platform_admin ? "commissioner" : "member",
    status: person.is_active === false ? "inactive" : "active",
    invited_by: null,
    joined_at: "2026-01-05T15:00:00.000Z",
    created_at: "2026-01-05T15:00:00.000Z",
  })),
  ...weekendProfiles.map(person => ({
    pool_id: POOL_WW,
    profile_id: person.id,
    role: person.email === DEMO_COMMISSIONER_EMAIL ? "commissioner" : "member",
    status: "active",
    invited_by: rileyPark.id,
    joined_at: "2026-02-01T15:00:00.000Z",
    created_at: "2026-02-01T15:00:00.000Z",
  })),
  {
    pool_id: POOL_WW,
    profile_id: caseyProfile.id,
    role: "member",
    status: "active",
    invited_by: rileyPark.id,
    joined_at: "2026-02-02T15:00:00.000Z",
    created_at: "2026-02-02T15:00:00.000Z",
  },
];

const poolTournaments = [];
for (const poolId of [POOL_BAGGERS, POOL_WW]) {
  for (const tournament of tournaments) {
    poolTournaments.push({
      pool_id: poolId,
      tournament_id: tournament.id,
      counts: tournament.is_pool_event !== false,
      picks_locked: false,
      pick_deadline: null,
      note: null,
    });
  }
}

const casey = baggers.find(b => b.email === DEMO_MEMBER_EMAIL);
const meta = {
  demoNow: DEMO_NOW,
  openWeekNumber: DEMO_OPEN_WEEK,
  openTournamentName: openTournament.name,
  memberEmail: DEMO_MEMBER_EMAIL,
  adminEmail: DEMO_ADMIN_EMAIL,
  memberBaggerId: casey.id,
  pickLink: `/pick?bagger=${casey.id}&week=${DEMO_OPEN_WEEK}&pool=baggers-sample`,
  pools: [
    { name: "Baggers (sample)", slug: "baggers-sample" },
    { name: "Weekend Warriors 2026", slug: "weekend-warriors" },
  ],
  commissionerEmail: DEMO_COMMISSIONER_EMAIL,
  completedPoolWeeks: completed.map(t => t.week_number),
  exportedOn: "2026-12-08",
  golfSource: "Read-only export of tournaments, tournament_results, and weekly_field. People, picks, contest picks, and posts are synthetic.",
  fieldNote: "field.json is the real player list for the open pool week, taken from tournament_results, with live-scoring columns left empty. weekly_field.json is the raw table export and is a different event.",
};

fs.writeFileSync(path.join(dir, "profiles.json"), JSON.stringify(profiles));
fs.writeFileSync(path.join(dir, "pools.json"), JSON.stringify(pools));
fs.writeFileSync(path.join(dir, "pool_memberships.json"), JSON.stringify(poolMemberships));
fs.writeFileSync(path.join(dir, "pool_tournaments.json"), JSON.stringify(poolTournaments));
fs.rmSync(path.join(dir, "baggers.json"), { force: true });
fs.writeFileSync(path.join(dir, "contest_members.json"), JSON.stringify(contestMembers));
fs.writeFileSync(path.join(dir, "picks.json"), JSON.stringify(picks));
fs.writeFileSync(path.join(dir, "contest_picks.json"), JSON.stringify(contestPicks));
fs.writeFileSync(path.join(dir, "posts.json"), JSON.stringify(posts));
fs.writeFileSync(path.join(dir, "field.json"), JSON.stringify(openField));
fs.writeFileSync(path.join(dir, "meta.json"), JSON.stringify(meta, null, 2) + "\n");

console.log(JSON.stringify({
  profiles: profiles.length,
  contestMembers: contestMembers.length,
  picks: picks.length,
  contestPicks: contestPicks.length,
  field: openField.length,
  completedWeeks: meta.completedPoolWeeks,
  pickLink: meta.pickLink,
}, null, 2));
