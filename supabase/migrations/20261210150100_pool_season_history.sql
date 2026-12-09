-- Saved season standings and weekly picks for each pool.
-- Members of that pool can read them. The 2026 snapshot runs here when
-- that pool already has 2026 picks. Older seasons come in through the CSV script.
--
-- Not applied to the live project by this file. Kyle runs it himself.

create table public.pool_seasons (
  id bigint generated always as identity primary key,
  pool_id uuid not null references public.pools (id) on delete cascade,
  season_year integer not null check (season_year between 1990 and 2100),
  label text not null,
  winner_name text,
  winner_profile_id uuid references public.profiles (id) on delete set null,
  source text not null default 'snapshot' check (source in ('snapshot', 'csv')),
  finalized_at timestamptz,
  created_at timestamptz not null default now(),
  unique (pool_id, season_year)
);

create table public.pool_season_standings (
  id bigint generated always as identity primary key,
  pool_season_id bigint not null references public.pool_seasons (id) on delete cascade,
  profile_id uuid references public.profiles (id) on delete set null,
  display_name text not null,
  place integer not null check (place > 0),
  total_earnings numeric not null default 0,
  events_picked integer not null default 0,
  unique (pool_season_id, display_name)
);

create table public.pool_season_picks (
  id bigint generated always as identity primary key,
  pool_season_id bigint not null references public.pool_seasons (id) on delete cascade,
  profile_id uuid references public.profiles (id) on delete set null,
  display_name text not null,
  week_number integer,
  tournament_name text not null,
  golfer_name text not null,
  finish_position integer,
  earnings numeric
);

create unique index pool_season_picks_key
  on public.pool_season_picks (pool_season_id, display_name, coalesce(week_number, -1), tournament_name, golfer_name);

create index pool_seasons_pool_id_idx on public.pool_seasons (pool_id);
create index pool_season_standings_season_idx on public.pool_season_standings (pool_season_id);
create index pool_season_picks_season_idx on public.pool_season_picks (pool_season_id);
create index pool_season_standings_profile_idx on public.pool_season_standings (profile_id);
create index pool_season_picks_profile_idx on public.pool_season_picks (profile_id);

create or replace function public.snapshot_pool_season(p_pool uuid, p_year integer)
returns void
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_season_id bigint;
  v_winner_name text;
  v_winner_id uuid;
begin
  if not exists (
    select 1
    from public.picks pk
    join public.tournaments t on t.id = pk.tournament_id
    left join public.pool_tournaments pt on pt.pool_id = pk.pool_id and pt.tournament_id = t.id
    where pk.pool_id = p_pool
      and extract(year from t.start_date)::integer = p_year
      and coalesce(pt.counts, true)
  ) then
    return;
  end if;

  insert into public.pool_seasons (pool_id, season_year, label, source, finalized_at)
  values (p_pool, p_year, p_year::text, 'snapshot', now())
  on conflict (pool_id, season_year) do update
    set source = 'snapshot', finalized_at = now()
  returning id into v_season_id;

  delete from public.pool_season_standings where pool_season_id = v_season_id;
  delete from public.pool_season_picks where pool_season_id = v_season_id;

  insert into public.pool_season_picks (
    pool_season_id, profile_id, display_name, week_number, tournament_name, golfer_name, finish_position, earnings
  )
  select
    v_season_id,
    pk.bagger_id,
    coalesce(pr.name, 'Former member'),
    t.week_number,
    t.name,
    pk.golfer_name,
    pk.finish_position,
    coalesce(pk.earnings, 0)
  from public.picks pk
  join public.tournaments t on t.id = pk.tournament_id
  left join public.pool_tournaments pt on pt.pool_id = pk.pool_id and pt.tournament_id = t.id
  left join public.profiles pr on pr.id = pk.bagger_id
  where pk.pool_id = p_pool
    and extract(year from t.start_date)::integer = p_year
    and coalesce(pt.counts, true);

  insert into public.pool_season_standings (
    pool_season_id, profile_id, display_name, place, total_earnings, events_picked
  )
  select
    v_season_id,
    profile_id,
    display_name,
    rank() over (order by total_earnings desc, display_name),
    total_earnings,
    events_picked
  from (
    select
      profile_id,
      display_name,
      sum(coalesce(earnings, 0)) as total_earnings,
      count(*)::integer as events_picked
    from public.pool_season_picks
    where pool_season_id = v_season_id
    group by profile_id, display_name
  ) totals;

  select display_name, profile_id into v_winner_name, v_winner_id
  from public.pool_season_standings
  where pool_season_id = v_season_id and place = 1
  order by display_name
  limit 1;

  update public.pool_seasons
     set winner_name = v_winner_name, winner_profile_id = v_winner_id
   where id = v_season_id;
end;
$$;

revoke all on function public.snapshot_pool_season(uuid, integer) from public, anon, authenticated;
grant execute on function public.snapshot_pool_season(uuid, integer) to service_role;

alter table public.pool_seasons enable row level security;
alter table public.pool_season_standings enable row level security;
alter table public.pool_season_picks enable row level security;

revoke all on table public.pool_seasons, public.pool_season_standings, public.pool_season_picks
  from public, anon, authenticated;
grant select on table public.pool_seasons, public.pool_season_standings, public.pool_season_picks to authenticated;
grant select, insert, update, delete on table public.pool_seasons, public.pool_season_standings, public.pool_season_picks to service_role;
grant usage, select on sequence
  public.pool_seasons_id_seq, public.pool_season_standings_id_seq, public.pool_season_picks_id_seq
  to service_role;

create policy pool_seasons_read on public.pool_seasons
  for select to authenticated
  using ((select private.is_platform_admin()) or (select private.is_pool_member(pool_id)));

create policy pool_season_standings_read on public.pool_season_standings
  for select to authenticated
  using (
    exists (
      select 1 from public.pool_seasons s
      where s.id = pool_season_id
        and ((select private.is_platform_admin()) or (select private.is_pool_member(s.pool_id)))
    )
  );

create policy pool_season_picks_read on public.pool_season_picks
  for select to authenticated
  using (
    exists (
      select 1 from public.pool_seasons s
      where s.id = pool_season_id
        and ((select private.is_platform_admin()) or (select private.is_pool_member(s.pool_id)))
    )
  );

-- Snapshot 2026 where this pool already has counting picks. Safe to run again.
do $$
declare
  r record;
begin
  for r in
    select distinct pk.pool_id
    from public.picks pk
    join public.tournaments t on t.id = pk.tournament_id
    where t.start_date >= date '2026-01-01' and t.start_date < date '2027-01-01'
  loop
    perform public.snapshot_pool_season(r.pool_id, 2026);
  end loop;
end $$;
