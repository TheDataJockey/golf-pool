// Production source of sync-earnings. It writes picks with the service
// role, which the Phase 0 pick trigger allows through. The call to
// send-admin-notification at the end matches production; that function
// is still deployed and is disabled only in this repo.

import { datagolfGet, findTournamentWindow, json, serviceClient } from "../_shared/datagolf.ts";
import { parseEventResults } from "../../../src/lib/golfHistory.js";
import { archiveEventExtras } from "../_shared/weekly.js";

const anonKey = Deno.env.get("SUPABASE_ANON_KEY");

Deno.serve(async (_req) => {
  console.log("sync-earnings started at:", new Date().toISOString());

  const supabase = serviceClient();
  const recent = await findTournamentWindow(supabase, { recentDays: 14 });
  if (!recent) return json({ skipped: true, reason: "offseason" });

  const now   = new Date().toISOString();
  const today = now.split("T")[0];
  const since = new Date(Date.now() - 14 * 86400000).toISOString();

  // ── STEP 1: Find ALL completed pool tournaments ───────────────────────
  //
  // We fetch all tournaments that have ended (end_datetime < now) and
  // are pool events. We'll then check each one for unsettled picks.
  const { data: completedTourneys } = await supabase
    .from("tournaments")
    .select("*")
    .lte("start_date", today)
    .lt("end_datetime", now)
    .gte("end_datetime", since)
    .eq("is_pool_event", true)
    .order("end_datetime", { ascending: false });

  if (!completedTourneys || completedTourneys.length === 0) {
    console.log("No completed tournaments found");
    return new Response(JSON.stringify({ error: "No completed tournaments found" }), {
      headers: { "Content-Type": "application/json" },
    });
  }

  console.log(`Found ${completedTourneys.length} completed tournaments to check`);

  // ── STEP 2: Find which tournaments need syncing ────────────────────────
  //
  // A tournament needs syncing if EITHER:
  //   1. It has picks with earnings = 0 (earnings not yet settled), OR
  //   2. It has no rows in tournament_results yet (historical data missing)
  //
  // This ensures ALL completed weeks get their full results written to
  // tournament_results, not just recent ones with unsettled picks.
  // Weeks 1-12 with correct earnings will still get backfilled into
  // tournament_results if that table is empty for those weeks.
  const tourneysToSync = [];
  for (const tourney of completedTourneys) {
    if (!tourney.datagolf_event_id) continue;

    // Check for unsettled picks (earnings = 0)
    const { data: unsettledPicks } = await supabase
      .from("picks")
      .select("id")
      .eq("tournament_id", tourney.id)
      .eq("earnings", 0)
      .limit(1);

    // Check if tournament_results is missing data for this tournament
    const { count: resultsCount } = await supabase
      .from("tournament_results")
      .select("id", { count: "exact", head: true })
      .eq("tournament_id", tourney.id);

    const hasUnsettledPicks  = unsettledPicks && unsettledPicks.length > 0;
    const missingResultsData = resultsCount === 0;

    if (hasUnsettledPicks || missingResultsData) {
      tourneysToSync.push(tourney);
      console.log(`Will sync: ${tourney.name} (week ${tourney.week_number}) — unsettled picks: ${hasUnsettledPicks}, missing results: ${missingResultsData}`);
    } else {
      console.log(`Skipping: ${tourney.name} (week ${tourney.week_number}) — earnings settled and results complete`);
    }
  }

  if (tourneysToSync.length === 0) {
    console.log("All tournaments are already settled");
    return new Response(JSON.stringify({
      success:  true,
      message:  "All tournaments already settled — nothing to sync",
      checked:  completedTourneys.length,
    }), {
      headers: { "Content-Type": "application/json" },
    });
  }

  // ── STEP 3: Sync each tournament that needs it ────────────────────────
  const allResults = [];

  for (const tourney of tourneysToSync) {
    console.log(`\nSyncing: ${tourney.name} (event_id: ${tourney.datagolf_event_id})`);

    const year = new Date(tourney.end_date).getFullYear();

    const fetched = await datagolfGet(
      supabase,
      "/historical-event-data/events",
      { tour: "pga", event_id: tourney.datagolf_event_id, year },
      { eventId: tourney.datagolf_event_id, year },
    );
    if (fetched.status === 429) {
      return json({ skipped: true, reason: "rate_limited", results: allResults }, 429);
    }
    const dgData = fetched.ok ? fetched.body : null;

    if (!fetched.ok) {
      console.log(`${tourney.name}: results not ready (${fetched.status})`);
      await supabase.from("earnings_sync_log").insert({
        tournament_id:  tourney.id,
        synced_at:      now,
        picks_updated:  0,
        total_earnings: 0,
        notes:          `DataGolf status ${fetched.status}`,
      });
      allResults.push({ tournament: tourney.name, week: tourney.week_number, status: "not_ready" });
      continue;
    }

    if (!dgData?.event_stats) {
      console.log(`${tourney.name}: no event_stats in response`);
      await supabase.from("earnings_sync_log").insert({
        tournament_id:  tourney.id,
        synced_at:      now,
        picks_updated:  0,
        total_earnings: 0,
        notes:          `No event_stats. Keys: ${Object.keys(dgData || {}).join(", ")}`,
      });
      allResults.push({ tournament: tourney.name, week: tourney.week_number, status: "no_data" });
      continue;
    }

    // ── STEP 4: Build earnings map from Datagolf results ─────────────────
    //
    // fin_text values: "1", "T2", "CUT", "MDF", "WD", "DQ"
    // Missed cut / WD / DQ → position = 80 (sentinel for missed cut scoring)
    const earningsMap: Record<string, {
      earnings:   number;
      position:   number;
      fin_text:   string;
      isCut:      boolean;
      r1:         number | null;
      r2:         number | null;
      r3:         number | null;
      r4:         number | null;
      total:      number | null;
    }> = {};

    dgData.event_stats.forEach((player: any) => {
      if (player.player_name) {
        const isCut    = ["CUT", "MDF", "WD", "DQ"].includes(player.fin_text);
        const position = isCut
          ? 80
          : player.fin_text
            ? parseInt(player.fin_text.replace(/\D/g, "")) || 0
            : 0;

        earningsMap[player.player_name.toLowerCase()] = {
          earnings: player.earnings || 0,
          position,
          fin_text: player.fin_text,
          isCut,
          r1:    player.r1_strokes   ?? null,
          r2:    player.r2_strokes   ?? null,
          r3:    player.r3_strokes   ?? null,
          r4:    player.r4_strokes   ?? null,
          total: player.total_strokes ?? null,
        };
      }
    });

    console.log(`${tourney.name}: ${Object.keys(earningsMap).length} players with data`);

    // ── STEP 5: Populate tournament_results table ─────────────────────────
    //
    // Upsert the full field results so we have a permanent historical record.
    // Uses UNIQUE constraint on (tournament_id, datagolf_name) to avoid duplicates.
    const resultRows = dgData.event_stats.map((player: any) => {
      const key    = player.player_name?.toLowerCase();
      const data   = key ? earningsMap[key] : null;
      const isCut  = data?.isCut ?? false;

      // Convert "Last, First" → "First Last" for display_name
      const parts       = (player.player_name || "").split(", ");
      const displayName = parts.length === 2 ? `${parts[1]} ${parts[0]}` : player.player_name;

      return {
        tournament_id:     tourney.id,
        datagolf_event_id: tourney.datagolf_event_id,
        player_name:       displayName,
        datagolf_name:     player.player_name,
        dg_id:             player.dg_id || null,
        fin_text:          player.fin_text || null,
        finish_position:   data?.position ?? 0,
        earnings:          player.earnings || 0,
        r1:                player.r1_strokes   ?? null,
        r2:                player.r2_strokes   ?? null,
        r3:                player.r3_strokes   ?? null,
        r4:                player.r4_strokes   ?? null,
        total_to_par:      player.total_strokes ?? null,
        made_cut:          !isCut,
        synced_at:         now,
      };
    });

    if (resultRows.length > 0) {
      const { error: upsertError } = await supabase
        .from("tournament_results")
        .upsert(resultRows, { onConflict: "tournament_id,datagolf_name" });

      if (upsertError) {
        console.error(`tournament_results upsert error for ${tourney.name}:`, upsertError.message);
      } else {
        console.log(`${tourney.name}: ${resultRows.length} rows written to tournament_results`);
      }
    }

    const { data: location } = await supabase
      .from("golf_course_locations")
      .select("latitude,longitude,start_date,end_date,course")
      .eq("tour", "pga")
      .eq("datagolf_event_id", tourney.datagolf_event_id)
      .eq("calendar_year", year)
      .limit(1);
    const place = location?.[0];
    const extra = await archiveEventExtras(supabase, datagolfGet, {
      tour: "pga",
      eventId: tourney.datagolf_event_id,
      calendarYear: year,
      season: year,
      name: tourney.name,
      course: place?.course || tourney.course,
      startDate: place?.start_date || tourney.start_date,
      endDate: place?.end_date || tourney.end_date,
      latitude: place?.latitude,
      longitude: place?.longitude,
      results: parseEventResults(dgData),
      wantPredictions: true,
    });
    if (extra.rateLimited) {
      return json({ skipped: true, reason: "rate_limited", results: allResults }, 429);
    }

    // ── STEP 6: Update picks with earnings + finish position ──────────────
    const { data: picks } = await supabase
      .from("picks")
      .select("id, golfer_name, datagolf_name")
      .eq("tournament_id", tourney.id);

    if (!picks || picks.length === 0) {
      console.log(`${tourney.name}: no picks found`);
      allResults.push({ tournament: tourney.name, week: tourney.week_number, status: "no_picks" });
      continue;
    }

    const updates = await Promise.all(
      picks.map(async (pick) => {
        const dgName     = pick.datagolf_name?.toLowerCase();
        const playerData = dgName ? earningsMap[dgName] : null;
        if (playerData) {
          await supabase.from("picks").update({
            earnings:        playerData.earnings,
            finish_position: playerData.position,
          }).eq("id", pick.id);
          return { golfer: pick.golfer_name, earnings: playerData.earnings, position: playerData.position, status: "updated" };
        }
        return { golfer: pick.golfer_name, datagolf_name: dgName || "missing", status: "not found" };
      })
    );

    const picksUpdated  = updates.filter(u => u.status === "updated").length;
    const totalEarnings = updates
      .filter(u => u.status === "updated")
      .reduce((sum, u) => sum + (u as any).earnings, 0);

    // ── STEP 7: Check if this is the first time we found earnings ─────────
    const { data: priorLogs } = await supabase
      .from("earnings_sync_log")
      .select("id, first_found_at")
      .eq("tournament_id", tourney.id)
      .not("first_found_at", "is", null)
      .limit(1);

    const alreadyFoundBefore = priorLogs && priorLogs.length > 0;
    const firstFoundAt       = alreadyFoundBefore ? priorLogs![0].first_found_at : null;
    const isFirstFind        = !alreadyFoundBefore && picksUpdated > 0;

    // ── STEP 8: Write to earnings_sync_log ────────────────────────────────
    await supabase.from("earnings_sync_log").insert({
      tournament_id:   tourney.id,
      synced_at:       now,
      picks_updated:   picksUpdated,
      total_earnings:  totalEarnings,
      first_found_at:  isFirstFind ? now : firstFoundAt,
      notes: [
        `${picksUpdated}/${picks.length} picks updated.`,
        isFirstFind ? "← FIRST TIME EARNINGS FOUND" : "",
        updates.filter(u => u.status === "not found").length > 0
          ? `Not found: ${updates.filter(u => u.status === "not found").map(u => u.golfer).join(", ")}`
          : "All picks matched.",
      ].filter(Boolean).join(" "),
    });

    console.log(`${tourney.name}: ${picksUpdated} picks updated, $${totalEarnings.toLocaleString()} total`);

    allResults.push({
      tournament:     tourney.name,
      week:           tourney.week_number,
      status:         "synced",
      picks_updated:  picksUpdated,
      total_earnings: totalEarnings,
      first_find:     isFirstFind,
      not_found:      updates.filter(u => u.status === "not found").map(u => u.golfer),
    });
  }

  // ── STEP 9: Send admin notification ──────────────────────────────────
  const synced    = allResults.filter(r => r.status === "synced");
  const notReady  = allResults.filter(r => r.status === "not_ready" || r.status === "no_data");

  try {
    await fetch("https://iijfldracspwgezcwhtg.supabase.co/functions/v1/send-admin-notification", {
      method: "POST",
      headers: { "Authorization": `Bearer ${anonKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        job_name: "sync-earnings",
        status:   synced.length > 0 ? "success" : "pending",
        details: {
          synced_tournaments:  synced.map(r => r.tournament),
          pending_tournaments: notReady.map(r => r.tournament),
          results:             allResults,
        },
      }),
    });
  } catch (e) {
    console.error("Admin notification error:", e);
  }

  // ── STEP 10: Return summary ───────────────────────────────────────────
  return new Response(JSON.stringify({
    success:             true,
    tournaments_checked: completedTourneys.length,
    tournaments_synced:  synced.length,
    tournaments_pending: notReady.length,
    results:             allResults,
  }), {
    headers: { "Content-Type": "application/json" },
  });
});
