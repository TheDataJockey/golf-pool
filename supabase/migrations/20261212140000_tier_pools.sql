-- Tier pools: majors, or signature (elevated) events.
--
-- A tier pool is one card per event. Golfers are split into tiers from
-- DataGolf win odds (golf_predictions.win_pct). Each member picks from
-- every tier. The best N finishes count. Lower is better.
--
-- Which events belong to a set is rows in season_event_sets, one season
-- at a time, edited by the platform admin. It is not hard-coded in the
-- app. Creating a pool copies that season's default rows onto the pool.
-- Later edits to the season list do not rewrite pools that already exist.
--
-- 2027 signature events, matched to DataGolf event ids on 2026-12-12
-- from datagolf.com tournament pages. The same ids are already on the
-- 2026 schedule in this app. All nine are included by default.
--   5   AT&T Pebble Beach Pro-Am
--   7   The Genesis Invitational
--   556 Cadillac Championship
--   9   Arnold Palmer Invitational
--   12  RBC Heritage
--   480 Truist Championship
--   23  Memorial Tournament
--   34  Travelers Championship
--   11  THE PLAYERS Championship, March 11–14
-- 2027 majors are seeded too (14, 33, 26, 100). Their dates are blank
-- so an admin can set them. Dates are not invented here.
--
-- Picks lock at the deadline. After that only a commissioner or the
-- platform admin can change a card. Members can read their own picks,
-- not anyone else's. Standings are totals and ranks, not golfer names.
--
-- Not applied to the live project by this file. Apply it by hand.

alter table public.pools drop constraint pools_pool_type_check;
alter table public.pools add constraint pools_pool_type_check
  check (pool_type in ('season', 'contest', 'tier'));

comment on column public.pools.pool_type is
  'season is the weekly one-golfer pool. contest is reserved and unused. tier is a majors or signature pool; the set is settings.event_set.';

alter table public.pick_audit_log drop constraint pick_audit_log_table_chk;
alter table public.pick_audit_log add constraint pick_audit_log_table_chk
  check (table_name = any (array['picks', 'contest_picks', 'tier_picks']));

-- The season catalog. Platform admin writes. Any signed-in person can read.
create table public.season_event_sets (
  id bigint generated always as identity primary key,
  season integer not null check (season between 2020 and 2100),
  set_key text not null check (set_key in ('majors', 'signature')),
  datagolf_event_id integer,
  name text not null check (char_length(btrim(name)) between 2 and 120),
  start_date date,
  end_date date,
  sort_order smallint not null default 0,
  included_by_default boolean not null default true,
  unique (season, set_key, name)
);

create unique index season_event_sets_dg_idx
  on public.season_event_sets (season, set_key, datagolf_event_id)
  where datagolf_event_id is not null;

create index season_event_sets_lookup_idx
  on public.season_event_sets (season, set_key, sort_order);

comment on table public.season_event_sets is
  'Which tournaments belong to the majors set or the signature set for one season. The platform admin edits this. New tier pools copy the default rows.';

-- One row per event on one tier pool. Copied from the catalog at creation.
create table public.tier_pool_events (
  id bigint generated always as identity primary key,
  pool_id uuid not null references public.pools (id) on delete cascade,
  catalog_id bigint references public.season_event_sets (id) on delete set null,
  golf_event_id bigint references public.golf_events (id) on delete set null,
  datagolf_event_id integer,
  name text not null,
  start_date date,
  end_date date,
  counts boolean not null default true,
  picks_locked boolean not null default false,
  pick_deadline timestamptz,
  source text not null default 'catalog' check (source in ('catalog', 'commissioner')),
  unique (pool_id, name)
);

create unique index tier_pool_events_catalog_idx
  on public.tier_pool_events (pool_id, catalog_id)
  where catalog_id is not null;

create index tier_pool_events_pool_idx on public.tier_pool_events (pool_id);
create index tier_pool_events_golf_idx on public.tier_pool_events (golf_event_id);
create index tier_pool_events_catalog_fk_idx on public.tier_pool_events (catalog_id);

comment on table public.tier_pool_events is
  'The events that count for one tier pool, with that pool''s deadline and lock.';

-- The field, frozen into tiers for one pool event.
create table public.tier_field_tiers (
  id bigint generated always as identity primary key,
  pool_id uuid not null references public.pools (id) on delete cascade,
  pool_event_id bigint not null references public.tier_pool_events (id) on delete cascade,
  dg_id integer,
  player_name text not null,
  tier smallint not null check (tier >= 1),
  rank_in_field integer not null,
  win_pct numeric,
  metric text not null default 'win_pct',
  built_at timestamptz not null default now(),
  unique (pool_event_id, player_name)
);

create index tier_field_tiers_pool_idx on public.tier_field_tiers (pool_id, pool_event_id);

comment on table public.tier_field_tiers is
  'DataGolf win odds split into tiers for one pool event. Rebuilt only while nobody has picked.';

-- One golfer in one slot. Members read their own rows.
create table public.tier_picks (
  id bigint generated always as identity primary key,
  pool_id uuid not null references public.pools (id) on delete cascade,
  profile_id uuid not null,
  pool_event_id bigint not null references public.tier_pool_events (id) on delete cascade,
  tier smallint not null check (tier >= 1),
  slot smallint not null check (slot >= 1),
  player_name text not null,
  dg_id integer,
  submitted_at timestamptz not null default now(),
  unique (pool_id, profile_id, pool_event_id, tier, slot),
  unique (pool_id, profile_id, pool_event_id, player_name),
  foreign key (pool_id, profile_id) references public.pool_memberships (pool_id, profile_id) on delete restrict
);

create index tier_picks_profile_idx on public.tier_picks (profile_id);
create index tier_picks_event_idx on public.tier_picks (pool_event_id);
create index tier_picks_pool_event_idx on public.tier_picks (pool_id, pool_event_id);

comment on table public.tier_picks is
  'A member''s tier-pool card. Row security lets a member read only their own rows. Commissioners and the platform admin can read and fix any card.';

-- 2027 majors. Dates stay null until an admin sets them.
-- Competition dates (Thursday–Sunday), not the Monday–Sunday tournament week.
-- Sources: pgatour.com/schedule/2027 and the ESPN 2027 PGA Tour schedule.
-- The PGA Tour's August 2026 announcement lists the same weeks as Monday–Sunday.
insert into public.season_event_sets (season, set_key, datagolf_event_id, name, start_date, end_date, sort_order, included_by_default)
values
  (2027, 'majors', 14, 'Masters Tournament', date '2027-04-08', date '2027-04-11', 1, true),
  (2027, 'majors', 33, 'PGA Championship', date '2027-05-20', date '2027-05-23', 2, true),
  (2027, 'majors', 26, 'U.S. Open', date '2027-06-17', date '2027-06-20', 3, true),
  (2027, 'majors', 100, 'The Open', date '2027-07-15', date '2027-07-18', 4, true);

-- 2027 signature events. Dates are the ones Kyle set.
insert into public.season_event_sets (season, set_key, datagolf_event_id, name, start_date, end_date, sort_order, included_by_default)
values
  (2027, 'signature', 5, 'AT&T Pebble Beach Pro-Am', date '2027-02-04', date '2027-02-07', 1, true),
  (2027, 'signature', 7, 'The Genesis Invitational', date '2027-02-18', date '2027-02-21', 2, true),
  (2027, 'signature', 556, 'Cadillac Championship', date '2027-03-04', date '2027-03-07', 3, true),
  (2027, 'signature', 11, 'THE PLAYERS Championship', date '2027-03-11', date '2027-03-14', 4, true),
  (2027, 'signature', 9, 'Arnold Palmer Invitational', date '2027-03-18', date '2027-03-21', 5, true),
  (2027, 'signature', 12, 'RBC Heritage', date '2027-04-15', date '2027-04-18', 6, true),
  (2027, 'signature', 480, 'Truist Championship', date '2027-05-13', date '2027-05-16', 7, true),
  (2027, 'signature', 23, 'Memorial Tournament', date '2027-06-03', date '2027-06-06', 8, true),
  (2027, 'signature', 34, 'Travelers Championship', date '2027-06-24', date '2027-06-27', 9, true);

-- Helpers ---------------------------------------------------------------------

create or replace function private.tier_event_is_open(p_pool uuid, p_event bigint)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.tier_pool_events e
    where e.pool_id = p_pool
      and e.id = p_event
      and e.counts
      and not e.picks_locked
      and (e.pick_deadline is null or e.pick_deadline > now())
  );
$$;

revoke all on function private.tier_event_is_open(uuid, bigint) from public;
grant execute on function private.tier_event_is_open(uuid, bigint) to authenticated, service_role;

-- p_higher: money mode keeps the largest scores. Finish mode keeps the smallest.
create or replace function private.tier_card_score(p_scores numeric[], p_count integer, p_higher boolean)
returns table (counting numeric, next_best numeric, total numeric)
language sql
immutable
set search_path = ''
as $$
  with ranked as (
    select value, row_number() over (
      order by case when p_higher then -value else value end
    ) as rn
    from unnest(coalesce(p_scores, array[]::numeric[])) as value
  )
  select
    coalesce((select sum(value) from ranked where rn <= greatest(p_count, 0)), 0),
    (select value from ranked where rn = p_count + 1),
    coalesce((select sum(value) from ranked), 0);
$$;

revoke all on function private.tier_card_score(numeric[], integer, boolean) from public, anon, authenticated;

-- True once the first-round day has begun in New York. A lock before that
-- day does not open the cards.
create or replace function private.tier_event_has_started(p_event bigint)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.tier_pool_events e
    where e.id = p_event
      and e.start_date is not null
      and now() >= (e.start_date::timestamp at time zone 'America/New_York')
  );
$$;

revoke all on function private.tier_event_has_started(bigint) from public;
grant execute on function private.tier_event_has_started(bigint) to authenticated, service_role;

create or replace function private.guard_tier_pool_events()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if private.is_trusted_writer() or private.is_platform_admin() or private.in_rpc() then
    return new;
  end if;
  if tg_op = 'UPDATE' and (
    new.pool_id is distinct from old.pool_id
    or new.catalog_id is distinct from old.catalog_id
    or new.datagolf_event_id is distinct from old.datagolf_event_id
    or new.golf_event_id is distinct from old.golf_event_id
    or new.source is distinct from old.source
    or new.name is distinct from old.name
    or new.start_date is distinct from old.start_date
    or new.end_date is distinct from old.end_date
  ) then
    raise exception 'only the deadline, lock, and whether it counts can change here';
  end if;
  if new.pick_deadline is not null and new.start_date is not null
     and new.pick_deadline > ((new.start_date::timestamp + interval '1 day') at time zone 'America/New_York') then
    raise exception 'a pick deadline cannot be later than the first day of the tournament';
  end if;
  return new;
end;
$$;

revoke all on function private.guard_tier_pool_events() from public;
grant execute on function private.guard_tier_pool_events() to anon, authenticated, service_role;

create trigger tier_pool_events_guard
  before insert or update on public.tier_pool_events
  for each row execute function private.guard_tier_pool_events();

create or replace function private.guard_tier_picks()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_pool uuid;
  v_event bigint;
  v_settings jsonb;
  v_tiers integer;
  v_per integer;
  v_dg integer;
begin
  if tg_op = 'DELETE' then
    if private.is_trusted_writer() or private.can_manage_pool(old.pool_id) then
      return old;
    end if;
    if old.profile_id is distinct from private.my_profile_id() then
      raise exception 'you can only change your own picks';
    end if;
    if not private.is_active_pool_member(old.pool_id) then
      raise exception 'you are not an active member of this pool';
    end if;
    if not private.tier_event_is_open(old.pool_id, old.pool_event_id) then
      raise exception 'picks are closed for this event';
    end if;
    return old;
  end if;

  if tg_op = 'UPDATE' and (
    new.pool_id is distinct from old.pool_id
    or new.profile_id is distinct from old.profile_id
    or new.pool_event_id is distinct from old.pool_event_id
  ) then
    raise exception 'a pick cannot move to another card';
  end if;

  v_pool := new.pool_id;
  v_event := new.pool_event_id;
  if not (private.is_trusted_writer() or private.can_manage_pool(v_pool)) then
    if new.profile_id is distinct from private.my_profile_id() then
      raise exception 'you can only change your own picks';
    end if;
    if not private.is_active_pool_member(v_pool) then
      raise exception 'you are not an active member of this pool';
    end if;
    if not private.tier_event_is_open(v_pool, v_event) then
      raise exception 'picks are closed for this event';
    end if;
  end if;

  select settings into v_settings
  from public.pools
  where id = v_pool and pool_type = 'tier';
  if v_settings is null then
    raise exception 'not a tier pool';
  end if;
  v_tiers := coalesce((v_settings->>'tier_count')::integer, 6);
  v_per := coalesce((v_settings->>'picks_per_tier')::integer, 1);
  if new.tier < 1 or new.tier > v_tiers or new.slot < 1 or new.slot > v_per then
    raise exception 'that slot is outside the rules';
  end if;

  select t.dg_id into v_dg
  from public.tier_field_tiers t
  where t.pool_id = v_pool
    and t.pool_event_id = v_event
    and t.tier = new.tier
    and t.player_name = new.player_name;
  if not found then
    raise exception 'that golfer is not in this tier';
  end if;
  if new.dg_id is null then
    new.dg_id := v_dg;
  end if;
  return new;
end;
$$;

revoke all on function private.guard_tier_picks() from public;
grant execute on function private.guard_tier_picks() to anon, authenticated, service_role;

create trigger tier_picks_guard
  before insert or update or delete on public.tier_picks
  for each row execute function private.guard_tier_picks();

create or replace function private.audit_tier_pick()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  row_data jsonb := case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end;
  v_pool uuid := (row_data ->> 'pool_id')::uuid;
  v_event bigint := (row_data ->> 'pool_event_id')::bigint;
  v_profile uuid := (row_data ->> 'profile_id')::uuid;
begin
  if private.can_manage_pool(v_pool)
     and not private.is_trusted_writer()
     and (
       not private.tier_event_is_open(v_pool, v_event)
       or v_profile is distinct from private.my_profile_id()
     ) then
    insert into public.pick_audit_log (
      actor_id, actor_email, action, table_name, subject_id, old_value, new_value, pool_id
    ) values (
      auth.uid(),
      nullif(private.jwt_email(), ''),
      lower(tg_op),
      'tier_picks',
      v_profile,
      case when tg_op = 'INSERT' then null else to_jsonb(old) end,
      case when tg_op = 'DELETE' then null else to_jsonb(new) end,
      v_pool
    );
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;

revoke all on function private.audit_tier_pick() from public;
grant execute on function private.audit_tier_pick() to anon, authenticated, service_role;

create trigger tier_picks_audit
  after insert or update or delete on public.tier_picks
  for each row execute function private.audit_tier_pick();

-- Called by the signed-in app ------------------------------------------------

create or replace function public.build_tier_field(p_pool uuid, p_event bigint)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tiers integer;
  v_season integer;
  v_golf bigint;
  v_dg integer;
  v_n integer;
  v_base integer;
  v_extra integer;
  v_inserted integer;
begin
  if auth.uid() is null then raise exception 'sign in first'; end if;
  if not (private.can_manage_pool(p_pool) or private.is_active_pool_member(p_pool)) then
    raise exception 'not in this pool';
  end if;
  if not exists (select 1 from public.pools where id = p_pool and pool_type = 'tier') then
    raise exception 'not a tier pool';
  end if;
  if not exists (
    select 1 from public.tier_pool_events
    where id = p_event and pool_id = p_pool and counts
  ) then
    raise exception 'that event is not in this pool';
  end if;
  if exists (select 1 from public.tier_picks where pool_id = p_pool and pool_event_id = p_event) then
    raise exception 'picks are in, so the tiers stay as they are';
  end if;

  select coalesce((settings ->> 'tier_count')::integer, 6), season
    into v_tiers, v_season
  from public.pools
  where id = p_pool;
  if v_tiers < 1 then raise exception 'tier count must be at least 1'; end if;

  select golf_event_id, datagolf_event_id into v_golf, v_dg
  from public.tier_pool_events
  where id = p_event;

  if v_golf is null and v_dg is not null then
    select g.id into v_golf
    from public.golf_events g
    where g.datagolf_event_id = v_dg
      and (g.calendar_year = v_season or g.season = v_season)
    order by g.id
    limit 1;
    if v_golf is not null then
      perform set_config('private.rpc', 'on', true);
      update public.tier_pool_events set golf_event_id = v_golf where id = p_event;
    end if;
  end if;

  if v_golf is null then
    raise exception 'no datagolf win odds for this event yet';
  end if;

  select count(*)::integer into v_n
  from public.golf_predictions
  where event_id = v_golf and win_pct is not null and player_name is not null;
  if v_n = 0 then
    raise exception 'no datagolf win odds for this event yet';
  end if;

  v_base := v_n / v_tiers;
  v_extra := v_n % v_tiers;
  delete from public.tier_field_tiers where pool_event_id = p_event;

  insert into public.tier_field_tiers (
    pool_id, pool_event_id, dg_id, player_name, tier, rank_in_field, win_pct, metric
  )
  select
    p_pool,
    p_event,
    q.dg_id,
    q.player_name,
    (
      select min(k.k)
      from generate_series(1, v_tiers) as k (k)
      where q.rk <= (k.k * v_base) + least(k.k, v_extra)
    ),
    q.rk,
    q.win_pct,
    'win_pct'
  from (
    select
      dg_id,
      player_name,
      win_pct,
      row_number() over (order by win_pct desc, player_name asc) as rk
    from public.golf_predictions
    where event_id = v_golf and win_pct is not null and player_name is not null
  ) q;

  get diagnostics v_inserted = row_count;
  return v_inserted;
end;
$$;

-- Wipes every card for one event, then rebuilds the tiers. The typed
-- event name is the last confirmation. Only a commissioner or the platform admin.
create or replace function public.rebuild_tier_field(p_pool uuid, p_event bigint, p_confirm text)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name text;
  v_golf bigint;
  v_wiped integer;
  v_built integer;
begin
  if auth.uid() is null then raise exception 'sign in first'; end if;
  if not private.can_manage_pool(p_pool) then raise exception 'commissioners only'; end if;
  select name, golf_event_id into v_name, v_golf
  from public.tier_pool_events
  where id = p_event and pool_id = p_pool;
  if v_name is null then raise exception 'that event is not in this pool'; end if;
  if btrim(coalesce(p_confirm, '')) is distinct from v_name then
    raise exception 'type the event name to wipe every card';
  end if;
  if v_golf is null or not exists (
    select 1 from public.golf_predictions
    where event_id = v_golf and win_pct is not null and player_name is not null
  ) then
    raise exception 'no datagolf win odds for this event yet';
  end if;

  select count(*)::integer into v_wiped
  from public.tier_picks
  where pool_id = p_pool and pool_event_id = p_event;
  delete from public.tier_picks where pool_id = p_pool and pool_event_id = p_event;
  v_built := public.build_tier_field(p_pool, p_event);
  insert into public.tier_field_rebuilds (pool_id, pool_event_id, event_name, rebuilt_by, picks_wiped)
  values (p_pool, p_event, v_name, private.my_profile_id(), v_wiped);
  return v_built;
end;
$$;

create or replace function public.update_tier_rules(p_pool uuid, p_rules jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old jsonb;
  v_tier integer;
  v_per integer;
  v_count integer;
  v_tie text;
  v_mode text;
  v_new jsonb;
  v_locked boolean := false;
begin
  if not private.can_manage_pool(p_pool) then raise exception 'commissioners only'; end if;
  select settings into v_old from public.pools where id = p_pool and pool_type = 'tier';
  if v_old is null then raise exception 'not a tier pool'; end if;

  v_tier := coalesce((p_rules ->> 'tier_count')::integer, coalesce((v_old ->> 'tier_count')::integer, 6));
  v_per := coalesce((p_rules ->> 'picks_per_tier')::integer, coalesce((v_old ->> 'picks_per_tier')::integer, 1));
  v_count := coalesce((p_rules ->> 'scores_that_count')::integer, coalesce((v_old ->> 'scores_that_count')::integer, 4));
  v_tie := coalesce(p_rules ->> 'tiebreaker', coalesce(v_old ->> 'tiebreaker', 'next_best'));
  v_mode := coalesce(p_rules ->> 'score_mode', v_old ->> 'score_mode', 'finish');

  -- Cards already exist: keep the layout and still save the other rules.
  if (
    coalesce((v_old ->> 'tier_count')::integer, 6) is distinct from v_tier
    or coalesce((v_old ->> 'picks_per_tier')::integer, 1) is distinct from v_per
  ) and exists (select 1 from public.tier_picks where pool_id = p_pool) then
    v_locked := true;
    v_tier := coalesce((v_old ->> 'tier_count')::integer, 6);
    v_per := coalesce((v_old ->> 'picks_per_tier')::integer, 1);
  end if;

  if v_tier < 2 or v_tier > 8 then raise exception 'Use 2 to 8 tiers.'; end if;
  if v_per < 1 or v_per > 3 then raise exception 'Use 1 to 3 picks per tier.'; end if;
  if v_tier * v_per > 12 then raise exception 'A card can have at most 12 picks.'; end if;
  if v_count < 1 or v_count > v_tier * v_per then
    raise exception 'How many scores count has to be between 1 and the number of picks.';
  end if;
  if v_tie not in ('next_best', 'total') then raise exception 'unknown tiebreaker'; end if;
  if v_mode not in ('finish', 'money') then raise exception 'unknown scoring mode'; end if;

  v_new := coalesce(v_old, '{}'::jsonb) || jsonb_build_object(
    'tier_count', v_tier,
    'picks_per_tier', v_per,
    'scores_that_count', v_count,
    'tiebreaker', v_tie,
    'score_mode', v_mode
  );
  update public.pools set settings = v_new where id = p_pool;
  if coalesce((v_old ->> 'tier_count')::integer, 6) is distinct from v_tier
     or coalesce((v_old ->> 'picks_per_tier')::integer, 1) is distinct from v_per then
    delete from public.tier_field_tiers where pool_id = p_pool;
  end if;
  if v_locked then
    return v_new || jsonb_build_object('layout_refused', true);
  end if;
  return v_new;
end;
$$;

create or replace function public.add_tier_pool_event(p_pool uuid, p_catalog bigint)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_season integer;
  v_set text;
  cat public.season_event_sets;
  v_id bigint;
begin
  if not private.can_manage_pool(p_pool) then raise exception 'commissioners only'; end if;
  select season, settings ->> 'event_set' into v_season, v_set
  from public.pools
  where id = p_pool and pool_type = 'tier';
  if v_season is null then raise exception 'not a tier pool'; end if;

  select * into cat from public.season_event_sets where id = p_catalog;
  if not found then raise exception 'that event is not on the season list'; end if;
  if cat.season <> v_season or cat.set_key <> v_set then
    raise exception 'that event is not on this pool''s list';
  end if;
  if exists (
    select 1 from public.tier_pool_events
    where pool_id = p_pool and catalog_id = cat.id
  ) then
    raise exception 'that event is already in the pool';
  end if;

  perform set_config('private.rpc', 'on', true);
  insert into public.tier_pool_events (
    pool_id, catalog_id, golf_event_id, datagolf_event_id, name, start_date, end_date, pick_deadline, source
  )
  select
    p_pool,
    cat.id,
    (
      select g.id from public.golf_events g
      where g.datagolf_event_id = cat.datagolf_event_id
        and (g.calendar_year = v_season or g.season = v_season)
      order by g.id
      limit 1
    ),
    cat.datagolf_event_id,
    cat.name,
    cat.start_date,
    cat.end_date,
    case when cat.start_date is not null
      then (cat.start_date::timestamp at time zone 'America/New_York')
      else null end,
    'commissioner'
  returning id into v_id;
  return v_id;
end;
$$;

-- Totals and ranks for members of the pool. Golfer names stay off this result.
create or replace function public.tier_standings(p_pool uuid)
returns table (
  profile_id uuid,
  name text,
  season_score numeric,
  season_tiebreak numeric,
  season_rank integer,
  settled_events integer,
  events jsonb
)
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_tiers integer;
  v_per integer;
  v_count integer;
  v_tie text;
  v_mode text;
  v_slots integer;
  rec record;
  ev record;
  v_golf bigint;
  v_winner text;
  v_field integer;
  v_penalty integer;
  v_scores numeric[];
  v_missing integer;
  v_counting numeric;
  v_next numeric;
  v_total numeric;
  v_piece numeric;
  v_picks integer;
  v_events jsonb;
  v_season_score numeric;
  v_season_tie numeric;
  v_settled integer;
begin
  if auth.uid() is null then raise exception 'sign in first'; end if;
  if not (private.is_platform_admin() or private.is_pool_member(p_pool)) then
    raise exception 'not in this pool';
  end if;

  select
    coalesce((settings ->> 'tier_count')::integer, 6),
    coalesce((settings ->> 'picks_per_tier')::integer, 1),
    coalesce((settings ->> 'scores_that_count')::integer, 4),
    coalesce(settings ->> 'tiebreaker', 'next_best'),
    coalesce(settings ->> 'score_mode', 'finish')
  into v_tiers, v_per, v_count, v_tie, v_mode
  from public.pools
  where id = p_pool and pool_type = 'tier';
  if v_tiers is null then raise exception 'not a tier pool'; end if;
  v_slots := v_tiers * v_per;

  drop table if exists pg_temp._tier_standings;
  create temp table _tier_standings (
    profile_id uuid,
    name text,
    season_score numeric,
    season_tiebreak numeric,
    settled_events integer,
    events jsonb
  ) on commit drop;

  for rec in
    select m.profile_id, pr.name as member_name
    from public.pool_memberships m
    join public.profiles pr on pr.id = m.profile_id
    where m.pool_id = p_pool and m.status = 'active'
    order by pr.name
  loop
    v_events := '[]'::jsonb;
    v_season_score := null;
    v_season_tie := null;
    v_settled := 0;

    for ev in
      select
        e.id,
        e.name as event_name,
        e.golf_event_id,
        g.winner_name
      from public.tier_pool_events e
      left join public.golf_events g on g.id = e.golf_event_id
      where e.pool_id = p_pool and e.counts
      order by e.start_date nulls last, e.name
    loop
      v_golf := ev.golf_event_id;
      v_winner := ev.winner_name;
      select count(*)::integer into v_picks
      from public.tier_picks pk
      where pk.pool_id = p_pool and pk.profile_id = rec.profile_id and pk.pool_event_id = ev.id;

      v_counting := null;
      v_piece := null;
      if v_golf is not null and (
        exists (
          select 1 from public.golf_event_results r
          where r.event_id = v_golf and r.finish_position = 1
        )
        or (
          v_winner is not null
          and exists (select 1 from public.golf_event_results r where r.event_id = v_golf)
        )
      ) then
        select count(*)::integer into v_field
        from public.golf_event_results r
        where r.event_id = v_golf;
        v_penalty := v_field + 1;

        select coalesce(array_agg(
          case
            when v_mode = 'money' then
              case when res.made_cut is false or res.earnings is null then 0 else res.earnings end
            when res.finish_position is not null then res.finish_position
            else v_penalty
          end
          order by pk.tier, pk.slot
        ), array[]::numeric[])
        into v_scores
        from public.tier_picks pk
        left join lateral (
          select r.finish_position, r.earnings, r.made_cut
          from public.golf_event_results r
          where r.event_id = v_golf
            and (
              r.player_name = pk.player_name
              or (pk.dg_id is not null and r.dg_id = pk.dg_id)
            )
          order by case when r.player_name = pk.player_name then 0 else 1 end
          limit 1
        ) res on true
        where pk.pool_id = p_pool
          and pk.profile_id = rec.profile_id
          and pk.pool_event_id = ev.id;

        v_missing := greatest(v_slots - coalesce(array_length(v_scores, 1), 0), 0);
        if v_missing > 0 then
          v_scores := v_scores || array_fill(
            (case when v_mode = 'money' then 0 else v_penalty end)::numeric,
            array[v_missing]
          );
        end if;

        select s.counting, s.next_best, s.total
        into v_counting, v_next, v_total
        from private.tier_card_score(v_scores, v_count, v_mode = 'money') s;

        v_piece := case when v_tie = 'total' then v_total else coalesce(v_next, 0) end;
        v_settled := v_settled + 1;
        v_season_score := coalesce(v_season_score, 0) + v_counting;
        v_season_tie := coalesce(v_season_tie, 0) + v_piece;
      end if;

      v_events := v_events || jsonb_build_array(jsonb_build_object(
        'pool_event_id', ev.id,
        'name', ev.event_name,
        'settled', v_counting is not null,
        'picks_in', v_picks,
        'counting_score', v_counting,
        'tiebreak', v_piece
      ));
    end loop;

    insert into pg_temp._tier_standings (profile_id, name, season_score, season_tiebreak, settled_events, events)
    values (rec.profile_id, rec.member_name, v_season_score, v_season_tie, v_settled, v_events);
  end loop;

  return query
  select
    w.profile_id,
    w.name,
    w.season_score,
    w.season_tiebreak,
    rank() over (
      order by
        case
          when w.season_score is null then null
          when v_mode = 'money' then -w.season_score
          else w.season_score
        end asc nulls last,
        case
          when w.season_tiebreak is null then null
          when v_mode = 'money' then -w.season_tiebreak
          else w.season_tiebreak
        end asc nulls last
    )::integer,
    w.settled_events,
    w.events
  from pg_temp._tier_standings w
  order by 5, w.name;
end;
$$;

revoke all on function public.rebuild_tier_field(uuid, bigint, text) from public, anon;
revoke all on function public.build_tier_field(uuid, bigint) from public, anon;
revoke all on function public.update_tier_rules(uuid, jsonb) from public, anon;
revoke all on function public.add_tier_pool_event(uuid, bigint) from public, anon;
revoke all on function public.tier_standings(uuid) from public, anon;
grant execute on function public.rebuild_tier_field(uuid, bigint, text) to authenticated, service_role;
grant execute on function public.build_tier_field(uuid, bigint) to authenticated, service_role;
grant execute on function public.update_tier_rules(uuid, jsonb) to authenticated, service_role;
grant execute on function public.add_tier_pool_event(uuid, bigint) to authenticated, service_role;
grant execute on function public.tier_standings(uuid) to authenticated, service_role;

-- Row security ------------------------------------------------------------------

create table public.tier_field_rebuilds (
  id bigint generated always as identity primary key,
  pool_id uuid not null references public.pools (id) on delete cascade,
  pool_event_id bigint not null references public.tier_pool_events (id) on delete cascade,
  event_name text not null,
  rebuilt_by uuid not null references public.profiles (id),
  rebuilt_at timestamptz not null default now(),
  picks_wiped integer not null
);

create index tier_field_rebuilds_pool_idx on public.tier_field_rebuilds (pool_id, rebuilt_at desc);

comment on table public.tier_field_rebuilds is
  'One row each time a commissioner rebuilds tiers and wipes the cards for an event.';

alter table public.season_event_sets enable row level security;
alter table public.tier_field_rebuilds enable row level security;
alter table public.tier_pool_events enable row level security;
alter table public.tier_field_tiers enable row level security;
alter table public.tier_picks enable row level security;

revoke all on table public.season_event_sets, public.tier_pool_events, public.tier_field_tiers, public.tier_picks, public.tier_field_rebuilds
  from public, anon, authenticated;

grant select on public.season_event_sets, public.tier_pool_events, public.tier_field_tiers, public.tier_field_rebuilds to authenticated;
grant select, insert, update, delete on public.tier_picks to authenticated;
grant insert, update, delete on public.season_event_sets to authenticated;
grant update on public.tier_pool_events to authenticated;

grant usage, select on sequence public.season_event_sets_id_seq to authenticated;
grant usage, select on sequence public.tier_picks_id_seq to authenticated;

create policy season_event_sets_read on public.season_event_sets
  for select to authenticated
  using (true);

create policy season_event_sets_write on public.season_event_sets
  for all to authenticated
  using ((select private.is_platform_admin()))
  with check ((select private.is_platform_admin()));

create policy tier_pool_events_read on public.tier_pool_events
  for select to authenticated
  using ((select private.is_platform_admin()) or (select private.can_see_pool(pool_id)));

create policy tier_pool_events_update on public.tier_pool_events
  for update to authenticated
  using ((select private.can_manage_pool(pool_id)))
  with check ((select private.can_manage_pool(pool_id)));

create policy tier_rebuilds_read on public.tier_field_rebuilds
  for select to authenticated
  using ((select private.is_platform_admin()) or (select private.can_see_pool(pool_id)));

create policy tier_field_read on public.tier_field_tiers
  for select to authenticated
  using ((select private.is_platform_admin()) or (select private.can_see_pool(pool_id)));

create policy tier_picks_select on public.tier_picks
  for select to authenticated
  using (
    profile_id = (select private.my_profile_id())
    or (select private.can_manage_pool(pool_id))
    or (
      (select private.is_pool_member(pool_id))
      and (select private.tier_event_has_started(pool_event_id))
    )
  );

create policy tier_picks_insert_own on public.tier_picks
  for insert to authenticated
  with check (
    profile_id = (select private.my_profile_id())
    and (select private.is_active_pool_member(pool_id))
    and (select private.tier_event_is_open(pool_id, pool_event_id))
  );

-- The member can see their own row after the deadline. The trigger,
-- not this policy, rejects the write, so the error says picks are closed
-- instead of the update quietly changing nothing.
create policy tier_picks_update_own on public.tier_picks
  for update to authenticated
  using (
    profile_id = (select private.my_profile_id())
    and (select private.is_active_pool_member(pool_id))
  )
  with check (
    profile_id = (select private.my_profile_id())
    and (select private.is_active_pool_member(pool_id))
  );

create policy tier_picks_delete_own on public.tier_picks
  for delete to authenticated
  using (
    profile_id = (select private.my_profile_id())
    and (select private.is_active_pool_member(pool_id))
  );

create policy tier_picks_manage on public.tier_picks
  for all to authenticated
  using ((select private.can_manage_pool(pool_id)))
  with check ((select private.can_manage_pool(pool_id)));

-- Same columns as 20261212130000_pick_reminders.sql, plus settings.
-- my_profile and update_pool(…, p_pick_reminders) stay as that migration left them.
create or replace view public.v_my_pools
with (security_barrier = true, security_invoker = false) as
select
  pl.id as pool_id,
  pl.name,
  pl.slug,
  pl.season,
  pl.pool_type,
  pl.status as pool_status,
  m.role,
  m.status as membership_status,
  case when m.role = 'commissioner' and m.status = 'active' then pl.invite_code end as invite_code,
  pl.invite_enabled,
  pl.pick_reminders_enabled,
  pl.settings
from public.pool_memberships m
join public.pools pl on pl.id = m.pool_id
where m.profile_id = private.my_profile_id()
  and m.status in ('invited', 'active', 'inactive');

-- Season pools stay as they were. majors and signature both store pool_type tier.
drop function if exists public.create_pool(text, integer);

create function public.create_pool(p_name text, p_season integer, p_pool_type text default 'season')
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  me public.profiles;
  v_id uuid := gen_random_uuid();
  v_slug text;
  v_cap integer;
  v_type text := lower(btrim(coalesce(p_pool_type, 'season')));
begin
  if v_type = '' then v_type := 'season'; end if;
  if v_type not in ('season', 'majors', 'signature') then
    raise exception 'choose a season pool or a tier pool';
  end if;

  select * into me from public.profiles where id = private.my_profile_id();
  if me.id is null then raise exception 'sign in first'; end if;
  select max_pools_per_user into v_cap from private.pool_limits;
  if not me.is_platform_admin
     and (select count(*) from public.pools where owner_id = me.id and status <> 'archived') >= v_cap then
    raise exception 'You can run up to % pools.', v_cap;
  end if;

  v_slug := trim(both '-' from regexp_replace(lower(p_name), '[^a-z0-9]+', '-', 'g'));
  if char_length(v_slug) < 2 then v_slug := 'pool'; end if;
  v_slug := left(v_slug, 30) || '-' || p_season::text || '-' || substr(replace(v_id::text, '-', ''), 1, 4);

  if v_type = 'season' then
    insert into public.pools (id, name, slug, season, owner_id)
    values (v_id, btrim(p_name), v_slug, p_season, me.id);
    insert into public.pool_memberships (pool_id, profile_id, role, status, joined_at)
    values (v_id, me.id, 'commissioner', 'active', now());
    insert into public.pool_tournaments (pool_id, tournament_id, counts)
    select v_id, t.id, coalesce(t.is_pool_event, true)
    from public.tournaments t
    where extract(year from t.start_date) = p_season;
    return v_id;
  end if;

  insert into public.pools (id, name, slug, season, pool_type, owner_id, settings)
  values (
    v_id,
    btrim(p_name),
    v_slug,
    p_season,
    'tier',
    me.id,
    jsonb_build_object(
      'event_set', v_type,
      'tier_count', 6,
      'picks_per_tier', 1,
      'scores_that_count', 4,
      'tiebreaker', 'next_best',
      'score_mode', 'finish'
    )
  );
  insert into public.pool_memberships (pool_id, profile_id, role, status, joined_at)
  values (v_id, me.id, 'commissioner', 'active', now());

  perform set_config('private.rpc', 'on', true);
  insert into public.tier_pool_events (
    pool_id, catalog_id, golf_event_id, datagolf_event_id, name, start_date, end_date, pick_deadline, source
  )
  select
    v_id,
    c.id,
    (
      select g.id
      from public.golf_events g
      where g.datagolf_event_id = c.datagolf_event_id
        and (g.calendar_year = p_season or g.season = p_season)
      order by g.id
      limit 1
    ),
    c.datagolf_event_id,
    c.name,
    c.start_date,
    c.end_date,
    case when c.start_date is not null
      then (c.start_date::timestamp at time zone 'America/New_York')
      else null end,
    'catalog'
  from public.season_event_sets c
  where c.season = p_season and c.set_key = v_type and c.included_by_default
  order by c.sort_order, c.name;
  return v_id;
end;
$$;

revoke all on function public.create_pool(text, integer, text) from public, anon;
grant execute on function public.create_pool(text, integer, text) to authenticated, service_role;
