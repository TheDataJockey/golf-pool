#!/bin/sh
# Runs the multipool migration against THROWAWAY databases only. Never touches the live project.
#   PGHOST=/tmp PGPORT=5432 PGUSER=postgres sh supabase/tests/run-multipool.sh
# Needs a local Postgres 15+ with pgcrypto (postgresql-contrib). psql reads the usual PG* variables.
#
# DB 1: post-Phase-0 schema + synthetic data -> up -> 75 behavior checks.
# DB 2: same start -> up -> down (clean state, must succeed) -> up again -> checks again.
set -eu
ROOT="$(CDPATH= cd -- "$(dirname "$0")/../.." && pwd)"
T="$ROOT/supabase/tests"
UP="$ROOT/supabase/migrations/20261208174159_multipool_phase2.sql"
DOWN="$ROOT/supabase/rollback/20261208174159_multipool_phase2_down.sql"
export PGOPTIONS="-c client_min_messages=warning"
P="psql -v ON_ERROR_STOP=1 -q"

build() {  # $1 = database name
  $P -d postgres -c "drop database if exists \"$1\"" -c "create database \"$1\""
  $P -d "$1" -f "$T/fixtures/stub.sql"
    $P -d "$1" -f "$T/fixtures/post_phase0_schema.sql"
  $P -d "$1" -f "$T/fixtures/multipool_seed.sql"
  $P -d "$1" -c "insert into auth.users (id, email, email_confirmed_at) select gen_random_uuid(), email, now() from public.baggers"
}

build baggers_mp_test1
$P -d baggers_mp_test1 -f "$UP"
$P -d baggers_mp_test1 -f "$T/multipool_assertions.sql" | grep -E "passed"

build baggers_mp_test2
$P -d baggers_mp_test2 -f "$UP"
$P -d baggers_mp_test2 -f "$DOWN"
$P -d baggers_mp_test2 -tAc "select to_regclass('public.baggers') is not null and to_regclass('public.pools') is null" | grep -qx t
$P -d baggers_mp_test2 -f "$UP"
$P -d baggers_mp_test2 -f "$T/multipool_assertions.sql" | grep -E "passed"
echo "OK: up, checks, down, up, checks"
