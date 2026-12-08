// ============================================================
// export-demo-golf.mjs
// ------------------------------------------------------------
// READ-ONLY refresh of the golf fixtures from Supabase.
//
//   SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... node scripts/export-demo-golf.mjs
//
// Then rebuild the synthetic people:
//
//   node scripts/build-demo-fixtures.mjs
//
// This script selects three tables and an explicit column list.
// It never reads baggers, picks, contest members, posts, or auth,
// and it never inserts, updates, or deletes. The key is read from
// the environment and is not printed.
//
// A service-role key is required only because some golf tables are
// not readable with the anon key. Do not commit the key. Do not
// point this at anything except a SELECT.
// ============================================================

import { createClient } from "@supabase/supabase-js";
import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const url = process.env.SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) {
  console.error("Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY. This script only reads golf tables.");
  process.exit(1);
}

const supabase = createClient(url, key, {
  auth: { persistSession: false, autoRefreshToken: false },
});

const TABLES = {
  tournaments: "id, week_number, name, course, purse, start_date, end_date, is_locked, picks_locked, pick_deadline, datagolf_event_id, pool_week, logo_url, is_pool_event, end_datetime, contest_scoring_method",
  tournament_results: "id, tournament_id, datagolf_event_id, player_name, datagolf_name, dg_id, fin_text, finish_position, earnings, r1, r2, r3, r4, total_to_par, made_cut",
  weekly_field: "id, player_name, dg_id, owgr_rank, amateur, updated_at, event_name, event_id, display_name, datagolf_name, current_position, current_score, score_r1, score_r2, score_r3, score_r4, total_score, score_to_par, total_to_par, current_round_score, thru, r1, r2, r3, r4, made_cut",
};

async function fetchAll(table, columns) {
  const pageSize = 1000;
  const rows = [];
  for (let from = 0; ; from += pageSize) {
    const { data, error } = await supabase
      .from(table)
      .select(columns)
      .range(from, from + pageSize - 1);
    if (error) throw new Error(`${table}: ${error.message}`);
    rows.push(...(data || []));
    if (!data || data.length < pageSize) break;
  }
  return rows;
}

const dir = join(dirname(fileURLToPath(import.meta.url)), "../src/demo/fixtures");

for (const [table, columns] of Object.entries(TABLES)) {
  const rows = await fetchAll(table, columns);
  const blob = JSON.stringify(rows);
  if (blob.includes("@")) {
    throw new Error(`${table} export contained an @ sign. Refusing to write, in case member data slipped in.`);
  }
  writeFileSync(join(dir, `${table}.json`), blob);
  console.log(`${table}: ${rows.length} rows`);
}

console.log("Golf fixtures written. Next: node scripts/build-demo-fixtures.mjs");
