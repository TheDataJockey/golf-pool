-- Phase 2: multiple pools.
--
-- Turns the single hard-coded Baggers pool into "pool #1" of many.
--   * baggers  -> profiles          (renamed in place; same ids, so picks keep working)
--   * new      pools, pool_memberships, pool_tournaments
--   * picks, posts, pick_audit_log get pool_id (existing rows -> pool #1)
--   * admin is no longer an email address: platform admin flag + per-pool commissioner
--   * RLS: members only see pools they belong to
--   * golfers, tournaments, results and earnings stay shared by every pool
--
-- Expand-style and reversible: nothing is dropped except two unique
-- constraints on picks (replaced by pool-scoped ones). The legacy
-- profiles.pools array is kept until the contract step. The matching
-- down script is supabase/rollback/20261208174159_multipool_phase2_down.sql.
--
-- Deploy together with the app release (the app reads profiles/pools).
-- Safe to re-run only up to the preflight; apply once, record in
-- supabase_migrations.schema_migrations.
--
-- Mookie's Pool (contest_*) is untouched. pools.pool_type = 'contest' is
-- reserved for it, nothing uses it yet.

-- 0. Preflight ------------------------------------------------------------
do $$
declare
  admin_n int;
begin
  if to_regclass('public.baggers') is null then
    raise exception 'multipool: public.baggers not found (already migrated?)';
  end if;
  if exists (select 1 from public.picks where bagger_id is null or tournament_id is null) then
    raise exception 'multipool: picks with null bagger_id/tournament_id; fix first';
  end if;
  if exists (select lower(email) from public.baggers group by 1 having count(*) > 1) then
    raise exception 'multipool: duplicate emails differing only by case in baggers';
  end if;
  select count(*) into admin_n from public.baggers where lower(email) = 'kjbialek@gmail.com';
  if admin_n <> 1 then
    raise exception 'multipool: expected exactly 1 baggers row for the platform admin, found %', admin_n;
  end if;
end $$;

create schema if not exists private;

-- Counts before, compared after. Dropped in the contract step.
create table if not exists private.multipool_baseline (
  metric text primary key,
  value numeric not null,
  taken_at timestamptz not null default now()
);
revoke all on table private.multipool_baseline from public, anon, authenticated;
insert into private.multipool_baseline (metric, value)
select 'people', count(*) from public.baggers
union all select 'picks', count(*) from public.picks
union all select 'picks_earnings', coalesce(sum(earnings), 0) from public.picks
union all select 'posts', count(*) from public.posts
union all select 'tournaments', count(*) from public.tournaments
union all select 'contest_members', count(*) from public.contest_members
union all select 'contest_picks', count(*) from public.contest_picks
on conflict (metric) do nothing;

-- 1. One person per profile (baggers renamed in place) ---------------------
-- The old guard/audit triggers call functions that still name public.baggers.
-- Pause them while we rename and backfill; they are replaced and re-enabled in step 5.
alter table public.baggers disable trigger user;
alter table public.picks disable trigger user;
alter table public.baggers rename to profiles;
alter index if exists public.baggers_pkey rename to profiles_pkey;
alter index if exists public.baggers_email_key rename to profiles_email_key;
alter index if exists public.baggers_email_lower_idx rename to profiles_email_lower_idx;
alter trigger baggers_guard_write on public.profiles rename to profiles_guard_write;

alter table public.profiles
  add column auth_user_id uuid unique references auth.users (id) on delete set null,
  add column is_platform_admin boolean not null default false,
  add column can_create_pools boolean not null default false,
  alter column email drop not null;

create unique index profiles_email_ci_key on public.profiles (lower(email)) where email is not null;

-- Link existing people to their logins by confirmed email, once.
update public.profiles p
set auth_user_id = u.id
from auth.users u
where p.auth_user_id is null
  and p.email is not null
  and u.email is not null
  and lower(u.email) = lower(p.email)
  and u.email_confirmed_at is not null;

-- Kyle is the platform super-admin. This is the only place the address appears.
update public.profiles
set is_platform_admin = true, can_create_pools = true
where lower(email) = 'kjbialek@gmail.com';

-- 2. Pools ---------------------------------------------------------------------
create table public.pools (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 2 and 80),
  slug text not null unique check (slug ~ '^[a-z0-9][a-z0-9-]{1,40}$'),
  season integer not null check (season between 2020 and 2100),
  pool_type text not null default 'season' check (pool_type in ('season', 'contest')),
  status text not null default 'active' check (status in ('setup', 'active', 'archived')),
  owner_id uuid not null references public.profiles (id),
  invite_code text not null unique default encode(extensions.gen_random_bytes(8), 'hex'),
  invite_enabled boolean not null default true,
  invite_expires_at timestamptz,
  settings jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  archived_at timestamptz
);
comment on table public.pools is
  'One row per pool. Pool #1 (id 00000000-0000-4000-8000-000000000001) is the original Baggers pool. settings is room for a rule-set reference (Mookie''s Pool work is on hold).';

create table public.pool_memberships (
  pool_id uuid not null references public.pools (id) on delete cascade,
  profile_id uuid not null references public.profiles (id) on delete cascade,
  role text not null default 'member' check (role in ('commissioner', 'member')),
  status text not null default 'active' check (status in ('invited', 'active', 'inactive', 'removed')),
  invited_by uuid references public.profiles (id),
  joined_at timestamptz,
  created_at timestamptz not null default now(),
  primary key (pool_id, profile_id)
);
create index pool_memberships_profile_idx on public.pool_memberships (profile_id, status);

create table public.pool_tournaments (
  pool_id uuid not null references public.pools (id) on delete cascade,
  tournament_id uuid not null references public.tournaments (id) on delete cascade,
  counts boolean not null default true,
  picks_locked boolean not null default false,
  pick_deadline timestamptz,
  note text,
  primary key (pool_id, tournament_id)
);
comment on column public.pool_tournaments.pick_deadline is
  'Null means use tournaments.pick_deadline. A pool is also locked when tournaments.picks_locked is true.';

-- Seed pool #1 ------------------------------------------------------------------
insert into public.pools (id, name, slug, season, pool_type, status, owner_id)
select '00000000-0000-4000-8000-000000000001', 'Baggers', 'baggers', 2026, 'season', 'active', p.id
from public.profiles p
where p.is_platform_admin;

insert into public.pool_memberships (pool_id, profile_id, role, status, joined_at, created_at)
select '00000000-0000-4000-8000-000000000001', p.id,
       case when p.is_platform_admin then 'commissioner' else 'member' end,
       case when coalesce(p.is_active, true) then 'active' else 'inactive' end,
       p.created_at, p.created_at
from public.profiles p
where 'main' = any (coalesce(p.pools, array[]::text[]))
   or p.is_platform_admin
   or p.id in (select distinct bagger_id from public.picks);

insert into public.pool_tournaments (pool_id, tournament_id, counts, picks_locked)
select '00000000-0000-4000-8000-000000000001', t.id, coalesce(t.is_pool_event, true), false
from public.tournaments t;

-- 3. pool_id on picks, posts, audit log -----------------------------------------
alter table public.picks add column pool_id uuid references public.pools (id);
update public.picks set pool_id = '00000000-0000-4000-8000-000000000001';
alter table public.picks alter column pool_id set not null;
-- Season rules were global per person (a golfer once per season, one pick per week).
-- They become per pool. no_repeat_golfer is the live case-insensitive version.
drop index if exists public.no_repeat_golfer;
alter table public.picks
  drop constraint if exists picks_bagger_id_tournament_id_key,
  drop constraint if exists unique_bagger_golfer_season;
create unique index picks_pool_bagger_golfer_ci_key
  on public.picks (pool_id, bagger_id, lower(golfer_name));
alter table public.picks
  add constraint picks_pool_bagger_tournament_key unique (pool_id, bagger_id, tournament_id),
  add constraint picks_pool_bagger_golfer_key unique (pool_id, bagger_id, golfer_name),
  add constraint picks_membership_fkey foreign key (pool_id, bagger_id)
    references public.pool_memberships (pool_id, profile_id) on delete restrict;
create index picks_pool_tournament_idx on public.picks (pool_id, tournament_id);

alter table public.posts add column pool_id uuid references public.pools (id);
update public.posts set pool_id = '00000000-0000-4000-8000-000000000001';
alter table public.posts alter column pool_id set not null;
create index posts_pool_created_idx on public.posts (pool_id, created_at desc);

alter table public.pick_audit_log
  add column pool_id uuid references public.pools (id),
  add column reason text;
alter table public.pick_audit_log
  add constraint pick_audit_log_pool_chk check (table_name <> 'picks' or pool_id is not null) not valid;
create index pick_audit_log_pool_idx on public.pick_audit_log (pool_id, created_at desc);

-- 4. Helper functions (private) --------------------------------------------------
create or replace function private.my_profile_id()
returns uuid language sql stable security definer set search_path = '' as $$
  select p.id from public.profiles p where p.auth_user_id = auth.uid() limit 1;
$$;

create or replace function private.is_platform_admin()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.profiles p
    where p.auth_user_id = auth.uid() and p.is_platform_admin
  );
$$;

-- Old name, new meaning. Mookie's Pool policies and guards keep calling it.
create or replace function private.is_admin()
returns boolean language sql stable security definer set search_path = '' as $$
  select private.is_platform_admin();
$$;

create or replace function private.bagger_id_for_session()
returns uuid language sql stable security definer set search_path = '' as $$
  select private.my_profile_id();
$$;

create or replace function private.is_pool_member(p_pool uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.pool_memberships m
    where m.pool_id = p_pool and m.profile_id = private.my_profile_id()
      and m.status in ('active', 'inactive')
  );
$$;

create or replace function private.is_active_pool_member(p_pool uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.pool_memberships m
    where m.pool_id = p_pool and m.profile_id = private.my_profile_id() and m.status = 'active'
  );
$$;

create or replace function private.is_pool_commissioner(p_pool uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.pool_memberships m
    where m.pool_id = p_pool and m.profile_id = private.my_profile_id()
      and m.role = 'commissioner' and m.status = 'active'
  );
$$;

create or replace function private.can_manage_pool(p_pool uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select private.is_platform_admin() or private.is_pool_commissioner(p_pool);
$$;

-- Can the signed-in person see a pool row (member, invitee, or admin)?
create or replace function private.can_see_pool(p_pool uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select private.is_platform_admin() or exists (
    select 1 from public.pool_memberships m
    where m.pool_id = p_pool and m.profile_id = private.my_profile_id()
      and m.status in ('invited', 'active', 'inactive')
  );
$$;

-- Does the signed-in person share an active/inactive pool with this profile
-- (commissioners also see people they invited)?
create or replace function private.shares_pool_with(p_profile uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select p_profile = private.my_profile_id()
    or private.is_platform_admin()
    or exists (
      select 1
      from public.pool_memberships me
      join public.pool_memberships them on them.pool_id = me.pool_id
      where me.profile_id = private.my_profile_id()
        and me.status in ('active', 'inactive')
        and them.profile_id = p_profile
        and (them.status in ('active', 'inactive') or me.role = 'commissioner')
    );
$$;

-- Email is visible to the person, the platform admin, and a commissioner of
-- any pool the person belongs to. Birth date, GHIN and equipment stay
-- person + platform admin only.
create or replace function private.can_see_profile_email(p_profile uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select p_profile = private.my_profile_id()
    or private.is_platform_admin()
    or exists (
      select 1
      from public.pool_memberships me
      join public.pool_memberships them on them.pool_id = me.pool_id
      where me.profile_id = private.my_profile_id()
        and me.role = 'commissioner' and me.status = 'active'
        and them.profile_id = p_profile
    );
$$;

create or replace function private.can_see_profile_private(p_profile uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select p_profile = private.my_profile_id() or private.is_platform_admin();
$$;

-- True only inside the sign-in/invite RPCs below, which set it for their own transaction.
create or replace function private.in_rpc()
returns boolean language sql stable set search_path = '' as $$
  select coalesce(current_setting('private.rpc', true), '') = 'on';
$$;

-- Pool-aware pick window. The old one-argument version stays for Mookie's Pool.
create or replace function private.picks_are_open(p_pool uuid, p_tournament uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
    from public.tournaments t
    left join public.pool_tournaments pt
      on pt.pool_id = p_pool and pt.tournament_id = t.id
    where t.id = p_tournament
      and coalesce(t.picks_locked, false) = false
      and coalesce(pt.picks_locked, false) = false
      and (coalesce(pt.pick_deadline, t.pick_deadline) is null
           or coalesce(pt.pick_deadline, t.pick_deadline) > now())
  );
$$;

do $$
declare f text;
begin
  foreach f in array array[
    'private.my_profile_id()', 'private.is_platform_admin()', 'private.is_admin()',
    'private.bagger_id_for_session()', 'private.is_pool_member(uuid)',
    'private.is_active_pool_member(uuid)', 'private.is_pool_commissioner(uuid)',
    'private.can_manage_pool(uuid)', 'private.can_see_pool(uuid)',
    'private.shares_pool_with(uuid)', 'private.can_see_profile_email(uuid)',
    'private.can_see_profile_private(uuid)', 'private.picks_are_open(uuid, uuid)', 'private.in_rpc()'
  ] loop
    execute format('revoke all on function %s from public', f);
    execute format('grant execute on function %s to anon, authenticated, service_role', f);
  end loop;
end $$;

-- 5. Guards and audit -------------------------------------------------------------
create or replace function private.guard_profiles_write()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if private.is_trusted_writer() or private.is_platform_admin() or private.in_rpc() then
    return new;
  end if;
  if tg_op = 'INSERT' then
    raise exception 'profiles are created at sign-in or by an admin';
  end if;
  if new.id is distinct from old.id then
    raise exception 'profile id cannot be changed';
  end if;
  if new.is_platform_admin is distinct from old.is_platform_admin
     or new.can_create_pools is distinct from old.can_create_pools
     or new.auth_user_id is distinct from old.auth_user_id
     or new.created_at is distinct from old.created_at
     or new.is_active is distinct from old.is_active
     or new.pools is distinct from old.pools then
    raise exception 'only an admin can change account or membership fields';
  end if;
  if new.id = private.my_profile_id() then
    if new.email is distinct from old.email then
      raise exception 'email follows your sign-in email; change it in account settings';
    end if;
    return new;
  end if;
  -- Teammates in the same pool may change each other's avatar and nothing else.
  if (to_jsonb(new) - 'avatar_url') is distinct from (to_jsonb(old) - 'avatar_url') then
    raise exception 'you can only edit your own profile';
  end if;
  return new;
end;
$$;

drop trigger if exists profiles_guard_write on public.profiles;
create trigger profiles_guard_write
  before insert or update on public.profiles
  for each row execute function private.guard_profiles_write();
drop function if exists private.guard_baggers_write();

create or replace function private.guard_picks_write()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_pool uuid := coalesce(new.pool_id, old.pool_id);
begin
  if private.is_trusted_writer() or private.can_manage_pool(v_pool) then
    if tg_op = 'UPDATE' and new.pool_id is distinct from old.pool_id then
      raise exception 'a pick cannot move to another pool';
    end if;
    return new;
  end if;

  if tg_op = 'INSERT' then
    if new.bagger_id is distinct from private.my_profile_id() then
      raise exception 'you can only create your own pick';
    end if;
    if not private.is_active_pool_member(new.pool_id) then
      raise exception 'you are not an active member of this pool';
    end if;
    if not private.picks_are_open(new.pool_id, new.tournament_id) then
      raise exception 'picks are closed for this tournament';
    end if;
    new.earnings := 0;
    new.finish_position := null;
    return new;
  end if;

  if old.bagger_id is distinct from private.my_profile_id()
     or new.bagger_id is distinct from old.bagger_id
     or new.pool_id is distinct from old.pool_id
     or new.tournament_id is distinct from old.tournament_id then
    raise exception 'you can only change your own pick';
  end if;
  if not private.picks_are_open(old.pool_id, old.tournament_id) then
    raise exception 'picks are closed for this tournament';
  end if;
  new.earnings := old.earnings;
  new.finish_position := old.finish_position;
  new.submitted_at := old.submitted_at;
  return new;
end;
$$;

create or replace function private.audit_pick_override()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  old_row jsonb; new_row jsonb; row_data jsonb;
  subject uuid; tournament uuid; own_subject uuid; v_pool uuid;
  can_override boolean; is_override boolean; is_open boolean;
begin
  if tg_op <> 'INSERT' then old_row := to_jsonb(old); end if;
  if tg_op <> 'DELETE' then new_row := to_jsonb(new); end if;
  row_data := coalesce(new_row, old_row);
  tournament := nullif(row_data ->> 'tournament_id', '')::uuid;
  v_pool := nullif(row_data ->> 'pool_id', '')::uuid;

  if tg_table_name = 'picks' then
    subject := nullif(row_data ->> 'bagger_id', '')::uuid;
    own_subject := private.my_profile_id();
    can_override := private.can_manage_pool(v_pool);
    is_open := private.picks_are_open(v_pool, tournament);
  else
    subject := nullif(row_data ->> 'member_id', '')::uuid;
    own_subject := private.contest_member_id_for_session();
    can_override := private.is_admin();
    is_open := private.picks_are_open(tournament);
  end if;

  is_override := can_override
    and not private.is_trusted_writer()
    and (not is_open or subject is distinct from own_subject);

  if is_override then
    insert into public.pick_audit_log (
      actor_id, actor_email, action, table_name, row_id, subject_id,
      tournament_id, old_value, new_value, pool_id
    ) values (
      auth.uid(), nullif(private.jwt_email(), ''), lower(tg_op), tg_table_name,
      nullif(row_data ->> 'id', '')::uuid, subject, tournament,
      old_row, new_row, v_pool
    );
  end if;

  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;

-- Last commissioner cannot be removed or demoted (platform admin can still fix it by SQL).
create or replace function private.guard_membership_commissioner()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  losing boolean;
begin
  if old.role = 'commissioner' and old.status = 'active' then
    losing := tg_op = 'DELETE' or new.role <> 'commissioner' or new.status <> 'active';
    if losing
       and not exists (
         select 1 from public.pool_memberships m
         where m.pool_id = old.pool_id and m.profile_id <> old.profile_id
           and m.role = 'commissioner' and m.status = 'active')
       and exists (select 1 from public.pools p where p.id = old.pool_id and p.status <> 'archived') then
      raise exception 'a pool needs at least one active commissioner';
    end if;
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;
drop trigger if exists pool_memberships_guard_commissioner on public.pool_memberships;
create trigger pool_memberships_guard_commissioner
  before update or delete on public.pool_memberships
  for each row execute function private.guard_membership_commissioner();

-- A commissioner may move a pool's deadline, but not past the tournament's opening day
-- (until first_tee_at exists: start_date + 1 day, New York time). Stops "reopen" after play starts.
create or replace function private.guard_pool_tournaments_write()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_start date;
begin
  if private.is_trusted_writer() or private.is_platform_admin() then
    return new;
  end if;
  if tg_op = 'UPDATE' and (new.pool_id is distinct from old.pool_id or new.tournament_id is distinct from old.tournament_id) then
    raise exception 'pool and tournament cannot change';
  end if;
  if new.pick_deadline is not null then
    select t.start_date into v_start from public.tournaments t where t.id = new.tournament_id;
    if v_start is not null
       and new.pick_deadline > ((v_start::timestamp + interval '1 day') at time zone 'America/New_York') then
      raise exception 'a pick deadline cannot be later than the first day of the tournament';
    end if;
  end if;
  return new;
end;
$$;
revoke all on function private.guard_pool_tournaments_write() from public;
grant execute on function private.guard_pool_tournaments_write() to anon, authenticated, service_role;
drop trigger if exists pool_tournaments_guard_write on public.pool_tournaments;
create trigger pool_tournaments_guard_write
  before insert or update on public.pool_tournaments
  for each row execute function private.guard_pool_tournaments_write();

alter table public.profiles enable trigger user;
alter table public.picks enable trigger user;

revoke all on function private.guard_profiles_write() from public;
revoke all on function private.guard_picks_write() from public;
revoke all on function private.audit_pick_override() from public;
revoke all on function private.guard_membership_commissioner() from public;
grant execute on function private.guard_profiles_write() to anon, authenticated, service_role;
grant execute on function private.guard_picks_write() to anon, authenticated, service_role;
grant execute on function private.audit_pick_override() to anon, authenticated, service_role;
grant execute on function private.guard_membership_commissioner() to anon, authenticated, service_role;

-- 6. Row level security -----------------------------------------------------------
alter table public.pools enable row level security;
alter table public.pool_memberships enable row level security;
alter table public.pool_tournaments enable row level security;

-- New tables: Supabase default privileges grant everything to anon/authenticated. Undo that.
revoke all on table public.pools, public.pool_memberships, public.pool_tournaments
  from public, anon, authenticated;
grant select on public.pool_memberships to authenticated;
-- invite_code is not readable by members; commissioners get it through v_my_pools.
grant select (id, name, slug, season, pool_type, status, owner_id, invite_enabled,
              invite_expires_at, settings, created_at, archived_at)
  on public.pools to authenticated;
grant select, insert, update on public.pool_tournaments to authenticated;

create policy pools_select on public.pools
  for select to authenticated
  using ((select private.can_see_pool(id)));

create policy pool_memberships_select on public.pool_memberships
  for select to authenticated
  using (
    (select private.is_platform_admin())
    or profile_id = (select private.my_profile_id())
    or (select private.is_pool_member(pool_id))
  );

create policy pool_tournaments_select on public.pool_tournaments
  for select to authenticated
  using ((select private.can_see_pool(pool_id)));
create policy pool_tournaments_insert on public.pool_tournaments
  for insert to authenticated
  with check ((select private.can_manage_pool(pool_id)));
create policy pool_tournaments_update on public.pool_tournaments
  for update to authenticated
  using ((select private.can_manage_pool(pool_id)))
  with check ((select private.can_manage_pool(pool_id)));

-- profiles: rows for people you share a pool with (+ yourself, + platform admin)
drop policy if exists baggers_select on public.profiles;
drop policy if exists baggers_update_member on public.profiles;
drop policy if exists baggers_admin_all on public.profiles;
create policy profiles_select on public.profiles
  for select to authenticated
  using ((select private.shares_pool_with(id)));
create policy profiles_update on public.profiles
  for update to authenticated
  using ((select private.shares_pool_with(id)))
  with check ((select private.shares_pool_with(id)));
create policy profiles_admin_all on public.profiles
  for all to authenticated
  using ((select private.is_platform_admin()))
  with check ((select private.is_platform_admin()));

revoke all on table public.profiles from anon;
revoke insert, delete on table public.profiles from authenticated;

-- picks: scoped to the pool
drop policy if exists picks_select on public.picks;
drop policy if exists picks_insert_own on public.picks;
drop policy if exists picks_update_own on public.picks;
drop policy if exists picks_admin_all on public.picks;
create policy picks_select on public.picks
  for select to authenticated
  using ((select private.is_platform_admin()) or (select private.is_pool_member(pool_id)));
create policy picks_insert_own on public.picks
  for insert to authenticated
  with check (
    bagger_id = (select private.my_profile_id())
    and (select private.is_active_pool_member(pool_id))
    and (select private.picks_are_open(pool_id, tournament_id))
    and coalesce(earnings, 0) = 0
    and finish_position is null
  );
create policy picks_update_own on public.picks
  for update to authenticated
  using (
    bagger_id = (select private.my_profile_id())
    and (select private.is_active_pool_member(pool_id))
    and (select private.picks_are_open(pool_id, tournament_id))
  )
  with check (
    bagger_id = (select private.my_profile_id())
    and (select private.is_active_pool_member(pool_id))
    and (select private.picks_are_open(pool_id, tournament_id))
  );
create policy picks_manage on public.picks
  for all to authenticated
  using ((select private.can_manage_pool(pool_id)))
  with check ((select private.can_manage_pool(pool_id)));
revoke all on table public.picks from anon;

-- posts: the board belongs to the pool
drop policy if exists "authenticated users can delete posts" on public.posts;
drop policy if exists "authenticated users can insert posts" on public.posts;
drop policy if exists "authenticated users can read posts" on public.posts;
drop policy if exists "authenticated users can update posts" on public.posts;
create policy posts_select on public.posts
  for select to authenticated
  using ((select private.is_platform_admin()) or (select private.is_pool_member(pool_id)));
create policy posts_insert on public.posts
  for insert to authenticated
  with check ((select private.is_active_pool_member(pool_id)));
create policy posts_update on public.posts
  for update to authenticated
  using ((select private.is_pool_member(pool_id)))
  with check ((select private.is_pool_member(pool_id)));
create policy posts_delete on public.posts
  for delete to authenticated
  using (
    (select private.can_manage_pool(pool_id))
    or bagger_name = (select p.name from public.profiles p where p.id = (select private.my_profile_id()))
  );

-- audit log: the pool's commissioner and the platform admin
drop policy if exists pick_audit_log_admin_select on public.pick_audit_log;
create policy pick_audit_log_select on public.pick_audit_log
  for select to authenticated
  using (
    (select private.is_platform_admin())
    or (pool_id is not null and (select private.is_pool_commissioner(pool_id)))
  );

-- 7. Safe views and the screens' read models ----------------------------------------
drop view if exists public.baggers_safe;
create or replace view public.profiles_safe
with (security_barrier = true, security_invoker = false) as
select
  p.id, p.name, p.username, p.avatar_url, p.is_active, p.created_at,
  case when private.can_see_profile_email(p.id) then p.email end as email,
  case when private.can_see_profile_private(p.id) then p.dob end as dob,
  case when private.can_see_profile_private(p.id) then p.ghin_number end as ghin_number,
  case when private.can_see_profile_private(p.id) then p.driver end as driver,
  case when private.can_see_profile_private(p.id) then p.fairway_wood end as fairway_wood,
  case when private.can_see_profile_private(p.id) then p.irons end as irons,
  case when private.can_see_profile_private(p.id) then p.putter end as putter,
  case when private.can_see_profile_private(p.id) then p.golf_ball end as golf_ball,
  case when private.can_see_profile_private(p.id) then p.shirt_brands end as shirt_brands,
  case when private.can_see_profile_private(p.id) then p.pant_brands end as pant_brands,
  case when private.can_see_profile_private(p.id) then p.shoe_brands end as shoe_brands,
  case when private.can_see_profile_private(p.id) then p.weather_gear_brands end as weather_gear_brands,
  case when private.can_see_profile_private(p.id) then p.custom_shirt end as custom_shirt,
  case when private.can_see_profile_private(p.id) then p.custom_pant end as custom_pant,
  case when private.can_see_profile_private(p.id) then p.custom_shoe end as custom_shoe,
  case when private.can_see_profile_private(p.id) then p.custom_weather end as custom_weather
from public.profiles p
where private.shares_pool_with(p.id);

-- The signed-in person's own row, including flags the table grants hide.
create or replace view public.my_profile
with (security_barrier = true, security_invoker = false) as
select p.id, p.name, p.username, p.avatar_url, p.email, p.is_platform_admin, p.can_create_pools, p.created_at
from public.profiles p
where p.id = private.my_profile_id();

create or replace view public.v_my_pools
with (security_barrier = true, security_invoker = false) as
select
  pl.id as pool_id, pl.name, pl.slug, pl.season, pl.pool_type, pl.status as pool_status,
  m.role, m.status as membership_status,
  case when m.role = 'commissioner' and m.status = 'active' then pl.invite_code end as invite_code,
  pl.invite_enabled
from public.pool_memberships m
join public.pools pl on pl.id = m.pool_id
where m.profile_id = private.my_profile_id()
  and m.status in ('invited', 'active', 'inactive');

create or replace view public.v_pool_events
with (security_invoker = true) as
select
  pt.pool_id, t.id as tournament_id, t.week_number, t.name, t.course, t.purse,
  t.start_date, t.end_date, pt.counts,
  coalesce(pt.pick_deadline, t.pick_deadline) as pick_deadline,
  (coalesce(t.picks_locked, false) or pt.picks_locked) as locked,
  private.picks_are_open(pt.pool_id, t.id) as is_open
from public.pool_tournaments pt
join public.tournaments t on t.id = pt.tournament_id;

create or replace view public.v_pool_season_leaderboard
with (security_invoker = true) as
select
  pk.pool_id, pk.bagger_id as profile_id, coalesce(pr.name, 'Former member') as name,
  count(*) as picks_made,
  coalesce(sum(pk.earnings), 0) as season_total,
  count(*) filter (where pk.finish_position = 1) as wins
from public.picks pk
left join public.profiles pr on pr.id = pk.bagger_id
group by pk.pool_id, pk.bagger_id, pr.name;

revoke all on table public.profiles_safe, public.my_profile, public.v_my_pools,
  public.v_pool_events, public.v_pool_season_leaderboard from public, anon, authenticated;
grant select on public.profiles_safe, public.my_profile, public.v_my_pools,
  public.v_pool_events, public.v_pool_season_leaderboard to authenticated;

-- The old directory view listed every row. Replaced by profiles_safe.
drop view if exists public.baggers_safe;

-- Hardening found while archiving: Supabase default privileges gave anon and authenticated
-- INSERT/UPDATE/DELETE on the *_safe views. They are auto-updatable views owned by postgres,
-- so those grants reach the base table past RLS. Reads only, please.
revoke insert, update, delete, truncate, trigger, references
  on table public.contest_members_safe from public, anon, authenticated;

-- 8. RPCs -----------------------------------------------------------------------------
-- All writes to pools and memberships go through these. Each checks the caller.
create or replace function public.claim_profile(p_name text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_email text; v_confirmed timestamptz; v_id uuid;
begin
  if v_uid is null then raise exception 'sign in first'; end if;
  perform set_config('private.rpc', 'on', true);
  select id into v_id from public.profiles where auth_user_id = v_uid;
  if v_id is not null then return v_id; end if;

  select u.email, u.email_confirmed_at into v_email, v_confirmed from auth.users u where u.id = v_uid;
  if v_email is null or v_confirmed is null then
    raise exception 'confirm your email address first';
  end if;

  update public.profiles
     set auth_user_id = v_uid
   where lower(email) = lower(v_email) and auth_user_id is null
   returning id into v_id;
  if v_id is not null then return v_id; end if;

  if exists (select 1 from public.profiles where lower(email) = lower(v_email)) then
    raise exception 'this email already belongs to another account';
  end if;

  insert into public.profiles (name, email, auth_user_id, pools)
  values (coalesce(nullif(btrim(p_name), ''), split_part(v_email, '@', 1)), lower(v_email), v_uid, array[]::text[])
  returning id into v_id;
  return v_id;
end;
$$;

create or replace function public.pool_preview(p_code text)
returns table (name text, season integer, commissioner text)
language sql stable security definer set search_path = '' as $$
  select pl.name, pl.season, o.name
  from public.pools pl
  join public.profiles o on o.id = pl.owner_id
  where pl.invite_code = lower(btrim(p_code))
    and pl.invite_enabled and pl.status <> 'archived'
    and (pl.invite_expires_at is null or pl.invite_expires_at > now());
$$;

create or replace function public.create_pool(p_name text, p_season integer)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  me public.profiles;
  v_id uuid := gen_random_uuid();
  v_slug text;
begin
  select * into me from public.profiles where id = private.my_profile_id();
  if me.id is null then raise exception 'sign in first'; end if;
  if not (me.is_platform_admin or me.can_create_pools) then
    raise exception 'ask the site admin to enable pool creation for your account';
  end if;
  if (select count(*) from public.pools where owner_id = me.id and status <> 'archived') >= 5
     and not me.is_platform_admin then
    raise exception 'pool limit reached';
  end if;
  v_slug := trim(both '-' from regexp_replace(lower(p_name), '[^a-z0-9]+', '-', 'g'));
  if char_length(v_slug) < 2 then v_slug := 'pool'; end if;
  v_slug := left(v_slug, 30) || '-' || p_season::text || '-' || substr(replace(v_id::text, '-', ''), 1, 4);

  insert into public.pools (id, name, slug, season, owner_id)
  values (v_id, btrim(p_name), v_slug, p_season, me.id);
  insert into public.pool_memberships (pool_id, profile_id, role, status, joined_at)
  values (v_id, me.id, 'commissioner', 'active', now());
  insert into public.pool_tournaments (pool_id, tournament_id, counts)
  select v_id, t.id, coalesce(t.is_pool_event, true)
  from public.tournaments t
  where extract(year from t.start_date) = p_season;
  return v_id;
end;
$$;

create or replace function public.join_pool(p_code text default null, p_pool_id uuid default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  me uuid := private.my_profile_id();
  pl public.pools;
  m public.pool_memberships;
begin
  if me is null then raise exception 'sign in first'; end if;
  if p_code is not null then
    select * into pl from public.pools
    where invite_code = lower(btrim(p_code)) and invite_enabled and status <> 'archived'
      and (invite_expires_at is null or invite_expires_at > now());
  elsif p_pool_id is not null then
    select pl2.* into pl from public.pools pl2
    join public.pool_memberships i on i.pool_id = pl2.id and i.profile_id = me and i.status = 'invited'
    where pl2.id = p_pool_id and pl2.status <> 'archived';
  end if;
  if pl.id is null then raise exception 'invite not valid'; end if;

  select * into m from public.pool_memberships where pool_id = pl.id and profile_id = me;
  if m.profile_id is null then
    insert into public.pool_memberships (pool_id, profile_id, role, status, joined_at)
    values (pl.id, me, 'member', 'active', now());
  elsif m.status = 'removed' and p_pool_id is null then
    raise exception 'ask the commissioner to add you back';
  elsif m.status in ('invited', 'inactive', 'removed') then
    update public.pool_memberships set status = 'active', joined_at = coalesce(joined_at, now())
    where pool_id = pl.id and profile_id = me;
  end if;
  return pl.id;
end;
$$;

create or replace function public.leave_pool(p_pool uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  update public.pool_memberships set status = 'removed'
  where pool_id = p_pool and profile_id = private.my_profile_id();
end;
$$;

create or replace function public.pool_add_member(p_pool uuid, p_email text, p_name text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_email text := lower(btrim(p_email));
  v_profile uuid;
begin
  if not private.can_manage_pool(p_pool) then raise exception 'commissioners only'; end if;
  perform set_config('private.rpc', 'on', true);
  if v_email is null or v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'enter a valid email'; end if;
  select id into v_profile from public.profiles where lower(email) = v_email;
  if v_profile is null then
    insert into public.profiles (name, email, pools)
    values (coalesce(nullif(btrim(p_name), ''), split_part(v_email, '@', 1)), v_email, array[]::text[])
    returning id into v_profile;
  end if;
  insert into public.pool_memberships (pool_id, profile_id, role, status, invited_by)
  values (p_pool, v_profile, 'member', 'invited', private.my_profile_id())
  on conflict (pool_id, profile_id) do update
    set status = case when public.pool_memberships.status = 'removed' then 'invited' else public.pool_memberships.status end;
  return v_profile;
end;
$$;

create or replace function public.pool_set_member(
  p_pool uuid, p_profile uuid, p_role text default null, p_status text default null)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not private.can_manage_pool(p_pool) then raise exception 'commissioners only'; end if;
  if p_role is not null and p_role not in ('commissioner', 'member') then raise exception 'bad role'; end if;
  if p_status is not null and p_status not in ('invited', 'active', 'inactive', 'removed') then raise exception 'bad status'; end if;
  update public.pool_memberships
     set role = coalesce(p_role, role), status = coalesce(p_status, status),
         joined_at = case when coalesce(p_status, status) = 'active' then coalesce(joined_at, now()) else joined_at end
   where pool_id = p_pool and profile_id = p_profile;
  if not found then raise exception 'not a member of this pool'; end if;
end;
$$;

create or replace function public.update_pool(
  p_pool uuid, p_name text default null, p_invite_enabled boolean default null,
  p_invite_expires_at timestamptz default null, p_status text default null,
  p_rotate_code boolean default false)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not private.can_manage_pool(p_pool) then raise exception 'commissioners only'; end if;
  if p_status is not null and p_status not in ('setup', 'active', 'archived') then raise exception 'bad status'; end if;
  update public.pools set
    name = coalesce(nullif(btrim(p_name), ''), name),
    invite_enabled = coalesce(p_invite_enabled, invite_enabled),
    invite_expires_at = coalesce(p_invite_expires_at, invite_expires_at),
    status = coalesce(p_status, status),
    archived_at = case when p_status = 'archived' then now() when p_status is not null then null else archived_at end,
    invite_code = case when p_rotate_code then encode(extensions.gen_random_bytes(8), 'hex') else invite_code end
  where id = p_pool;
end;
$$;

do $$
declare f text;
begin
  foreach f in array array[
    'public.claim_profile(text)', 'public.create_pool(text, integer)',
    'public.join_pool(text, uuid)', 'public.leave_pool(uuid)',
    'public.pool_add_member(uuid, text, text)', 'public.pool_set_member(uuid, uuid, text, text)',
    'public.update_pool(uuid, text, boolean, timestamptz, text, boolean)'
  ] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated, service_role', f);
  end loop;
end $$;
revoke all on function public.pool_preview(text) from public;
grant execute on function public.pool_preview(text) to anon, authenticated, service_role;

-- 9. Post-checks: nothing lost -----------------------------------------------------------
do $$
declare b record; now_val numeric;
begin
  for b in select * from private.multipool_baseline loop
    now_val := case b.metric
      when 'people' then (select count(*) from public.profiles)
      when 'picks' then (select count(*) from public.picks)
      when 'picks_earnings' then (select coalesce(sum(earnings), 0) from public.picks)
      when 'posts' then (select count(*) from public.posts)
      when 'tournaments' then (select count(*) from public.tournaments)
      when 'contest_members' then (select count(*) from public.contest_members)
      when 'contest_picks' then (select count(*) from public.contest_picks)
    end;
    if now_val is distinct from b.value then
      raise exception 'multipool: % changed from % to %', b.metric, b.value, now_val;
    end if;
  end loop;
  if exists (select 1 from public.picks pk where not exists (
      select 1 from public.pool_memberships m where m.pool_id = pk.pool_id and m.profile_id = pk.bagger_id)) then
    raise exception 'multipool: a pick has no membership';
  end if;
end $$;
