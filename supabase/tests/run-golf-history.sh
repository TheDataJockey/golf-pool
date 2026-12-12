#!/bin/sh
# Throwaway check for golf history and season snapshots. Never point this at the live project.
#   PGHOST=/tmp PGPORT=5432 PGUSER=postgres sh supabase/tests/run-golf-history.sh
set -eu
ROOT="$(CDPATH= cd -- "$(dirname "$0")/../.." && pwd)"
T="$ROOT/supabase/tests"
export PGOPTIONS="-c client_min_messages=warning"
P="psql -v ON_ERROR_STOP=1 -q"
DB="baggers_golf_history_test"

$P -d postgres -c "drop database if exists \"$DB\"" -c "create database \"$DB\""
$P -d "$DB" -f "$T/fixtures/stub.sql"
$P -d "$DB" -f "$T/fixtures/post_phase0_schema.sql"
$P -d "$DB" -f "$T/fixtures/multipool_seed.sql"
$P -d "$DB" -c "insert into auth.users (id, email, email_confirmed_at) select gen_random_uuid(), email, now() from public.baggers"
$P -d "$DB" -f "$ROOT/supabase/migrations/20261208174159_multipool_phase2.sql"
$P -d "$DB" -f "$ROOT/supabase/migrations/20261209001406_open_pool_creation.sql"
$P -d "$DB" -f "$ROOT/supabase/migrations/20261210150000_golf_history.sql"
$P -d "$DB" -f "$ROOT/supabase/migrations/20261210150100_pool_season_history.sql"
$P -d "$DB" -f "$ROOT/supabase/migrations/20261212120000_course_match_aliases.sql"
$P -d "$DB" -f "$T/golf_history_assertions.sql" | grep -E "passed"
echo "OK: golf history checks"
