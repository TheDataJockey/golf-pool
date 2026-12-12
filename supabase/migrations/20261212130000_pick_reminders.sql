-- Pick reminder email.
--
-- Two switches, both off:
--   private.pool_limits.pick_reminders_enabled   site-wide, default false
--   public.pools.pick_reminders_enabled          one pool, default false
-- The hourly job is not created here. Applying this file sends nothing.
--
-- A person is opted in until they turn it off (My Profile, or the link
-- in the email). That preference and its token live in the private schema.
-- One opt-out covers every pool.
--
-- Not applied to the live project by this file.

alter table private.pool_limits
  add column if not exists pick_reminders_enabled boolean not null default false;

comment on column private.pool_limits.pick_reminders_enabled is
  'Site-wide switch for pick reminder email. False means the job sends nothing, even if a pool is on.';

alter table public.pools
  add column if not exists pick_reminders_enabled boolean not null default false;

comment on column public.pools.pick_reminders_enabled is
  'Commissioner switch for pick reminder email. Off until they turn it on. The site-wide switch must also be on.';

create table if not exists private.pick_reminder_prefs (
  profile_id uuid primary key references public.profiles (id) on delete cascade,
  enabled boolean not null default true,
  opted_out_at timestamptz,
  token uuid not null default gen_random_uuid(),
  constraint pick_reminder_prefs_token_key unique (token)
);

comment on table private.pick_reminder_prefs is
  'Per-person pick reminder preference and the unsubscribe token. Not readable through the API.';

insert into private.pick_reminder_prefs (profile_id)
select id from public.profiles
on conflict (profile_id) do nothing;

create or replace function private.ensure_pick_reminder_pref()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into private.pick_reminder_prefs (profile_id)
  values (new.id)
  on conflict (profile_id) do nothing;
  return new;
end;
$$;

drop trigger if exists profiles_pick_reminder_pref on public.profiles;
create trigger profiles_pick_reminder_pref
  after insert on public.profiles
  for each row execute function private.ensure_pick_reminder_pref();

revoke all on function private.ensure_pick_reminder_pref() from public;
revoke all on table private.pick_reminder_prefs from public, anon, authenticated, service_role;
alter table private.pick_reminder_prefs enable row level security;
alter table private.pick_reminder_prefs force row level security;

create table if not exists public.pick_reminder_sends (
  id bigint generated always as identity primary key,
  pool_id uuid not null references public.pools (id) on delete cascade,
  profile_id uuid not null references public.profiles (id) on delete cascade,
  tournament_id uuid not null references public.tournaments (id) on delete cascade,
  kind text not null check (kind in ('field_set', 'morning_before', 'last_call')),
  status text not null default 'pending' check (status in ('pending', 'sent', 'failed')),
  claimed_at timestamptz not null default now(),
  sent_at timestamptz,
  constraint pick_reminder_sends_once unique (pool_id, profile_id, tournament_id, kind)
);

comment on table public.pick_reminder_sends is
  'One row per pool, person, tournament, and reminder kind. The claim wins; a second run does not send again.';

create index if not exists pick_reminder_sends_profile_idx
  on public.pick_reminder_sends (profile_id);
create index if not exists pick_reminder_sends_tournament_idx
  on public.pick_reminder_sends (tournament_id);

revoke all on table public.pick_reminder_sends from public, anon, authenticated, service_role;
alter table public.pick_reminder_sends enable row level security;
alter table public.pick_reminder_sends force row level security;

-- Own preference, shown on My Profile. Token stays in the private table.
create or replace view public.my_profile
with (security_barrier = true, security_invoker = false) as
select
  p.id, p.name, p.username, p.avatar_url, p.email, p.is_platform_admin, p.can_create_pools, p.created_at,
  coalesce(
    (select pref.enabled from private.pick_reminder_prefs pref where pref.profile_id = p.id),
    true
  ) as pick_reminders
from public.profiles p
where p.id = private.my_profile_id();

create or replace view public.v_my_pools
with (security_barrier = true, security_invoker = false) as
select
  pl.id as pool_id, pl.name, pl.slug, pl.season, pl.pool_type, pl.status as pool_status,
  m.role, m.status as membership_status,
  case when m.role = 'commissioner' and m.status = 'active' then pl.invite_code end as invite_code,
  pl.invite_enabled,
  pl.pick_reminders_enabled
from public.pool_memberships m
join public.pools pl on pl.id = m.pool_id
where m.profile_id = private.my_profile_id()
  and m.status in ('invited', 'active', 'inactive');

grant select on public.my_profile, public.v_my_pools to authenticated;

drop function if exists public.update_pool(uuid, text, boolean, timestamptz, text, boolean);

create or replace function public.update_pool(
  p_pool uuid,
  p_name text default null,
  p_invite_enabled boolean default null,
  p_invite_expires_at timestamptz default null,
  p_status text default null,
  p_rotate_code boolean default false,
  p_pick_reminders boolean default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.can_manage_pool(p_pool) then
    raise exception 'commissioners only';
  end if;
  if p_status is not null and p_status not in ('setup', 'active', 'archived') then
    raise exception 'bad status';
  end if;
  update public.pools set
    name = coalesce(nullif(btrim(p_name), ''), name),
    invite_enabled = coalesce(p_invite_enabled, invite_enabled),
    invite_expires_at = coalesce(p_invite_expires_at, invite_expires_at),
    status = coalesce(p_status, status),
    archived_at = case
      when p_status = 'archived' then pg_catalog.now()
      when p_status is not null then null
      else archived_at
    end,
    invite_code = case
      when p_rotate_code then encode(extensions.gen_random_bytes(8), 'hex')
      else invite_code
    end,
    pick_reminders_enabled = coalesce(p_pick_reminders, pick_reminders_enabled)
  where id = p_pool;
end;
$$;

revoke all on function public.update_pool(uuid, text, boolean, timestamptz, text, boolean, boolean) from public, anon;
grant execute on function public.update_pool(uuid, text, boolean, timestamptz, text, boolean, boolean) to authenticated, service_role;

create or replace function public.set_pick_reminders(p_enabled boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := private.my_profile_id();
begin
  if me is null then
    raise exception 'sign in first';
  end if;
  if p_enabled is null then
    raise exception 'choose on or off';
  end if;
  insert into private.pick_reminder_prefs (profile_id, enabled, opted_out_at)
  values (me, p_enabled, case when p_enabled then null else pg_catalog.now() end)
  on conflict (profile_id) do update
    set enabled = excluded.enabled,
        opted_out_at = excluded.opted_out_at;
end;
$$;

revoke all on function public.set_pick_reminders(boolean) from public, anon;
grant execute on function public.set_pick_reminders(boolean) to authenticated, service_role;

create or replace function public.unsubscribe_pick_reminders(p_token uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  if p_token is null then
    return 'unknown';
  end if;
  update private.pick_reminder_prefs
     set enabled = false,
         opted_out_at = pg_catalog.now()
   where token = p_token
     and enabled
  returning profile_id into v_id;
  if v_id is not null then
    return 'unsubscribed';
  end if;
  if exists (select 1 from private.pick_reminder_prefs where token = p_token) then
    return 'already';
  end if;
  return 'unknown';
end;
$$;

revoke all on function public.unsubscribe_pick_reminders(uuid) from public;
grant execute on function public.unsubscribe_pick_reminders(uuid) to anon, authenticated, service_role;

create or replace function public.pick_reminders_master_enabled()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when coalesce(auth.jwt() ->> 'role', '') is distinct from 'service_role' then false
    else coalesce(
      (select pick_reminders_enabled from private.pool_limits limit 1),
      false
    )
  end;
$$;

revoke all on function public.pick_reminders_master_enabled() from public, anon, authenticated;
grant execute on function public.pick_reminders_master_enabled() to service_role;

create or replace function public.pick_reminder_inputs()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when coalesce(auth.jwt() ->> 'role', '') is distinct from 'service_role' then
      null
    else jsonb_build_object(
      'pools', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', pl.id,
          'name', pl.name,
          'slug', pl.slug,
          'status', pl.status,
          'pool_type', pl.pool_type,
          'pick_reminders_enabled', pl.pick_reminders_enabled
        ))
        from public.pools pl
        where pl.pool_type = 'season'
      ), '[]'::jsonb),
      'events', coalesce((
        select jsonb_agg(jsonb_build_object(
          'pool_id', pt.pool_id,
          'tournament_id', t.id,
          'week_number', t.week_number,
          'name', t.name,
          'course', t.course,
          'counts', pt.counts,
          'picks_locked', (coalesce(t.picks_locked, false) or pt.picks_locked),
          'start_date', t.start_date,
          'datagolf_event_id', t.datagolf_event_id,
          'deadline', coalesce(pt.pick_deadline, t.pick_deadline)
        ))
        from public.pool_tournaments pt
        join public.tournaments t on t.id = pt.tournament_id
        join public.pools pl on pl.id = pt.pool_id
        where pl.pool_type = 'season' and pl.status = 'active'
      ), '[]'::jsonb),
      'members', coalesce((
        select jsonb_agg(jsonb_build_object(
          'pool_id', m.pool_id,
          'profile_id', m.profile_id,
          'status', m.status,
          'name', pr.name,
          'email', pr.email,
          'pick_reminders', coalesce(pref.enabled, true)
        ))
        from public.pool_memberships m
        join public.profiles pr on pr.id = m.profile_id
        join public.pools pl on pl.id = m.pool_id
        left join private.pick_reminder_prefs pref on pref.profile_id = m.profile_id
        where pl.pool_type = 'season' and pl.status = 'active'
      ), '[]'::jsonb),
      'picks', coalesce((
        select jsonb_agg(jsonb_build_object(
          'pool_id', pk.pool_id,
          'profile_id', pk.bagger_id,
          'tournament_id', pk.tournament_id
        ))
        from public.picks pk
        join public.pools pl on pl.id = pk.pool_id
        where pl.pool_type = 'season' and pl.status = 'active'
      ), '[]'::jsonb),
      'sends', coalesce((
        select jsonb_agg(jsonb_build_object(
          'pool_id', s.pool_id,
          'profile_id', s.profile_id,
          'tournament_id', s.tournament_id,
          'kind', s.kind,
          'status', s.status,
          'claimed_at', s.claimed_at
        ))
        from public.pick_reminder_sends s
        where s.claimed_at > pg_catalog.now() - interval '21 days'
      ), '[]'::jsonb),
      'field', coalesce((
        select jsonb_agg(jsonb_build_object(
          'player_name', wf.player_name,
          'event_name', wf.event_name,
          'event_id', wf.event_id,
          'owgr_rank', wf.owgr_rank
        ))
        from public.weekly_field wf
      ), '[]'::jsonb)
    )
  end;
$$;

revoke all on function public.pick_reminder_inputs() from public, anon, authenticated;
grant execute on function public.pick_reminder_inputs() to service_role;

create or replace function public.claim_pick_reminders(p_rows jsonb, p_now timestamptz default now())
returns table (
  id bigint,
  pool_id uuid,
  profile_id uuid,
  tournament_id uuid,
  kind text,
  email text,
  member_name text,
  pool_name text,
  pool_slug text,
  week_number integer,
  event_name text,
  course text,
  deadline timestamptz,
  token uuid
)
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_now timestamptz := coalesce(p_now, pg_catalog.now());
  v_hour int := extract(hour from (v_now at time zone 'America/New_York'))::int;
begin
  if coalesce(auth.jwt() ->> 'role', '') is distinct from 'service_role' then
    raise exception 'not allowed';
  end if;
  if not coalesce((select pick_reminders_enabled from private.pool_limits limit 1), false) then
    return;
  end if;
  -- 9:00 PM through 6:59 AM Eastern. Matches the selector. No overnight mail.
  if v_hour < 7 or v_hour >= 21 then
    return;
  end if;

  return query
  with incoming as (
    select distinct
      (row->>'pool_id')::uuid as pool_id,
      (row->>'profile_id')::uuid as profile_id,
      (row->>'tournament_id')::uuid as tournament_id,
      row->>'kind' as kind
    from jsonb_array_elements(coalesce(p_rows, '[]'::jsonb)) row
    where row->>'kind' in ('field_set', 'morning_before', 'last_call')
      and (row->>'pool_id') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      and (row->>'profile_id') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      and (row->>'tournament_id') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  ),
  eligible as (
    select i.pool_id, i.profile_id, i.tournament_id, i.kind
    from incoming i
    join public.pools pl
      on pl.id = i.pool_id
     and pl.status = 'active'
     and pl.pool_type = 'season'
     and pl.pick_reminders_enabled
    join public.pool_memberships m
      on m.pool_id = i.pool_id
     and m.profile_id = i.profile_id
     and m.status = 'active'
    join public.profiles pr
      on pr.id = i.profile_id
     and pr.email is not null
     and btrim(pr.email) <> ''
    join private.pick_reminder_prefs pref
      on pref.profile_id = i.profile_id
     and pref.enabled
    join public.pool_tournaments pt
      on pt.pool_id = i.pool_id
     and pt.tournament_id = i.tournament_id
     and pt.counts
     and not pt.picks_locked
    join public.tournaments t
      on t.id = i.tournament_id
     and coalesce(t.picks_locked, false) = false
    where (
        coalesce(pt.pick_deadline, t.pick_deadline) is null
        or coalesce(pt.pick_deadline, t.pick_deadline) > v_now
      )
      and (
        i.kind = 'field_set'
        or not exists (
          select 1 from public.picks pk
          where pk.pool_id = i.pool_id
            and pk.bagger_id = i.profile_id
            and pk.tournament_id = i.tournament_id
        )
      )
  ),
  upserted as (
    insert into public.pick_reminder_sends (pool_id, profile_id, tournament_id, kind, status)
    select pool_id, profile_id, tournament_id, kind, 'pending' from eligible
    on conflict (pool_id, profile_id, tournament_id, kind) do update
      set status = 'pending',
          claimed_at = pg_catalog.now(),
          sent_at = null
      where public.pick_reminder_sends.status = 'failed'
         or (
           public.pick_reminder_sends.status = 'pending'
           and public.pick_reminder_sends.claimed_at < pg_catalog.now() - interval '15 minutes'
         )
    returning
      public.pick_reminder_sends.id,
      public.pick_reminder_sends.pool_id,
      public.pick_reminder_sends.profile_id,
      public.pick_reminder_sends.tournament_id,
      public.pick_reminder_sends.kind
  )
  select
    u.id,
    u.pool_id,
    u.profile_id,
    u.tournament_id,
    u.kind,
    pr.email,
    pr.name,
    pl.name,
    pl.slug,
    t.week_number,
    t.name,
    t.course,
    coalesce(pt.pick_deadline, t.pick_deadline),
    pref.token
  from upserted u
  join public.profiles pr on pr.id = u.profile_id
  join public.pools pl on pl.id = u.pool_id
  join public.tournaments t on t.id = u.tournament_id
  join public.pool_tournaments pt
    on pt.pool_id = u.pool_id and pt.tournament_id = u.tournament_id
  join private.pick_reminder_prefs pref on pref.profile_id = u.profile_id;
end;
$$;

revoke all on function public.claim_pick_reminders(jsonb, timestamptz) from public, anon, authenticated;
grant execute on function public.claim_pick_reminders(jsonb, timestamptz) to service_role;

create or replace function public.finish_pick_reminder(p_id bigint, p_status text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if coalesce(auth.jwt() ->> 'role', '') is distinct from 'service_role' then
    raise exception 'not allowed';
  end if;
  if p_status not in ('sent', 'failed') then
    raise exception 'bad status';
  end if;
  update public.pick_reminder_sends
     set status = p_status,
         sent_at = case when p_status = 'sent' then pg_catalog.now() else sent_at end
   where id = p_id
     and status = 'pending';
end;
$$;

revoke all on function public.finish_pick_reminder(bigint, text) from public, anon, authenticated;
grant execute on function public.finish_pick_reminder(bigint, text) to service_role;
