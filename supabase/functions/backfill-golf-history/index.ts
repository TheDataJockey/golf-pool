// Idempotent, resumable backfill. One invocation discovers the queue or
// finishes a few events, then returns. The script calls it until remaining is 0.
// Stays under the shared DataGolf budget. Does not call odds or DFS endpoints.
import { datagolfGet, json, serviceClient } from "../_shared/datagolf.ts";
import {
  SCHEDULE_SEASONS,
  estimateBackfillCalls,
  parseEventList,
  parseSchedule,
  parseSkills,
  selectBackfillScope,
} from "../../../src/lib/golfHistory.js";
import { saveLocation, saveSkills } from "../_shared/saveGolf.js";
import { archiveEventExtras } from "../_shared/weekly.js";

Deno.serve(async (req) => {
  const supabase = serviceClient();
  const body = req.method === "POST" ? await req.json().catch(() => ({})) : {};
  const limit = Math.min(Math.max(Number(body.limit) || 3, 1), 5);
  const started = Date.now();

  const { count } = await supabase
    .from("datagolf_backfill_event")
    .select("datagolf_event_id", { count: "exact", head: true });

  if (!count || body.discover === true) {
    const discovered = await discover(supabase);
    return json(discovered, discovered.rateLimited ? 429 : 200);
  }

  const { data: queue } = await supabase
    .from("datagolf_backfill_event")
    .select("*")
    .or("rounds_done.eq.false,predictions_done.eq.false,weather_done.eq.false")
    .order("calendar_year", { ascending: false })
    .limit(limit);

  const processed = [];
  for (const row of queue ?? []) {
    if (Date.now() - started > 45000) break;
    const { data: places } = await supabase
      .from("golf_course_locations")
      .select("latitude,longitude,start_date,end_date,course")
      .eq("tour", row.tour)
      .eq("datagolf_event_id", row.datagolf_event_id)
      .eq("calendar_year", row.calendar_year)
      .limit(1);
    const place = places?.[0];
    const extra = await archiveEventExtras(supabase, datagolfGet, {
      tour: row.tour,
      eventId: row.datagolf_event_id,
      calendarYear: row.calendar_year,
      season: row.season,
      name: row.event_name,
      course: place?.course,
      startDate: place?.start_date,
      endDate: place?.end_date,
      latitude: place?.latitude,
      longitude: place?.longitude,
      skipRounds: row.rounds_done,
      wantPredictions: row.want_predictions && !row.predictions_done,
      skipWeather: row.weather_done,
    });
    if (!extra.rateLimited) {
      await supabase.from("datagolf_backfill_event").update({
        rounds_done: extra.roundsSaved,
        results_done: extra.roundsSaved,
        predictions_done: extra.predictionsSaved || !row.want_predictions,
        weather_done: extra.weatherSaved || extra.weatherGiveUp,
        last_error: extra.notes?.join("; ") || null,
        updated_at: new Date().toISOString(),
      }).eq("tour", row.tour).eq("calendar_year", row.calendar_year).eq("datagolf_event_id", row.datagolf_event_id);
    }
    processed.push({ event: row.event_name, year: row.calendar_year, rateLimited: extra.rateLimited });
    if (extra.rateLimited) break;
  }

  const { count: remaining } = await supabase
    .from("datagolf_backfill_event")
    .select("datagolf_event_id", { count: "exact", head: true })
    .or("rounds_done.eq.false,predictions_done.eq.false,weather_done.eq.false");

  return json({
    processed,
    remaining: remaining ?? 0,
    rateLimited: processed.some(row => row.rateLimited),
  }, processed.some(row => row.rateLimited) ? 429 : 200);
});

async function discover(supabase: ReturnType<typeof serviceClient>) {
  const rawList = await datagolfGet(supabase, "/historical-raw-data/event-list", { tour: "pga" });
  if (rawList.status === 429) return { rateLimited: true, discovered: 0 };
  const earningsList = await datagolfGet(supabase, "/historical-event-data/event-list", { tour: "pga" });
  if (earningsList.status === 429) return { rateLimited: true, discovered: 0 };
  if (!rawList.ok) return { error: "event list unavailable", status: rawList.status, discovered: 0 };

  const scope = selectBackfillScope(parseEventList(rawList.body), parseEventList(earningsList.body));
  if (scope.length) {
    const { error } = await supabase.from("datagolf_backfill_event").upsert(scope.map(event => ({
      tour: event.tour,
      calendar_year: event.calendarYear,
      season: event.season,
      datagolf_event_id: event.eventId,
      event_name: event.name,
      want_earnings: event.wantEarnings,
      want_predictions: event.wantPredictions,
      updated_at: new Date().toISOString(),
    })), { onConflict: "tour,calendar_year,datagolf_event_id" });
    if (error) return { error: error.message, discovered: 0 };
  }

  for (const season of SCHEDULE_SEASONS) {
    const schedule = await datagolfGet(supabase, "/get-schedule", { tour: "pga", season, upcoming_only: "no" }, { year: season });
    if (schedule.status === 429) return { rateLimited: true, discovered: scope.length, estimate: estimateBackfillCalls(scope) };
    if (!schedule.ok) continue;
    for (const event of parseSchedule(schedule.body)) {
      if (event.latitude == null || event.calendarYear == null) continue;
      await saveLocation(supabase, { ...event, tour: "pga", calendarYear: event.calendarYear || season, season });
    }
  }

  const skills = await datagolfGet(supabase, "/preds/player-decompositions", { tour: "pga" });
  if (skills.ok) await saveSkills(supabase, parseSkills(skills.body));

  const estimate = estimateBackfillCalls(scope);
  return { discovered: scope.length, remaining: scope.length, estimate, rateLimited: false };
}
