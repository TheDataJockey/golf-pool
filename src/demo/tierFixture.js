// Synthetic tier pool for the demo. People are the existing sample
// members (emoji avatars). Golfers are made up. The 2027 names are the
// public event list, with no personal photos.
import { assignTiers, defaultTierDeadline } from "../lib/tierPool.js";
import { MAJORS_2027, PLAYERS_2027, SIGNATURE_2027 } from "./signature2027.js";

export const TIER_POOL_ID = "c0ffee00-0000-4000-8000-0000000000a1";
export const PLAYERS_CATALOG_ID = 109;
const JORDAN = "1ea53b6c-69a2-4d23-95c7-2f2486fa32af";
const CASEY = "8540f520-354b-427f-a596-e6e57fc6e9c3";
const AVERY = "4c8d86b8-7d92-4402-bae3-515b8a784eb6";

const MADE_UP = [
  ["Ace Fairway", 0.22, 1],
  ["Blair Rough", 0.18, 8],
  ["Cam Bunker", 0.15, 2],
  ["Drew Divot", 0.12, 9],
  ["Eden Flag", 0.10, 3],
  ["Fran Green", 0.08, 10],
  ["Gray Hazard", 0.06, 4],
  ["Harper Lie", 0.05, 11],
  ["Indy Marker", 0.04, 5],
  ["Jules Putt", 0.03, 12],
  ["Kai Stymie", 0.02, null],
  ["Lane Wedge", 0.01, null],
];

export function tierDemoData() {
  const players = MADE_UP.map(([player_name, win_pct, finish], index) => ({
    player_name, win_pct, finish, dg_id: 91001 + index,
  }));
  const tiers = assignTiers(players, 6);
  const mastersId = 9101;
  const openId = 9102;
  const mastersDeadline = defaultTierDeadline("2026-04-09");
  const openDeadline = defaultTierDeadline("2026-06-18");

  const golf_events = [
    { id: mastersId, datagolf_event_id: null, name: "Sample Masters", season: 2026, calendar_year: 2026, course: "Sample National", winner_name: "Ace Fairway", start_date: "2026-04-09", end_date: "2026-04-12", is_major: true },
    { id: openId, datagolf_event_id: null, name: "Sample Open", season: 2026, calendar_year: 2026, course: "Sample Links", winner_name: null, start_date: "2026-06-18", end_date: "2026-06-21", is_major: true },
  ];

  const golf_predictions = [mastersId, openId].flatMap(event_id => players.map(player => ({
    event_id,
    dg_id: player.dg_id,
    player_name: player.player_name,
    model: "baseline_history_fit",
    win_pct: player.win_pct,
  })));

  const golf_event_results = players.map((player, index) => ({
    id: 9100 + index,
    event_id: mastersId,
    dg_id: player.dg_id,
    player_name: player.player_name,
    finish_position: player.finish,
    made_cut: player.finish != null,
  }));

  const tier_pool_events = [
    { id: 1, pool_id: TIER_POOL_ID, catalog_id: 1, golf_event_id: mastersId, datagolf_event_id: null, name: "Sample Masters", start_date: "2026-04-09", end_date: "2026-04-12", counts: true, picks_locked: true, pick_deadline: mastersDeadline, source: "catalog" },
    { id: 2, pool_id: TIER_POOL_ID, catalog_id: 2, golf_event_id: openId, datagolf_event_id: null, name: "Sample Open", start_date: "2026-06-18", end_date: "2026-06-21", counts: true, picks_locked: false, pick_deadline: openDeadline, source: "catalog" },
  ];

  const tier_field_tiers = [1, 2].flatMap(pool_event_id => tiers.map(row => ({
    pool_id: TIER_POOL_ID,
    pool_event_id,
    dg_id: row.dg_id,
    player_name: row.player_name,
    tier: row.tier,
    rank_in_field: row.rank_in_field,
    win_pct: row.win_pct,
    metric: "win_pct",
  })));

  const byTier = new Map();
  for (const row of tiers) {
    const list = byTier.get(row.tier) || [];
    list.push(row);
    byTier.set(row.tier, list.sort((a, b) => a.rank_in_field - b.rank_in_field));
  }
  const cards = [
    [CASEY, [0, 0, 0, 0, 0, 0]],
    [AVERY, [1, 1, 1, 1, 1, 1]],
    [JORDAN, [0, 0, 0, 1, 1, 1]],
  ];
  const tier_picks = [];
  for (const [profile_id, choices] of cards) {
    choices.forEach((which, index) => {
      const player = byTier.get(index + 1)[which];
      tier_picks.push({
        id: `tier-pick-${profile_id.slice(0, 8)}-${index + 1}`,
        pool_id: TIER_POOL_ID,
        profile_id,
        pool_event_id: 1,
        tier: index + 1,
        slot: 1,
        player_name: player.player_name,
        dg_id: player.dg_id,
      });
    });
  }

  const season_event_sets = [
    { id: 1, season: 2026, set_key: "majors", name: "Sample Masters", datagolf_event_id: null, start_date: "2026-04-09", end_date: "2026-04-12", sort_order: 1, included_by_default: true },
    { id: 2, season: 2026, set_key: "majors", name: "Sample Open", datagolf_event_id: null, start_date: "2026-06-18", end_date: "2026-06-21", sort_order: 2, included_by_default: true },
    ...SIGNATURE_2027.map((event, index) => ({
      id: 101 + index,
      season: 2027,
      set_key: "signature",
      included_by_default: true,
      sort_order: index + 1,
      ...event,
    })),
    { id: PLAYERS_CATALOG_ID, season: 2027, set_key: "signature", included_by_default: false, sort_order: 9, start_date: null, end_date: null, ...PLAYERS_2027 },
    ...MAJORS_2027.map((event, index) => ({
      id: 201 + index,
      season: 2027,
      set_key: "majors",
      included_by_default: true,
      sort_order: index + 1,
      start_date: null,
      end_date: null,
      ...event,
    })),
  ];

  return {
    pools: [{
      id: TIER_POOL_ID,
      name: "Sunday Majors",
      slug: "sunday-majors",
      season: 2026,
      pool_type: "tier",
      status: "active",
      owner_id: JORDAN,
      invite_code: "sundaymajorsdemo",
      invite_enabled: true,
      invite_expires_at: null,
      settings: { event_set: "majors", tier_count: 6, picks_per_tier: 1, scores_that_count: 4, tiebreaker: "next_best" },
      created_at: "2026-01-05T15:00:00.000Z",
      archived_at: null,
    }],
    pool_memberships: [
      { pool_id: TIER_POOL_ID, profile_id: JORDAN, role: "commissioner", status: "active", joined_at: "2026-01-05T15:00:00.000Z" },
      { pool_id: TIER_POOL_ID, profile_id: CASEY, role: "member", status: "active", joined_at: "2026-01-05T15:00:00.000Z" },
      { pool_id: TIER_POOL_ID, profile_id: AVERY, role: "member", status: "active", joined_at: "2026-01-05T15:00:00.000Z" },
    ],
    golf_events,
    golf_predictions,
    golf_event_results,
    season_event_sets,
    tier_pool_events,
    tier_field_tiers,
    tier_picks,
  };
}
