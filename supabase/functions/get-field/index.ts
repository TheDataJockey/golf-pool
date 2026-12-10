// Field, world rankings, this week's pre-tournament odds, and skill ratings.
// Returns before calling DataGolf when nothing is live or starting within 4 days.
import { datagolfGet, findTournamentWindow, json, serviceClient } from "../_shared/datagolf.ts";
import { dedupeByConflict, parsePredictions, parseSkills } from "../../../src/lib/golfHistory.js";
import { savePredictions, saveSkills, upsertGolfEvent } from "../_shared/saveGolf.js";
import { serveEdge } from "../_shared/cors.js";

serveEdge(async () => {
  const supabase = serviceClient();
  const upcoming = await findTournamentWindow(supabase, { upcomingDays: 4 });
  if (!upcoming) return json({ skipped: true, reason: "offseason" });

  const year = upcoming.start_date ? Number(String(upcoming.start_date).slice(0, 4)) : new Date().getFullYear();
  const eventId = upcoming.datagolf_event_id ?? null;

  const field = await datagolfGet(supabase, "/field-updates", { tour: "pga" }, { eventId, year });
  if (field.status === 429) return json({ skipped: true, reason: "rate_limited" }, 429);
  const rankings = await datagolfGet(supabase, "/preds/get-dg-rankings", {}, { eventId, year });
  if (rankings.status === 429) return json({ skipped: true, reason: "rate_limited" }, 429);
  if (!field.ok) return json({ error: "field unavailable", status: field.status }, 502);

  const rankByName: Record<string, number> = {};
  for (const player of rankings.body?.rankings ?? []) {
    rankByName[player.player_name] = player.owgr_rank;
  }

  const players = (field.body?.field ?? []).map((player: Record<string, unknown>) => ({
    name: player.player_name,
    dg_id: player.dg_id,
    owgr_rank: rankByName[String(player.player_name)] || null,
    amateur: player.am || false,
    datagolf_name: player.player_name,
  }));
  players.sort((a: { owgr_rank: number | null }, b: { owgr_rank: number | null }) => {
    if (!a.owgr_rank) return 1;
    if (!b.owgr_rank) return -1;
    return a.owgr_rank - b.owgr_rank;
  });

  const fieldRows = dedupeByConflict(
    players.map((player: { name: string; dg_id: number; owgr_rank: number | null; amateur: boolean; datagolf_name: string }) => ({
      player_name: player.name,
      dg_id: player.dg_id,
      owgr_rank: player.owgr_rank,
      amateur: player.amateur,
      datagolf_name: player.datagolf_name,
      event_name: field.body?.event_name || upcoming.name,
      event_id: String(field.body?.event_id || eventId || ""),
      updated_at: new Date().toISOString(),
    })),
    "dg_id",
  );
  if (fieldRows.length) {
    const { error } = await supabase.from("weekly_field").upsert(fieldRows, { onConflict: "dg_id" });
    if (error) return json({ error: error.message }, 500);
  }

  const dgEventId = Number(field.body?.event_id || eventId);
  if (dgEventId) {
    const golfEventId = await upsertGolfEvent(supabase, {
      eventId: dgEventId,
      calendarYear: year,
      season: year,
      name: field.body?.event_name || upcoming.name,
      course: field.body?.course_name || field.body?.course || upcoming.course,
    });
    const preds = await datagolfGet(
      supabase,
      "/preds/pre-tournament",
      { tour: "pga", odds_format: "percent" },
      { eventId: dgEventId, year },
    );
    if (preds.ok) await savePredictions(supabase, golfEventId, parsePredictions(preds.body));
    const skills = await datagolfGet(supabase, "/preds/player-decompositions", { tour: "pga" }, { eventId: dgEventId, year });
    if (skills.ok) await saveSkills(supabase, parseSkills(skills.body));
  }

  return json({ success: true, players: fieldRows.length });
});
