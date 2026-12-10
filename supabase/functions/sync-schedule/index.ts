import { datagolfGet, findTournamentWindow, json, serviceClient } from "../_shared/datagolf.ts";
import { serveEdge } from "../_shared/cors.js";

serveEdge(async () => {
  const supabase = serviceClient();
  const recent = await findTournamentWindow(supabase, { recentDays: 14 });
  if (!recent) return json({ skipped: true, reason: "offseason" });

  // Find most recently completed tournament
  const today = new Date().toISOString().split("T")[0];
  const { data: tourney } = await supabase
    .from("tournaments")
    .select("*")
    .lte("end_date", today)
    .order("end_date", { ascending: false })
    .limit(1)
    .single();

  if (!tourney) {
    return new Response(JSON.stringify({ error: "No tournament found" }), {
      headers: { "Content-Type": "application/json" },
    });
  }

  if (!tourney.datagolf_event_id) {
    return new Response(JSON.stringify({
      error: "Tournament has no datagolf_event_id",
      tournament: tourney.name,
    }), {
      headers: { "Content-Type": "application/json" },
    });
  }

  const year = new Date(tourney.end_date).getFullYear();
  const fetched = await datagolfGet(
    supabase,
    "/historical-event-data/events",
    { tour: "pga", event_id: tourney.datagolf_event_id, year },
    { eventId: tourney.datagolf_event_id, year },
  );
  if (fetched.status === 429) return json({ skipped: true, reason: "rate_limited" }, 429);
  const dgData = fetched.body;

  if (!dgData || !dgData.results) {
    return new Response(JSON.stringify({
      error: "No results from Datagolf",
      tournament: tourney.name,
      raw_keys: Object.keys(dgData || {}),
    }), {
      headers: { "Content-Type": "application/json" },
    });
  }

  // Build earnings lookup by datagolf name
  const earningsMap: Record<string, { earnings: number, position: number }> = {};
  dgData.results.forEach((player: any) => {
    if (player.player_name) {
      earningsMap[player.player_name.toLowerCase()] = {
        earnings: player.earnings || 0,
        position: player.fin_text ? parseInt(player.fin_text.replace(/\D/g, '')) || 0 : 0,
      };
    }
  });

  // Get picks for this tournament
  const { data: picks } = await supabase
    .from("picks")
    .select("id, golfer_name, datagolf_name")
    .eq("tournament_id", tourney.id);

  if (!picks || picks.length === 0) {
    return new Response(JSON.stringify({
      error: "No picks found",
      tournament: tourney.name,
    }), {
      headers: { "Content-Type": "application/json" },
    });
  }

  // Update each pick
  const updates = await Promise.all(
    picks.map(async (pick) => {
      const dgName = pick.datagolf_name?.toLowerCase();
      const playerData = dgName ? earningsMap[dgName] : null;

      if (playerData) {
        await supabase
          .from("picks")
          .update({
            earnings: playerData.earnings,
            finish_position: playerData.position,
          })
          .eq("id", pick.id);
        return {
          golfer: pick.golfer_name,
          earnings: playerData.earnings,
          position: playerData.position,
          status: "updated",
        };
      }
      return {
        golfer: pick.golfer_name,
        datagolf_name: dgName || "missing",
        status: "not found",
      };
    })
  );

  return new Response(JSON.stringify({
    success: true,
    tournament: tourney.name,
    week_number: tourney.week_number,
    total_picks: picks.length,
    updated: updates.filter(u => u.status === "updated").length,
    not_found: updates.filter(u => u.status === "not found"),
    updates,
  }), {
    headers: { "Content-Type": "application/json" },
  });
});
