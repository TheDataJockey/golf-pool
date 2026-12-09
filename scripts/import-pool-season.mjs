// Loads a season spreadsheet into pool_seasons. Needs the service role.
//   SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... node scripts/import-pool-season.mjs scripts/pool-season-example.csv
// The key is read from the environment and never printed.
import { readFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
import { buildSeasonImport, parseCsv } from "../src/lib/poolSeasonCsv.js";

const file = process.argv[2];
const url = process.env.SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!file || !url || !key) {
  console.error("Usage: SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... node scripts/import-pool-season.mjs <file.csv>");
  process.exit(1);
}

const seasons = buildSeasonImport(parseCsv(readFileSync(file, "utf8")));
const supabase = createClient(url, key, { auth: { persistSession: false } });

for (const season of seasons) {
  const { data: pools, error: poolError } = await supabase.from("pools").select("id").eq("slug", season.poolSlug).limit(1);
  if (poolError) throw new Error(poolError.message);
  const pool = pools?.[0];
  if (!pool) throw new Error(`No pool with slug ${season.poolSlug}`);

  const { data: saved, error: seasonError } = await supabase.from("pool_seasons").upsert({
    pool_id: pool.id,
    season_year: season.seasonYear,
    label: season.label,
    source: "csv",
    winner_name: season.standings.find(row => row.place === 1)?.displayName || null,
    finalized_at: new Date().toISOString(),
  }, { onConflict: "pool_id,season_year" }).select("id").single();
  if (seasonError) throw new Error(seasonError.message);

  await supabase.from("pool_season_standings").delete().eq("pool_season_id", saved.id);
  await supabase.from("pool_season_picks").delete().eq("pool_season_id", saved.id);

  if (season.standings.length) {
    const { error } = await supabase.from("pool_season_standings").insert(season.standings.map(row => ({
      pool_season_id: saved.id,
      display_name: row.displayName,
      place: row.place,
      total_earnings: row.totalEarnings,
      events_picked: row.eventsPicked,
    })));
    if (error) throw new Error(error.message);
  }
  if (season.picks.length) {
    const { error } = await supabase.from("pool_season_picks").insert(season.picks.map(row => ({
      pool_season_id: saved.id,
      display_name: row.displayName,
      week_number: row.weekNumber,
      tournament_name: row.tournamentName,
      golfer_name: row.golferName,
      finish_position: row.finishPosition,
      earnings: row.earnings,
    })));
    if (error) throw new Error(error.message);
  }
  console.log(`Imported ${season.seasonYear} ${season.poolSlug}: ${season.standings.length} members, ${season.picks.length} picks`);
}
