-- Rolls back 20261212140000_tier_pools.sql.
-- Refuses while any tier pool exists, so a live card is not dropped by accident.
-- Not applied to the live project by this file.

do $$
begin
  if to_regclass('public.pools') is not null
     and exists (select 1 from public.pools where pool_type = 'tier') then
    raise exception 'tier pools exist; delete those pools before rolling this back';
  end if;
end $$;

drop table if exists public.tier_field_rebuilds;
drop table if exists public.tier_picks;
drop table if exists public.tier_field_tiers;
drop table if exists public.tier_pool_events;
drop table if exists public.season_event_sets;

drop function if exists public.tier_standings(uuid);
drop function if exists public.add_tier_pool_event(uuid, bigint);
drop function if exists public.update_tier_rules(uuid, jsonb);
drop function if exists public.rebuild_tier_field(uuid, bigint, text);
drop function if exists public.build_tier_field(uuid, bigint);
drop function if exists public.create_pool(text, integer, text);
drop function if exists private.audit_tier_pick();
drop function if exists private.guard_tier_picks();
drop function if exists private.guard_tier_pool_events();
drop function if exists private.tier_card_score(numeric[], integer, boolean);
drop function if exists private.tier_card_score(integer[], integer);
drop function if exists private.tier_event_has_started(bigint);
drop function if exists private.tier_event_is_open(uuid, bigint);

alter table public.pools drop constraint if exists pools_pool_type_check;
alter table public.pools add constraint pools_pool_type_check
  check (pool_type in ('season', 'contest'));

alter table public.pick_audit_log drop constraint if exists pick_audit_log_table_chk;
alter table public.pick_audit_log add constraint pick_audit_log_table_chk
  check (table_name = any (array['picks', 'contest_picks']));

drop view if exists public.v_my_pools;
create view public.v_my_pools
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

revoke all on table public.v_my_pools from public, anon, authenticated;
grant select on public.v_my_pools to authenticated;

create function public.create_pool(p_name text, p_season integer)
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

revoke all on function public.create_pool(text, integer) from public, anon;
grant execute on function public.create_pool(text, integer) to authenticated, service_role;
