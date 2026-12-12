import { MAJOR_EVENT_IDS, dedupeByConflict, displayName } from "../../../src/lib/golfHistory.js";

function compact(row) {
  return Object.fromEntries(Object.entries(row).filter(([, value]) => value != null));
}

async function upsertChunks(supabase, table, rows, onConflict) {
  const unique = dedupeByConflict(rows, onConflict);
  for (let i = 0; i < unique.length; i += 400) {
    const chunk = unique.slice(i, i + 400).map(compact);
    if (!chunk.length) continue;
    const { error } = await supabase.from(table).upsert(chunk, { onConflict });
    if (error) throw new Error(error.message);
  }
}

export async function upsertGolfEvent(supabase, event) {
  const row = compact({
    tour: event.tour || "pga",
    calendar_year: event.calendarYear,
    season: event.season ?? event.calendarYear,
    datagolf_event_id: event.eventId,
    name: event.name,
    course: event.course,
    start_date: event.startDate,
    end_date: event.endDate,
    latitude: event.latitude,
    longitude: event.longitude,
    is_major: MAJOR_EVENT_IDS.includes(Number(event.eventId)),
    winner_name: event.winnerName,
    winner_dg_id: event.winnerDgId,
    updated_at: new Date().toISOString(),
  });
  const { data, error } = await supabase
    .from("golf_events")
    .upsert(row, { onConflict: "tour,calendar_year,datagolf_event_id" })
    .select("id")
    .single();
  if (error) throw new Error(error.message);
  return data.id;
}

export async function saveResults(supabase, eventId, players) {
  const rows = players.map(player => ({
    event_id: eventId,
    dg_id: player.dgId,
    player_name: player.playerName,
    display_name: player.displayName || displayName(player.playerName),
    fin_text: player.finText,
    finish_position: player.finishPosition,
    earnings: player.earnings,
    fedex_points: player.fedexPoints,
    made_cut: player.madeCut,
    total_strokes: player.totalStrokes,
  }));
  await upsertChunks(supabase, "golf_event_results", rows, "event_id,player_name");
}

export async function saveRounds(supabase, eventId, rounds) {
  const rows = rounds.map(round => ({
    event_id: eventId,
    dg_id: round.dgId,
    player_name: round.playerName,
    round_num: round.roundNum,
    course: round.course,
    score: round.score,
    score_to_par: round.scoreToPar,
    sg_ott: round.sgOtt,
    sg_app: round.sgApp,
    sg_arg: round.sgArg,
    sg_putt: round.sgPutt,
    sg_t2g: round.sgT2g,
    sg_total: round.sgTotal,
    driving_dist: round.drivingDist,
    driving_acc: round.drivingAcc,
  }));
  await upsertChunks(supabase, "golf_round_scores", rows, "event_id,player_name,round_num");
}

export async function savePredictions(supabase, eventId, parsed) {
  const rows = (parsed.players || []).filter(player => player.playerName).map(player => ({
    event_id: eventId,
    dg_id: player.dgId,
    player_name: player.playerName,
    model: parsed.model,
    win_pct: player.winPct,
    top5_pct: player.top5Pct,
    top10_pct: player.top10Pct,
    top20_pct: player.top20Pct,
    make_cut_pct: player.makeCutPct,
    course_fit: player.courseFit,
    course_history: player.courseHistory,
    captured_at: new Date().toISOString(),
  }));
  await upsertChunks(supabase, "golf_predictions", rows, "event_id,player_name");
}

export async function saveSkills(supabase, players) {
  const rows = players.filter(player => player.dgId != null).map(player => ({
    dg_id: player.dgId,
    player_name: player.playerName || `Player ${player.dgId}`,
    sg_total: player.sgTotal,
    sg_ott: player.sgOtt,
    sg_app: player.sgApp,
    sg_arg: player.sgArg,
    sg_putt: player.sgPutt,
    driving_dist: player.drivingDist,
    driving_acc: player.drivingAcc,
    course_fit: player.courseFit,
    course_history: player.courseHistory,
    updated_at: new Date().toISOString(),
  }));
  await upsertChunks(supabase, "player_skill_ratings", rows, "dg_id");
}

export async function saveWeather(supabase, eventId, waves) {
  const rows = waves.map(wave => ({ ...wave, event_id: eventId }));
  await upsertChunks(supabase, "golf_round_weather", rows, "event_id,round_num,wave");
}

export async function recordCourseMiss(supabase, miss) {
  const { error } = await supabase.from("golf_course_match_misses").upsert({
    tour: miss.tour || "pga",
    datagolf_event_id: miss.eventId,
    calendar_year: miss.calendarYear,
    course: miss.course || null,
    reason: miss.reason,
    candidates: miss.candidates || null,
    last_seen_at: new Date().toISOString(),
  }, { onConflict: "tour,datagolf_event_id,calendar_year" });
  if (error) throw new Error(error.message);
}

export async function clearCourseMiss(supabase, miss) {
  const { error } = await supabase.from("golf_course_match_misses")
    .delete()
    .eq("tour", miss.tour || "pga")
    .eq("datagolf_event_id", miss.eventId)
    .eq("calendar_year", miss.calendarYear);
  if (error) throw new Error(error.message);
}

export async function saveLocation(supabase, row) {
  const { error } = await supabase.from("golf_course_locations").upsert(compact({
    tour: row.tour || "pga",
    datagolf_event_id: row.eventId,
    calendar_year: row.calendarYear,
    course: row.course,
    latitude: row.latitude,
    longitude: row.longitude,
    start_date: row.startDate,
    end_date: row.endDate,
    updated_at: new Date().toISOString(),
  }), { onConflict: "tour,datagolf_event_id,calendar_year" });
  if (error) throw new Error(error.message);
}
