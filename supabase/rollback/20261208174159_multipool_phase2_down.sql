-- DOWN for 20261208174159_multipool_phase2.sql. Returns structure to the post-Phase-0 state
-- (archive tag archive-pre-multipool-2026-12-08). Run only with Kyle's OK, and deploy the previous
-- app release (tag archive-pre-multipool-2026-12-08, deployment dpl_7Aaqi4xv3VVcvcwhw9jJwG8yZFWu) with it.
--
-- Pool #1's people, picks and posts are kept. Anything in other pools is NOT silently dropped:
-- the script stops and tells you to export and remove it first.
-- Old function bodies and policies below are the exact live definitions captured in the archive.

do $$
begin
  if exists (select 1 from public.picks where pool_id <> '00000000-0000-4000-8000-000000000001')
     or exists (select 1 from public.posts where pool_id <> '00000000-0000-4000-8000-000000000001') then
    raise exception 'down: picks or posts exist in other pools. Export them (see ROLLBACK.md) and delete them first.';
  end if;
  if exists (select 1 from public.pools where id <> '00000000-0000-4000-8000-000000000001') then
    raise exception 'down: other pools exist. Export and delete them first so nothing is dropped silently.';
  end if;
  if exists (select 1 from public.profiles where email is null) then
    raise exception 'down: profiles without an email exist; baggers.email was NOT NULL';
  end if;
end $$;

-- 1. Policies and views added by the migration
drop policy if exists profiles_select on public.profiles;
drop policy if exists profiles_update on public.profiles;
drop policy if exists profiles_admin_all on public.profiles;
drop policy if exists picks_select on public.picks;
drop policy if exists picks_insert_own on public.picks;
drop policy if exists picks_update_own on public.picks;
drop policy if exists picks_manage on public.picks;
drop policy if exists posts_select on public.posts;
drop policy if exists posts_insert on public.posts;
drop policy if exists posts_update on public.posts;
drop policy if exists posts_delete on public.posts;
drop policy if exists pick_audit_log_select on public.pick_audit_log;
drop view if exists public.v_pool_season_leaderboard;
drop view if exists public.v_pool_events;
drop view if exists public.v_my_pools;
drop view if exists public.my_profile;
drop view if exists public.profiles_safe;

-- 2. RPCs
drop function if exists public.claim_profile(text);
drop function if exists public.pool_preview(text);
drop function if exists public.create_pool(text, integer);
drop function if exists public.join_pool(text, uuid);
drop function if exists public.leave_pool(uuid);
drop function if exists public.pool_add_member(uuid, text, text);
drop function if exists public.pool_set_member(uuid, uuid, text, text);
drop function if exists public.update_pool(uuid, text, boolean, timestamptz, text, boolean);

-- 3. Triggers
drop trigger if exists pool_memberships_guard_commissioner on public.pool_memberships;
drop trigger if exists profiles_guard_write on public.profiles;
drop trigger if exists picks_guard_write on public.picks;
drop trigger if exists picks_audit_override on public.picks;
drop trigger if exists contest_picks_audit_override on public.contest_picks;

-- 4. Pool columns, constraints, tables
alter table public.pick_audit_log drop constraint if exists pick_audit_log_pool_chk;
alter table public.pick_audit_log drop column if exists pool_id, drop column if exists reason;
alter table public.posts drop column if exists pool_id;
alter table public.picks drop constraint if exists picks_membership_fkey;
alter table public.picks drop constraint if exists picks_pool_bagger_tournament_key;
alter table public.picks drop constraint if exists picks_pool_bagger_golfer_key;
drop index if exists public.picks_pool_bagger_golfer_ci_key;
alter table public.picks drop column if exists pool_id;
alter table public.picks
  add constraint picks_bagger_id_tournament_id_key unique (bagger_id, tournament_id),
  add constraint unique_bagger_golfer_season unique (bagger_id, golfer_name);
create unique index no_repeat_golfer on public.picks (bagger_id, lower(golfer_name));
drop table if exists public.pool_tournaments;
drop table if exists public.pool_memberships;
drop table if exists public.pools;

-- 5. profiles back to baggers
drop index if exists public.profiles_email_ci_key;
alter table public.profiles
  drop column if exists auth_user_id,
  drop column if exists is_platform_admin,
  drop column if exists can_create_pools,
  alter column email set not null;
alter table public.profiles rename to baggers;
alter index if exists public.profiles_pkey rename to baggers_pkey;
alter index if exists public.profiles_email_key rename to baggers_email_key;
alter index if exists public.profiles_email_lower_idx rename to baggers_email_lower_idx;

-- 6. Old functions (exact live definitions)
drop function if exists private.guard_profiles_write();
drop function if exists private.guard_membership_commissioner();
drop function if exists private.guard_pool_tournaments_write();
CREATE OR REPLACE FUNCTION private.is_admin()
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select private.jwt_email() = 'kjbialek@gmail.com';
$function$;

CREATE OR REPLACE FUNCTION private.bagger_id_for_session()
 RETURNS uuid
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select b.id
  from public.baggers b
  where b.email is not null
    and lower(b.email) = private.jwt_email()
  order by b.created_at
  limit 1;
$function$;

CREATE OR REPLACE FUNCTION private.guard_baggers_write()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
$function$;

CREATE OR REPLACE FUNCTION private.guard_picks_write()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
$function$;

CREATE OR REPLACE FUNCTION private.audit_pick_override()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
$function$;

drop function if exists private.picks_are_open(uuid, uuid);
drop function if exists private.in_rpc();
drop function if exists private.can_see_profile_private(uuid);
drop function if exists private.can_see_profile_email(uuid);
drop function if exists private.shares_pool_with(uuid);
drop function if exists private.can_see_pool(uuid);
drop function if exists private.can_manage_pool(uuid);
drop function if exists private.is_pool_commissioner(uuid);
drop function if exists private.is_active_pool_member(uuid);
drop function if exists private.is_pool_member(uuid);
drop function if exists private.is_platform_admin();
drop function if exists private.my_profile_id();
drop table if exists private.multipool_baseline;

create trigger baggers_guard_write before insert or update on public.baggers
  for each row execute function private.guard_baggers_write();
create trigger picks_guard_write before insert or update on public.picks
  for each row execute function private.guard_picks_write();
create trigger picks_audit_override after insert or update or delete on public.picks
  for each row execute function private.audit_pick_override();
create trigger contest_picks_audit_override after insert or update or delete on public.contest_picks
  for each row execute function private.audit_pick_override();

-- 7. Old policies (exact live definitions)
create policy "baggers_admin_all" on public.baggers as permissive for all to authenticated using (( SELECT private.is_admin() AS is_admin)) with check (( SELECT private.is_admin() AS is_admin));
create policy "baggers_select" on public.baggers as permissive for select to anon, authenticated using (true);
create policy "baggers_update_member" on public.baggers as permissive for update to authenticated using (true) with check (true);
create policy "pick_audit_log_admin_select" on public.pick_audit_log as permissive for select to authenticated using (( SELECT private.is_admin() AS is_admin));
create policy "picks_admin_all" on public.picks as permissive for all to authenticated using (( SELECT private.is_admin() AS is_admin)) with check (( SELECT private.is_admin() AS is_admin));
create policy "picks_insert_own" on public.picks as permissive for insert to authenticated with check (((bagger_id = ( SELECT private.bagger_id_for_session() AS bagger_id_for_session)) AND ( SELECT private.picks_are_open(picks.tournament_id) AS picks_are_open) AND (COALESCE(earnings, (0)::numeric) = (0)::numeric) AND (finish_position IS NULL)));
create policy "picks_select" on public.picks as permissive for select to anon, authenticated using (true);
create policy "picks_update_own" on public.picks as permissive for update to authenticated using (((bagger_id = ( SELECT private.bagger_id_for_session() AS bagger_id_for_session)) AND ( SELECT private.picks_are_open(picks.tournament_id) AS picks_are_open))) with check (((bagger_id = ( SELECT private.bagger_id_for_session() AS bagger_id_for_session)) AND ( SELECT private.picks_are_open(picks.tournament_id) AS picks_are_open)));
create policy "authenticated users can delete posts" on public.posts as permissive for delete to authenticated using (true);
create policy "authenticated users can insert posts" on public.posts as permissive for insert to authenticated with check (true);
create policy "authenticated users can read posts" on public.posts as permissive for select to authenticated using (true);
create policy "authenticated users can update posts" on public.posts as permissive for update to authenticated using (true);

-- 8. Old view
create view public.baggers_safe with (security_barrier=true, security_invoker=false) as
 SELECT id,
    name,
    username,
    avatar_url,
    pools,
    is_active,
    created_at,
        CASE
            WHEN private.can_see_pii(email) THEN email
            ELSE NULL::text
        END AS email,
        CASE
            WHEN private.can_see_pii(email) THEN dob
            ELSE NULL::date
        END AS dob,
        CASE
            WHEN private.can_see_pii(email) THEN ghin_number
            ELSE NULL::text
        END AS ghin_number,
        CASE
            WHEN private.can_see_pii(email) THEN driver
            ELSE NULL::text
        END AS driver,
        CASE
            WHEN private.can_see_pii(email) THEN fairway_wood
            ELSE NULL::text
        END AS fairway_wood,
        CASE
            WHEN private.can_see_pii(email) THEN irons
            ELSE NULL::text
        END AS irons,
        CASE
            WHEN private.can_see_pii(email) THEN putter
            ELSE NULL::text
        END AS putter,
        CASE
            WHEN private.can_see_pii(email) THEN golf_ball
            ELSE NULL::text
        END AS golf_ball,
        CASE
            WHEN private.can_see_pii(email) THEN shirt_brands
            ELSE NULL::text[]
        END AS shirt_brands,
        CASE
            WHEN private.can_see_pii(email) THEN pant_brands
            ELSE NULL::text[]
        END AS pant_brands,
        CASE
            WHEN private.can_see_pii(email) THEN shoe_brands
            ELSE NULL::text[]
        END AS shoe_brands,
        CASE
            WHEN private.can_see_pii(email) THEN weather_gear_brands
            ELSE NULL::text[]
        END AS weather_gear_brands,
        CASE
            WHEN private.can_see_pii(email) THEN custom_shirt
            ELSE NULL::text
        END AS custom_shirt,
        CASE
            WHEN private.can_see_pii(email) THEN custom_pant
            ELSE NULL::text
        END AS custom_pant,
        CASE
            WHEN private.can_see_pii(email) THEN custom_shoe
            ELSE NULL::text
        END AS custom_shoe,
        CASE
            WHEN private.can_see_pii(email) THEN custom_weather
            ELSE NULL::text
        END AS custom_weather
   FROM baggers b;
revoke all on table public.baggers_safe from public;
grant select on table public.baggers_safe to anon, authenticated;

-- 9. Old grants
grant insert, delete on table public.baggers to authenticated;
grant select (id, name, username, avatar_url, pools, is_active) on table public.baggers to anon;
grant select on table public.picks to anon;
