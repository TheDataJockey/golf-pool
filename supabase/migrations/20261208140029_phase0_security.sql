-- Phase 0 security.
--
-- Admin authority is private.is_admin(), which reads the auth JWT email.
-- The only admin is kjbialek@gmail.com. The same address is ADMIN_EMAIL
-- in src/lib/constants.js; the browser check only hides tabs.
--
-- Safe to re-run. Does not delete pick, member, or tournament rows.
-- Apply with `supabase db push`, or run this file once in the SQL editor.
-- Do not apply it twice in two different ways without recording it in
-- supabase_migrations.schema_migrations, or a later push will run it again
-- (that second run is also safe).

create schema if not exists private;

revoke all on schema private from public;
grant usage on schema private to anon, authenticated, service_role;

-- JWT email is the GoTrue email claim, not user-editable user_metadata.
create or replace function private.jwt_email()
returns text
language sql
stable
security invoker
set search_path = ''
as $$
  select lower(coalesce(auth.jwt() ->> 'email', ''));
$$;

create or replace function private.is_admin()
returns boolean
language sql
stable
security invoker
set search_path = ''
as $$
  select private.jwt_email() = 'kjbialek@gmail.com';
$$;

-- Service-role edge functions (sync-earnings, get-live-positions) and the
-- SQL editor write picks after the deadline. Those writes are not member
-- actions and are not admin overrides. A signed-in member always has a
-- JWT role, so a leftover postgres session cannot be treated as trusted
-- while that role is set.
create or replace function private.is_trusted_writer()
returns boolean
language sql
stable
security invoker
set search_path = ''
as $$
  select
    coalesce(auth.jwt() ->> 'role', '') = 'service_role'
    or (
      coalesce(auth.jwt() ->> 'role', '') = ''
      and session_user in ('postgres', 'supabase_admin')
    );
$$;

create or replace function private.can_see_pii(row_email text)
returns boolean
language sql
stable
security invoker
set search_path = ''
as $$
  select private.is_admin()
    or (
      row_email is not null
      and private.jwt_email() <> ''
      and lower(row_email) = private.jwt_email()
    );
$$;

create or replace function private.bagger_id_for_session()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select b.id
  from public.baggers b
  where b.email is not null
    and lower(b.email) = private.jwt_email()
  order by b.created_at
  limit 1;
$$;

create or replace function private.contest_member_id_for_session()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select c.id
  from public.contest_members c
  where c.email is not null
    and lower(c.email) = private.jwt_email()
  order by c.created_at
  limit 1;
$$;

-- Open when the commissioner has not locked the week and the deadline
-- has not passed. A null deadline stays open, matching the pick pages.
create or replace function private.picks_are_open(p_tournament_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.tournaments t
    where t.id = p_tournament_id
      and coalesce(t.picks_locked, false) = false
      and (t.pick_deadline is null or t.pick_deadline > now())
  );
$$;

revoke all on function private.jwt_email() from public;
revoke all on function private.is_admin() from public;
revoke all on function private.is_trusted_writer() from public;
revoke all on function private.can_see_pii(text) from public;
revoke all on function private.bagger_id_for_session() from public;
revoke all on function private.contest_member_id_for_session() from public;
revoke all on function private.picks_are_open(uuid) from public;

-- The safe views call can_see_pii() as the querying role. These functions
-- only compare the caller's own JWT; they do not list other people.
grant execute on function private.jwt_email() to anon, authenticated, service_role;
grant execute on function private.is_admin() to anon, authenticated, service_role;
grant execute on function private.can_see_pii(text) to anon, authenticated, service_role;
grant execute on function private.bagger_id_for_session() to authenticated;
grant execute on function private.contest_member_id_for_session() to authenticated;
grant execute on function private.picks_are_open(uuid) to authenticated;

create index if not exists baggers_email_lower_idx
  on public.baggers (lower(email));

create index if not exists contest_members_email_lower_idx
  on public.contest_members (lower(email));

create table if not exists public.pick_audit_log (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  actor_id uuid,
  actor_email text,
  action text not null,
  table_name text not null,
  row_id uuid,
  subject_id uuid,
  tournament_id uuid,
  old_value jsonb,
  new_value jsonb,
  constraint pick_audit_log_action_chk
    check (action in ('insert', 'update', 'delete')),
  constraint pick_audit_log_table_chk
    check (table_name in ('picks', 'contest_picks'))
);

create index if not exists pick_audit_log_created_at_idx
  on public.pick_audit_log (created_at desc);

comment on table public.pick_audit_log is
  'Admin inserts, updates, and deletes of picks. Members writing their own pick before the deadline are not logged.';

alter table public.pick_audit_log enable row level security;

revoke all on table public.pick_audit_log from public, anon, authenticated;
grant select on table public.pick_audit_log to authenticated;

drop policy if exists pick_audit_log_admin_select on public.pick_audit_log;
create policy pick_audit_log_admin_select
  on public.pick_audit_log
  for select
  to authenticated
  using ((select private.is_admin()));

-- Directory reads. security_invoker stays off so the view owner can read
-- columns that anon and authenticated are not granted. The CASE expressions
-- are what hide email, dob, GHIN, and profile equipment.
drop view if exists public.baggers_safe;
create view public.baggers_safe
with (security_barrier = true, security_invoker = false) as
select
  b.id,
  b.name,
  b.username,
  b.avatar_url,
  b.pools,
  b.is_active,
  b.created_at,
  case when private.can_see_pii(b.email) then b.email else null end as email,
  case when private.can_see_pii(b.email) then b.dob else null end as dob,
  case when private.can_see_pii(b.email) then b.ghin_number else null end as ghin_number,
  case when private.can_see_pii(b.email) then b.driver else null end as driver,
  case when private.can_see_pii(b.email) then b.fairway_wood else null end as fairway_wood,
  case when private.can_see_pii(b.email) then b.irons else null end as irons,
  case when private.can_see_pii(b.email) then b.putter else null end as putter,
  case when private.can_see_pii(b.email) then b.golf_ball else null end as golf_ball,
  case when private.can_see_pii(b.email) then b.shirt_brands else null end as shirt_brands,
  case when private.can_see_pii(b.email) then b.pant_brands else null end as pant_brands,
  case when private.can_see_pii(b.email) then b.shoe_brands else null end as shoe_brands,
  case when private.can_see_pii(b.email) then b.weather_gear_brands else null end as weather_gear_brands,
  case when private.can_see_pii(b.email) then b.custom_shirt else null end as custom_shirt,
  case when private.can_see_pii(b.email) then b.custom_pant else null end as custom_pant,
  case when private.can_see_pii(b.email) then b.custom_shoe else null end as custom_shoe,
  case when private.can_see_pii(b.email) then b.custom_weather else null end as custom_weather
from public.baggers b;

drop view if exists public.contest_members_safe;
create view public.contest_members_safe
with (security_barrier = true, security_invoker = false) as
select
  c.id,
  c.name,
  c.username,
  c.avatar_url,
  c.bagger_id,
  c.pools,
  c.is_active,
  c.created_at,
  case when private.can_see_pii(c.email) then c.email else null end as email,
  case when private.can_see_pii(c.email) then c.dob else null end as dob,
  case when private.can_see_pii(c.email) then c.ghin_number else null end as ghin_number,
  case when private.can_see_pii(c.email) then c.driver else null end as driver,
  case when private.can_see_pii(c.email) then c.fairway_wood else null end as fairway_wood,
  case when private.can_see_pii(c.email) then c.irons else null end as irons,
  case when private.can_see_pii(c.email) then c.putter else null end as putter,
  case when private.can_see_pii(c.email) then c.golf_ball else null end as golf_ball,
  case when private.can_see_pii(c.email) then c.shirt_brands else null end as shirt_brands,
  case when private.can_see_pii(c.email) then c.pant_brands else null end as pant_brands,
  case when private.can_see_pii(c.email) then c.shoe_brands else null end as shoe_brands,
  case when private.can_see_pii(c.email) then c.weather_gear_brands else null end as weather_gear_brands,
  case when private.can_see_pii(c.email) then c.custom_shirt else null end as custom_shirt,
  case when private.can_see_pii(c.email) then c.custom_pant else null end as custom_pant,
  case when private.can_see_pii(c.email) then c.custom_shoe else null end as custom_shoe,
  case when private.can_see_pii(c.email) then c.custom_weather else null end as custom_weather
from public.contest_members c;

revoke all on table public.baggers_safe from public;
revoke all on table public.contest_members_safe from public;
grant select on table public.baggers_safe to anon, authenticated;
grant select on table public.contest_members_safe to anon, authenticated;

comment on view public.baggers_safe is
  'Bagger directory. Email, date of birth, GHIN, and equipment are present only for the signed-in member and the admin.';
comment on view public.contest_members_safe is
  'Contest directory. Email, date of birth, GHIN, and equipment are present only for the signed-in member and the admin.';

-- Table-level SELECT would keep email visible. Replace it with column
-- grants that omit email, dob, and ghin_number. Profile screens read
-- baggers_safe / contest_members_safe instead of select(*).
revoke select on table public.baggers from anon, authenticated;
grant select (
  id, name, username, avatar_url, created_at, pools, is_active,
  driver, fairway_wood, irons, putter, golf_ball,
  shirt_brands, pant_brands, shoe_brands, weather_gear_brands,
  custom_shirt, custom_pant, custom_shoe, custom_weather
) on table public.baggers to authenticated;
grant select (id, name, username, avatar_url, pools, is_active)
  on table public.baggers to anon;

revoke select on table public.contest_members from anon, authenticated;
grant select (
  id, name, username, avatar_url, bagger_id, created_at, pools, is_active,
  driver, fairway_wood, irons, putter, golf_ball,
  shirt_brands, pant_brands, shoe_brands, weather_gear_brands,
  custom_shirt, custom_pant, custom_shoe, custom_weather
) on table public.contest_members to authenticated;
grant select (id, name, username, avatar_url, bagger_id, pools, is_active)
  on table public.contest_members to anon;

-- anon had table grants, including INSERT and UPDATE on picks, with no
-- row check. RLS already blocked some of those writes; the grants meant
-- a permissive policy was enough to open them. Take the grants away.
revoke insert, update, delete, truncate, trigger, references
  on table public.baggers from anon;
revoke insert, update, delete, truncate, trigger, references
  on table public.contest_members from anon;
revoke insert, update, delete, truncate, trigger, references
  on table public.picks from anon;
revoke insert, update, delete, truncate, trigger, references
  on table public.contest_picks from anon;
revoke insert, update, delete, truncate, trigger, references
  on table public.contest_scores from anon;
revoke insert, update, delete, truncate, trigger, references
  on table public.tournaments from anon;
revoke insert, update, delete, truncate, trigger, references
  on table public.weekly_field from anon;
revoke insert, update, delete, truncate, trigger, references
  on table public.posts from anon;
revoke all on table public.datagolf_raw from anon;
revoke all on table public.earnings_sync_log from anon;
revoke all on table public.field_refresh_log from anon;
revoke all on table public.tournament_results from anon;

revoke truncate, trigger, references on table public.baggers from authenticated;
revoke truncate, trigger, references on table public.contest_members from authenticated;
revoke truncate, trigger, references on table public.picks from authenticated;
revoke truncate, trigger, references on table public.contest_picks from authenticated;
revoke truncate, trigger, references on table public.contest_scores from authenticated;

alter table public.baggers enable row level security;
alter table public.contest_members enable row level security;
alter table public.picks enable row level security;
alter table public.contest_picks enable row level security;
alter table public.contest_scores enable row level security;
alter table public.tournaments enable row level security;

-- baggers ---------------------------------------------------------------
drop policy if exists "authenticated users can read baggers" on public.baggers;
drop policy if exists "authenticated users can update baggers" on public.baggers;
drop policy if exists "public read baggers" on public.baggers;
drop policy if exists baggers_select on public.baggers;
drop policy if exists baggers_update_member on public.baggers;
drop policy if exists baggers_admin_all on public.baggers;

create policy baggers_select
  on public.baggers
  for select
  to anon, authenticated
  using (true);

-- Row access is broad on purpose: the Members page can still change a
-- teammate's avatar. private.guard_baggers_update rejects every other
-- change unless the row is the caller's or the caller is the admin.
create policy baggers_update_member
  on public.baggers
  for update
  to authenticated
  using (true)
  with check (true);

create policy baggers_admin_all
  on public.baggers
  for all
  to authenticated
  using ((select private.is_admin()))
  with check ((select private.is_admin()));

-- contest_members -------------------------------------------------------
drop policy if exists "Public read contest_members" on public.contest_members;
drop policy if exists contest_members_select on public.contest_members;
drop policy if exists contest_members_update_own on public.contest_members;
drop policy if exists contest_members_admin_all on public.contest_members;

create policy contest_members_select
  on public.contest_members
  for select
  to anon, authenticated
  using (true);

create policy contest_members_update_own
  on public.contest_members
  for update
  to authenticated
  using (id = (select private.contest_member_id_for_session()))
  with check (id = (select private.contest_member_id_for_session()));

create policy contest_members_admin_all
  on public.contest_members
  for all
  to authenticated
  using ((select private.is_admin()))
  with check ((select private.is_admin()));

-- picks -----------------------------------------------------------------
drop policy if exists "Allow authenticated picks insert" on public.picks;
drop policy if exists "Allow authenticated picks update" on public.picks;
drop policy if exists "authenticated users can read picks" on public.picks;
drop policy if exists "public insert picks" on public.picks;
drop policy if exists "public read picks" on public.picks;
drop policy if exists "public update picks" on public.picks;
drop policy if exists picks_select on public.picks;
drop policy if exists picks_insert_own on public.picks;
drop policy if exists picks_update_own on public.picks;
drop policy if exists picks_admin_all on public.picks;

create policy picks_select
  on public.picks
  for select
  to anon, authenticated
  using (true);

create policy picks_insert_own
  on public.picks
  for insert
  to authenticated
  with check (
    bagger_id = (select private.bagger_id_for_session())
    and (select private.picks_are_open(tournament_id))
    and coalesce(earnings, 0) = 0
    and finish_position is null
  );

create policy picks_update_own
  on public.picks
  for update
  to authenticated
  using (
    bagger_id = (select private.bagger_id_for_session())
    and (select private.picks_are_open(tournament_id))
  )
  with check (
    bagger_id = (select private.bagger_id_for_session())
    and (select private.picks_are_open(tournament_id))
  );

create policy picks_admin_all
  on public.picks
  for all
  to authenticated
  using ((select private.is_admin()))
  with check ((select private.is_admin()));

-- contest_picks ---------------------------------------------------------
-- Verified live: anon had no insert, update, or delete policy. Any
-- signed-in user could insert or update any row, and nobody could delete.
drop policy if exists "Auth insert contest_picks" on public.contest_picks;
drop policy if exists "Auth update contest_picks" on public.contest_picks;
drop policy if exists "Public read contest_picks" on public.contest_picks;
drop policy if exists contest_picks_select on public.contest_picks;
drop policy if exists contest_picks_insert_own on public.contest_picks;
drop policy if exists contest_picks_update_own on public.contest_picks;
drop policy if exists contest_picks_delete_own on public.contest_picks;
drop policy if exists contest_picks_admin_all on public.contest_picks;

create policy contest_picks_select
  on public.contest_picks
  for select
  to anon, authenticated
  using (true);

create policy contest_picks_insert_own
  on public.contest_picks
  for insert
  to authenticated
  with check (
    member_id = (select private.contest_member_id_for_session())
    and (select private.picks_are_open(tournament_id))
  );

create policy contest_picks_update_own
  on public.contest_picks
  for update
  to authenticated
  using (
    member_id = (select private.contest_member_id_for_session())
    and (select private.picks_are_open(tournament_id))
  )
  with check (
    member_id = (select private.contest_member_id_for_session())
    and (select private.picks_are_open(tournament_id))
  );

create policy contest_picks_delete_own
  on public.contest_picks
  for delete
  to authenticated
  using (
    member_id = (select private.contest_member_id_for_session())
    and (select private.picks_are_open(tournament_id))
  );

create policy contest_picks_admin_all
  on public.contest_picks
  for all
  to authenticated
  using ((select private.is_admin()))
  with check ((select private.is_admin()));

-- contest_scores --------------------------------------------------------
-- The app does not write this table. Keep the public read. Writes are
-- admin-only; service-role jobs bypass RLS.
drop policy if exists "Auth update contest_scores" on public.contest_scores;
drop policy if exists "Auth upsert contest_scores" on public.contest_scores;
drop policy if exists contest_scores_admin_write on public.contest_scores;

create policy contest_scores_admin_write
  on public.contest_scores
  for all
  to authenticated
  using ((select private.is_admin()))
  with check ((select private.is_admin()));

-- triggers --------------------------------------------------------------
create or replace function private.guard_baggers_write()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if private.is_trusted_writer() or private.is_admin() then
    return new;
  end if;

  if tg_op = 'INSERT' then
    raise exception 'only an admin can add baggers';
  end if;

  if new.id is distinct from old.id then
    raise exception 'bagger id cannot be changed';
  end if;

  if new.id = private.bagger_id_for_session() then
    if new.is_active is distinct from old.is_active
       or new.pools is distinct from old.pools
       or new.created_at is distinct from old.created_at then
      raise exception 'only an admin can change membership';
    end if;
    return new;
  end if;

  if (to_jsonb(new) - 'avatar_url') is distinct from (to_jsonb(old) - 'avatar_url') then
    raise exception 'you can only edit your own profile';
  end if;

  return new;
end;
$$;

create or replace function private.guard_contest_members_write()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if private.is_trusted_writer() or private.is_admin() then
    return new;
  end if;

  if tg_op = 'INSERT' then
    raise exception 'only an admin can add contest members';
  end if;

  if new.id is distinct from old.id
     or new.id is distinct from private.contest_member_id_for_session() then
    raise exception 'you can only edit your own profile';
  end if;

  if new.is_active is distinct from old.is_active
     or new.pools is distinct from old.pools
     or new.bagger_id is distinct from old.bagger_id
     or new.created_at is distinct from old.created_at then
    raise exception 'only an admin can change membership';
  end if;

  return new;
end;
$$;

create or replace function private.guard_picks_write()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if private.is_trusted_writer() or private.is_admin() then
    return new;
  end if;

  if tg_op = 'INSERT' then
    if new.bagger_id is distinct from private.bagger_id_for_session() then
      raise exception 'you can only create your own pick';
    end if;
    if not private.picks_are_open(new.tournament_id) then
      raise exception 'picks are closed for this tournament';
    end if;
    new.earnings := 0;
    new.finish_position := null;
    return new;
  end if;

  if old.bagger_id is distinct from private.bagger_id_for_session()
     or new.bagger_id is distinct from old.bagger_id
     or new.tournament_id is distinct from old.tournament_id then
    raise exception 'you can only change your own pick';
  end if;
  if not private.picks_are_open(old.tournament_id) then
    raise exception 'picks are closed for this tournament';
  end if;

  new.earnings := old.earnings;
  new.finish_position := old.finish_position;
  new.submitted_at := old.submitted_at;
  return new;
end;
$$;

create or replace function private.guard_contest_picks_write()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  member_id uuid := private.contest_member_id_for_session();
begin
  if private.is_trusted_writer() or private.is_admin() then
    if tg_op = 'DELETE' then
      return old;
    end if;
    return new;
  end if;

  if tg_op = 'DELETE' then
    if old.member_id is distinct from member_id
       or not private.picks_are_open(old.tournament_id) then
      raise exception 'you can only delete your own contest picks before the deadline';
    end if;
    return old;
  end if;

  if tg_op = 'INSERT' then
    if new.member_id is distinct from member_id
       or not private.picks_are_open(new.tournament_id) then
      raise exception 'you can only add your own contest picks before the deadline';
    end if;
    return new;
  end if;

  if old.member_id is distinct from member_id
     or new.member_id is distinct from old.member_id
     or new.tournament_id is distinct from old.tournament_id
     or not private.picks_are_open(old.tournament_id) then
    raise exception 'you can only change your own contest picks before the deadline';
  end if;
  return new;
end;
$$;

create or replace function private.guard_tournaments_update()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if private.is_trusted_writer() or private.is_admin() then
    return new;
  end if;

  if (to_jsonb(new) - 'contest_scoring_method')
       is distinct from (to_jsonb(old) - 'contest_scoring_method') then
    raise exception 'only an admin can change tournament details';
  end if;

  if new.contest_scoring_method is not null
     and new.contest_scoring_method not in ('original', 'standard_bet') then
    raise exception 'unknown contest scoring method';
  end if;

  return new;
end;
$$;

create or replace function private.audit_pick_override()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  old_row jsonb;
  new_row jsonb;
  row_data jsonb;
  subject uuid;
  tournament uuid;
  own_subject uuid;
  is_override boolean;
begin
  if tg_op <> 'INSERT' then
    old_row := to_jsonb(old);
  end if;
  if tg_op <> 'DELETE' then
    new_row := to_jsonb(new);
  end if;
  row_data := coalesce(new_row, old_row);
  tournament := nullif(row_data ->> 'tournament_id', '')::uuid;

  if tg_table_name = 'picks' then
    subject := nullif(row_data ->> 'bagger_id', '')::uuid;
    own_subject := private.bagger_id_for_session();
  else
    subject := nullif(row_data ->> 'member_id', '')::uuid;
    own_subject := private.contest_member_id_for_session();
  end if;

  is_override := private.is_admin()
    and not private.is_trusted_writer()
    and (
      not private.picks_are_open(tournament)
      or subject is distinct from own_subject
    );

  if is_override then
    insert into public.pick_audit_log (
      actor_id,
      actor_email,
      action,
      table_name,
      row_id,
      subject_id,
      tournament_id,
      old_value,
      new_value
    ) values (
      auth.uid(),
      nullif(private.jwt_email(), ''),
      lower(tg_op),
      tg_table_name,
      nullif(row_data ->> 'id', '')::uuid,
      subject,
      tournament,
      old_row,
      new_row
    );
  end if;

  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

revoke all on function private.guard_baggers_write() from public;
revoke all on function private.guard_contest_members_write() from public;
revoke all on function private.guard_picks_write() from public;
revoke all on function private.guard_contest_picks_write() from public;
revoke all on function private.guard_tournaments_update() from public;
revoke all on function private.audit_pick_override() from public;

-- The signed-in role has to be allowed to fire these. They are not
-- Data API endpoints: private is not an exposed schema, and a trigger
-- function cannot be called as a normal RPC.
grant execute on function private.guard_baggers_write() to anon, authenticated, service_role;
grant execute on function private.guard_contest_members_write() to anon, authenticated, service_role;
grant execute on function private.guard_picks_write() to anon, authenticated, service_role;
grant execute on function private.guard_contest_picks_write() to anon, authenticated, service_role;
grant execute on function private.guard_tournaments_update() to anon, authenticated, service_role;
grant execute on function private.audit_pick_override() to anon, authenticated, service_role;

drop trigger if exists baggers_guard_write on public.baggers;
create trigger baggers_guard_write
  before insert or update on public.baggers
  for each row execute function private.guard_baggers_write();

drop trigger if exists contest_members_guard_write on public.contest_members;
create trigger contest_members_guard_write
  before insert or update on public.contest_members
  for each row execute function private.guard_contest_members_write();

drop trigger if exists picks_guard_write on public.picks;
create trigger picks_guard_write
  before insert or update on public.picks
  for each row execute function private.guard_picks_write();

drop trigger if exists picks_audit_override on public.picks;
create trigger picks_audit_override
  after insert or update or delete on public.picks
  for each row execute function private.audit_pick_override();

drop trigger if exists contest_picks_guard_write on public.contest_picks;
create trigger contest_picks_guard_write
  before insert or update or delete on public.contest_picks
  for each row execute function private.guard_contest_picks_write();

drop trigger if exists contest_picks_audit_override on public.contest_picks;
create trigger contest_picks_audit_override
  after insert or update or delete on public.contest_picks
  for each row execute function private.audit_pick_override();

drop trigger if exists tournaments_guard_update on public.tournaments;
create trigger tournaments_guard_update
  before update on public.tournaments
  for each row execute function private.guard_tournaments_update();
