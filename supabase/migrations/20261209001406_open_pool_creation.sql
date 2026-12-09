-- Open pool creation and email invites.
--
-- Any signed-in person can start a pool. can_create_pools is no longer
-- checked (the column stays so an older app doesn't break). Caps live in
-- private.pool_limits so they can be changed with one update:
--   max_members_per_pool  100
--   max_pools_per_user     20   (pools they own and have not archived;
--                                platform admin is not capped)
--   max_invites_per_day    50   (per commissioner, UTC day)
--
-- claim_profile still does not add a membership. Pool #1 is untouched.
--
-- Not applied to the live project by this file. Apply it by hand.

create table if not exists private.pool_limits (
  singleton boolean primary key default true check (singleton),
  max_members_per_pool integer not null default 100 check (max_members_per_pool > 0),
  max_pools_per_user integer not null default 20 check (max_pools_per_user > 0),
  max_invites_per_day integer not null default 50 check (max_invites_per_day > 0)
);
insert into private.pool_limits (singleton)
values (true)
on conflict (singleton) do nothing;
revoke all on table private.pool_limits from public, anon, authenticated;

comment on table private.pool_limits is
  'Soft caps for creating pools and sending invites. Update this one row to change them.';

create table if not exists public.pool_invites (
  id uuid primary key default gen_random_uuid(),
  pool_id uuid not null references public.pools (id) on delete cascade,
  email text not null check (email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  invited_by uuid not null references public.profiles (id),
  status text not null default 'pending' check (status in ('pending', 'accepted', 'revoked')),
  created_at timestamptz not null default now(),
  unique (pool_id, email)
);
create index if not exists pool_invites_email_idx on public.pool_invites (email);
create index if not exists pool_invites_invited_by_idx on public.pool_invites (invited_by);

comment on table public.pool_invites is
  'One row per email invited to a pool. Visible to that pool''s commissioner and to the invitee.';

create table if not exists public.pool_invite_sends (
  id uuid primary key default gen_random_uuid(),
  pool_id uuid not null references public.pools (id) on delete cascade,
  invited_by uuid not null references public.profiles (id),
  email text not null,
  sent_at timestamptz not null default now()
);
create index if not exists pool_invite_sends_day_idx on public.pool_invite_sends (invited_by, sent_at desc);
create index if not exists pool_invite_sends_pool_idx on public.pool_invite_sends (pool_id);

comment on table public.pool_invite_sends is
  'One row each time a commissioner''s invite is reserved for email. Counts toward the daily cap.';

create or replace function private.member_count(p_pool uuid)
returns integer
language sql stable security definer set search_path = '' as $$
  select count(*)::integer
  from public.pool_memberships
  where pool_id = p_pool and status <> 'removed';
$$;

create or replace function private.invites_sent_today(p_profile uuid)
returns integer
language sql stable security definer set search_path = '' as $$
  select count(*)::integer
  from public.pool_invite_sends
  where invited_by = p_profile
    and sent_at >= (date_trunc('day', now() at time zone 'utc') at time zone 'utc');
$$;

create or replace function private.my_email()
returns text
language sql stable security definer set search_path = '' as $$
  select lower(p.email) from public.profiles p where p.id = private.my_profile_id();
$$;

revoke all on function private.member_count(uuid) from public, anon, authenticated;
revoke all on function private.invites_sent_today(uuid) from public, anon, authenticated;
revoke all on function private.my_email() from public;
grant execute on function private.my_email() to authenticated, service_role;

-- Any signed-in profile may create a pool, up to the cap. The old
-- can_create_pools flag is ignored.
create or replace function public.create_pool(p_name text, p_season integer)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  me public.profiles;
  v_id uuid := gen_random_uuid();
  v_slug text;
  v_cap integer;
begin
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
  v_cap integer;
  v_email text;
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
    select max_members_per_pool into v_cap from private.pool_limits;
    if private.member_count(pl.id) >= v_cap then
      raise exception 'This pool is full (% members).', v_cap;
    end if;
    insert into public.pool_memberships (pool_id, profile_id, role, status, joined_at)
    values (pl.id, me, 'member', 'active', now());
  elsif m.status = 'removed' and p_pool_id is null then
    raise exception 'ask the commissioner to add you back';
  elsif m.status in ('invited', 'inactive', 'removed') then
    update public.pool_memberships set status = 'active', joined_at = coalesce(joined_at, now())
    where pool_id = pl.id and profile_id = me;
  end if;

  select lower(email) into v_email from public.profiles where id = me;
  if v_email is not null then
    update public.pool_invites
       set status = 'accepted'
     where pool_id = pl.id and email = v_email and status = 'pending';
  end if;
  return pl.id;
end;
$$;

create or replace function public.pool_add_member(p_pool uuid, p_email text, p_name text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_email text := lower(btrim(p_email));
  v_profile uuid;
  v_cap integer;
begin
  if not private.can_manage_pool(p_pool) then raise exception 'commissioners only'; end if;
  perform set_config('private.rpc', 'on', true);
  if v_email is null or v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'enter a valid email'; end if;
  select max_members_per_pool into v_cap from private.pool_limits;
  select id into v_profile from public.profiles where lower(email) = v_email;
  if v_profile is null then
    if private.member_count(p_pool) >= v_cap then
      raise exception 'This pool is full (% members).', v_cap;
    end if;
    insert into public.profiles (name, email, pools)
    values (coalesce(nullif(btrim(p_name), ''), split_part(v_email, '@', 1)), v_email, array[]::text[])
    returning id into v_profile;
  elsif not exists (
    select 1 from public.pool_memberships
    where pool_id = p_pool and profile_id = v_profile and status <> 'removed'
  ) and private.member_count(p_pool) >= v_cap then
    raise exception 'This pool is full (% members).', v_cap;
  end if;
  insert into public.pool_memberships (pool_id, profile_id, role, status, invited_by)
  values (p_pool, v_profile, 'member', 'invited', private.my_profile_id())
  on conflict (pool_id, profile_id) do update
    set status = case when public.pool_memberships.status = 'removed' then 'invited' else public.pool_memberships.status end;
  return v_profile;
end;
$$;

-- Validates, dedupes, and reserves invite emails. Does not send mail.
-- outcome: send | invalid | duplicate | already_member | pool_full | daily_limit
create or replace function public.prepare_pool_invites(p_pool uuid, p_emails text[])
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  me uuid := private.my_profile_id();
  lim_members integer;
  lim_day integer;
  sent_today integer;
  members integer;
  raw text;
  v_email text;
  seen text[] := array[]::text[];
  reserved integer := 0;
  new_people integer := 0;
  already boolean;
  pending boolean;
  result jsonb := '[]'::jsonb;
begin
  if me is null then raise exception 'sign in first'; end if;
  if not private.can_manage_pool(p_pool) then raise exception 'commissioners only'; end if;
  perform pg_advisory_xact_lock(hashtextextended(me::text, 0));

  select l.max_members_per_pool, l.max_invites_per_day
    into lim_members, lim_day
  from private.pool_limits l;

  members := private.member_count(p_pool);
  sent_today := private.invites_sent_today(me);
  if p_emails is null then return result; end if;

  foreach raw in array p_emails loop
    v_email := lower(btrim(coalesce(raw, '')));
    if v_email = '' then continue; end if;
    if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
      result := result || jsonb_build_object('email', v_email, 'outcome', 'invalid');
      continue;
    end if;
    if v_email = any (seen) then
      result := result || jsonb_build_object('email', v_email, 'outcome', 'duplicate');
      continue;
    end if;
    seen := seen || v_email;

    already := exists (
      select 1
      from public.pool_memberships m
      join public.profiles p on p.id = m.profile_id
      where m.pool_id = p_pool and m.status <> 'removed' and lower(p.email) = v_email
    );
    if already then
      result := result || jsonb_build_object('email', v_email, 'outcome', 'already_member');
      continue;
    end if;

    pending := exists (
      select 1 from public.pool_invites i
      where i.pool_id = p_pool and i.email = v_email and i.status = 'pending'
    );
    if not pending and members + new_people + 1 > lim_members then
      result := result || jsonb_build_object('email', v_email, 'outcome', 'pool_full');
      continue;
    end if;
    if sent_today + reserved + 1 > lim_day then
      result := result || jsonb_build_object('email', v_email, 'outcome', 'daily_limit');
      continue;
    end if;

    insert into public.pool_invites (pool_id, email, invited_by, status)
    values (p_pool, v_email, me, 'pending')
    on conflict (pool_id, email) do update
      set status = 'pending', invited_by = excluded.invited_by;
    insert into public.pool_invite_sends (pool_id, invited_by, email)
    values (p_pool, me, v_email);

    if not pending then new_people := new_people + 1; end if;
    reserved := reserved + 1;
    result := result || jsonb_build_object('email', v_email, 'outcome', 'send');
  end loop;
  return result;
end;
$$;

revoke all on function public.prepare_pool_invites(uuid, text[]) from public, anon;
grant execute on function public.prepare_pool_invites(uuid, text[]) to authenticated, service_role;

alter table public.pool_invites enable row level security;
alter table public.pool_invite_sends enable row level security;

revoke all on table public.pool_invites, public.pool_invite_sends from public, anon, authenticated;
grant select on public.pool_invites, public.pool_invite_sends to authenticated;

drop policy if exists pool_invites_select on public.pool_invites;
create policy pool_invites_select on public.pool_invites
  for select to authenticated
  using (
    (select private.can_manage_pool(pool_id))
    or email = (select private.my_email())
  );

drop policy if exists pool_invite_sends_select on public.pool_invite_sends;
create policy pool_invite_sends_select on public.pool_invite_sends
  for select to authenticated
  using ((select private.can_manage_pool(pool_id)));
