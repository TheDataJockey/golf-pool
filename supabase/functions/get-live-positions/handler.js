// Live leaderboard writer. pg_cron calls this. Browsers re-read weekly_field
// and do not call it. A trusted service secret is required before any
// database or DataGolf work. A 3-minute claim stops a second caller from
// spending another burst of DataGolf requests.

import { isTrustedServiceCaller } from "../_shared/cronAuth.js";

export const LIVE_FRESH_SECONDS = 180;

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

export async function handleLivePositions(req, deps) {
  if (req.method !== "GET" && req.method !== "POST") return json({ error: "GET or POST only" }, 405);
  if (!isTrustedServiceCaller(req, deps.secrets)) return json({ error: "not authorized" }, 401);

  const supabase = deps.serviceClient();
  const tourney = await deps.findTournamentWindow(supabase, { liveOnly: true });
  if (!tourney) return json({ message: "No active tournament" });

  const claimed = await deps.claimJob(supabase, "live-positions", LIVE_FRESH_SECONDS);
  if (!claimed) return json({ skipped: true, reason: "fresh" });

  const eventId = tourney.datagolf_event_id;
  const year = new Date().getFullYear();
  const load = (path, params) => deps.datagolfGet(supabase, path, params, { eventId, year });

  const live = await load("/preds/live-tournament-stats", {
    tour: "pga", event_id: eventId, stat: "sg_total", round: "event_avg",
  });
  if (live.status === 429) return json({ skipped: true, reason: "rate_limited" }, 429);
  const inPlay = await load("/preds/in-play", { tour: "pga", dead_heat: "no", odds_format: "percent" });
  const rounds = [];
  for (const round of [1, 2, 3, 4]) {
    const result = await load("/preds/live-tournament-stats", {
      tour: "pga", event_id: eventId, stat: "sg_total", round,
    });
    if (result.status === 429) return json({ skipped: true, reason: "rate_limited" }, 429);
    rounds.push(result.body);
  }

  const liveData = live.body;
  const inPlayData = inPlay.body;
  if (!liveData?.live_stats) return json({ message: "No live stats available" });

  // make_cut is a probability until the cut is actually made (round >= 3).
  const currentRound = inPlayData?.info?.current_round ?? 0;
  const cutHasBeenMade = currentRound >= 3;
  const cutMap = {};
  for (const player of inPlayData?.data ?? []) {
    if (!player.player_name) continue;
    cutMap[player.player_name.toLowerCase()] = cutHasBeenMade ? player.make_cut === 1 : true;
  }

  const buildMap = (stats) => {
    const map = {};
    for (const player of stats ?? []) {
      if (player.player_name && player.round !== undefined) {
        map[String(player.player_name).toLowerCase()] = Number(player.round);
      }
    }
    return map;
  };
  const roundMaps = rounds.map(body => buildMap(body?.live_stats));
  const roundReady = roundMaps.map((map, index) => currentRound >= index + 1 && Object.keys(map).length >= 10);

  const positionMap = {};
  for (const player of liveData.live_stats) {
    if (!player.player_name) continue;
    const key = String(player.player_name).toLowerCase();
    const pos = player.position ? parseInt(String(player.position).replace(/\D/g, ""), 10) || 0 : 0;
    const madeCut = cutMap[key];
    positionMap[key] = {
      position: madeCut === false ? 80 : pos,
      made_cut: madeCut !== undefined ? madeCut : null,
      total: player.total !== undefined ? player.total : null,
      round: player.round !== undefined ? player.round : null,
      thru: player.thru !== undefined ? player.thru : null,
      r1: roundReady[0] && roundMaps[0][key] !== undefined ? roundMaps[0][key] : null,
      r2: roundReady[1] && roundMaps[1][key] !== undefined ? roundMaps[1][key] : null,
      r3: roundReady[2] && roundMaps[2][key] !== undefined ? roundMaps[2][key] : null,
      r4: roundReady[3] && roundMaps[3][key] !== undefined ? roundMaps[3][key] : null,
    };
  }

  const { data: fieldPlayers } = await supabase.from("weekly_field").select("id, datagolf_name, player_name");
  for (const player of fieldPlayers ?? []) {
    const key = player.datagolf_name?.toLowerCase() || player.player_name?.toLowerCase();
    const row = key ? positionMap[key] : null;
    if (!row) continue;
    await supabase.from("weekly_field").update({
      current_position: row.position,
      made_cut: row.made_cut,
      current_score: row.total?.toString(),
      total_to_par: row.total,
      current_round_score: row.round,
      thru: row.thru,
      r1: row.r1,
      r2: row.r2,
      r3: row.r3,
      r4: row.r4,
    }).eq("id", player.id);
  }

  const { data: picks } = await supabase.from("picks").select("id, datagolf_name, golfer_name").eq("tournament_id", tourney.id);
  for (const pick of picks ?? []) {
    const key = pick.datagolf_name?.toLowerCase() || pick.golfer_name?.toLowerCase();
    const row = key ? positionMap[key] : null;
    if (!row) continue;
    await supabase.from("picks").update({ finish_position: row.position }).eq("id", pick.id);
  }

  return json({
    success: true,
    tournament: tourney.name,
    players_updated: Object.keys(positionMap).length,
  });
}
