#!/bin/sh
# Throwaway check for open pool creation. Never point this at the live project.
#   PGHOST=/tmp PGPORT=5432 PGUSER=postgres sh supabase/tests/run-create-pool.sh
set -eu
ROOT="$(CDPATH= cd -- "$(dirname "$0")/../.." && pwd)"
T="$ROOT/supabase/tests"
PHASE2="$ROOT/supabase/migrations/20261208174159_multipool_phase2.sql"
UP="$ROOT/supabase/migrations/20261209001406_open_pool_creation.sql"
export PGOPTIONS="-c client_min_messages=warning"
P="psql -v ON_ERROR_STOP=1 -q"
DB="baggers_cp_test"

$P -d postgres -c "drop database if exists \"$DB\"" -c "create database \"$DB\""
$P -d "$DB" -f "$T/fixtures/stub.sql"
$P -d "$DB" -f "$T/fixtures/post_phase0_schema.sql"
$P -d "$DB" -f "$T/fixtures/multipool_seed.sql"
$P -d "$DB" -c "insert into auth.users (id, email, email_confirmed_at) select gen_random_uuid(), email, now() from public.baggers"
$P -d "$DB" -f "$PHASE2"
$P -d "$DB" -f "$UP"
$P -d "$DB" -f "$T/create_pool_assertions.sql" | grep -E "passed"
echo "OK: create-pool checks"
