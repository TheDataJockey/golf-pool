-- Throwaway schema for supabase/tests/run-phase0.sh.
-- Not applied to the live project. Mirrors the tables the Phase 0
-- migration alters, plus the broad grants that migration locks down.

create schema if not exists auth;

create or replace function auth.jwt()
returns jsonb
language plpgsql
stable
as $$
declare
  raw text;
begin
  raw := nullif(current_setting('request.jwt.claims', true), '');
  if raw is null then
    return '{}'::jsonb;
  end if;
  return raw::jsonb;
exception when others then
  return '{}'::jsonb;
end;
$$;

create or replace function auth.uid()
returns uuid
language sql
stable
as $$
  select nullif(auth.jwt() ->> 'sub', '')::uuid;
$$;

do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then
    create role anon nologin;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then
    create role authenticated nologin;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then
    create role service_role nologin bypassrls;
  end if;
end $$;

grant anon, authenticated, service_role to postgres;
grant usage on schema public to anon, authenticated, service_role;
-- Supabase grants these so policies and views can call auth.jwt()/auth.uid().
grant usage on schema auth to anon, authenticated, service_role;
grant execute on function auth.uid() to anon, authenticated, service_role;
grant execute on function auth.jwt() to anon, authenticated, service_role;

create table public.tournaments (
  id uuid primary key,
  week_number integer unique,
  name text not null,
  course text,
  purse numeric,
  start_date date,
  end_date date,
  is_locked boolean default false,
  created_at timestamptz default now(),
  picks_locked boolean default false,
  pick_deadline timestamptz,
  datagolf_event_id integer,
  pool_week integer,
  logo_url text,
  is_pool_event boolean default true,
  end_datetime timestamptz,
  contest_scoring_method text default 'original'
);

create table public.baggers (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  email text unique,
  created_at timestamptz default now(),
  avatar_url text,
  username text,
  dob date,
  ghin_number text,
  driver text,
  fairway_wood text,
  irons text,
  putter text,
  golf_ball text,
  shirt_brands text[],
  pant_brands text[],
  shoe_brands text[],
  weather_gear_brands text[],
  custom_shirt text,
  custom_pant text,
  custom_shoe text,
  custom_weather text,
  pools text[] default array['main']::text[],
  is_active boolean default true
);

create table public.contest_members (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  email text,
  bagger_id uuid references public.baggers (id),
  created_at timestamptz default now(),
  pools text[] default array['contest']::text[],
  avatar_url text,
  username text,
  dob date,
  ghin_number text,
  driver text,
  fairway_wood text,
  irons text,
  putter text,
  golf_ball text,
  shirt_brands text[],
  pant_brands text[],
  shoe_brands text[],
  weather_gear_brands text[],
  custom_shirt text,
  custom_pant text,
  custom_shoe text,
  custom_weather text,
  is_active boolean default true
);

create table public.picks (
  id uuid primary key default gen_random_uuid(),
  bagger_id uuid references public.baggers (id) on delete cascade,
  tournament_id uuid references public.tournaments (id) on delete cascade,
  golfer_name text not null,
  earnings numeric default 0,
  submitted_at timestamptz default now(),
  finish_position integer,
  datagolf_name text,
  unique (bagger_id, tournament_id)
);

create table public.contest_picks (
  id uuid primary key default gen_random_uuid(),
  member_id uuid references public.contest_members (id),
  tournament_id uuid references public.tournaments (id),
  golfer_name text not null,
  datagolf_name text,
  submitted_at timestamptz default now(),
  tiebreaker integer
);

create table public.contest_scores (
  id uuid primary key default gen_random_uuid(),
  member_id uuid,
  tournament_id uuid,
  net_points integer
);

create table public.weekly_field (
  id uuid primary key default gen_random_uuid(),
  player_name text
);

create table public.posts (
  id uuid primary key default gen_random_uuid(),
  content text
);

create table public.datagolf_raw (
  id uuid primary key default gen_random_uuid()
);

create table public.earnings_sync_log (
  id uuid primary key default gen_random_uuid()
);

create table public.field_refresh_log (
  id uuid primary key default gen_random_uuid()
);

create table public.tournament_results (
  id uuid primary key default gen_random_uuid()
);

-- Policies the migration intentionally leaves in place.
alter table public.tournaments enable row level security;
create policy "public read tournaments"
  on public.tournaments for select to anon using (true);
create policy "authenticated users can read tournaments"
  on public.tournaments for select to authenticated using (true);
create policy "Members can update contest scoring method"
  on public.tournaments for update to authenticated
  using (true) with check (true);

alter table public.weekly_field enable row level security;
create policy "public read weekly_field"
  on public.weekly_field for select to anon using (true);
create policy "authenticated users can read field"
  on public.weekly_field for select to authenticated using (true);

alter table public.contest_scores enable row level security;
create policy "Public read contest_scores"
  on public.contest_scores for select to anon, authenticated using (true);
alter table public.weekly_field enable row level security;
alter table public.posts enable row level security;
alter table public.datagolf_raw enable row level security;
alter table public.earnings_sync_log enable row level security;
alter table public.field_refresh_log enable row level security;
alter table public.tournament_results enable row level security;

-- Production started from table-level grants to anon and authenticated.
grant all on all tables in schema public to anon, authenticated, service_role;
