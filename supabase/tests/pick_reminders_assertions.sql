-- Checks for 20261212130000_pick_reminders.sql. Throwaway database only.

create or replace function public._assert(cond boolean, message text) returns void
language plpgsql as $$ begin if not coalesce(cond, false) then raise exception 'FAILED: %', message; end if; end; $$;

create or replace function public._as(role_name text, p_email text, p_sub uuid) returns void
language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('role', role_name, 'email', p_email, 'sub', p_sub)::text, false);
end; $$;

create or replace function public._try(sql text) returns text
language plpgsql as $$
begin
  execute sql;
  return null;
exception when others then
  return sqlerrm;
end; $$;

select set_config('request.jwt.claims', '', false);

select public._assert(not (select pick_reminders_enabled from private.pool_limits), 'site switch starts off');
select public._assert((select bool_and(not pick_reminders_enabled) from public.pools), 'every pool starts with reminders off');
select public._assert(
  (select count(*) from private.pick_reminder_prefs) = (select count(*) from public.profiles),
  'every profile has a reminder preference'
);
select public._assert((select bool_and(enabled) from private.pick_reminder_prefs), 'people start opted in');
select public._assert((select count(distinct token) from private.pick_reminder_prefs) = (select count(*) from private.pick_reminder_prefs), 'tokens are unique');

create temp table _ids as
select
  (select id from public.profiles where email = 'brian@example.com') as brian,
  (select auth_user_id from public.profiles where email = 'brian@example.com') as brian_uid,
  (select id from public.profiles where email = 'chad@example.com') as chad,
  (select id from public.profiles where email = 'nate@example.com') as nate,
  (select auth_user_id from public.profiles where is_platform_admin) as admin_uid;
grant select on _ids to anon, authenticated;

set role anon;
select public._assert(public._try('select count(*) from private.pick_reminder_prefs') is not null, 'anon cannot read reminder preferences');
select public._assert(public._try('select count(*) from public.pick_reminder_sends') is not null, 'anon cannot read reminder sends');
select public._assert(public._try('select public.claim_pick_reminders(''[]''::jsonb)') is not null, 'anon cannot reserve reminders');
select public._assert(public._try('select public.pick_reminder_inputs()') is not null, 'anon cannot list reminder inputs');
select public._assert(
  public.unsubscribe_pick_reminders('00000000-0000-4000-8000-000000000099') = 'unknown',
  'unknown token does not change anyone'
);
reset role;

set role authenticated;
select public._as('authenticated', 'brian@example.com', (select brian_uid from _ids));
select public._assert((select pick_reminders from public.my_profile), 'profile shows reminders on');
select public._assert(
  (select not pick_reminders_enabled from public.v_my_pools where pool_id = '00000000-0000-4000-8000-000000000001'),
  'member sees the pool switch off'
);
select public._assert(
  public._try($$select public.update_pool(p_pool := '00000000-0000-4000-8000-000000000001', p_pick_reminders := true)$$) is not null,
  'member cannot turn a pool on'
);
select public._assert(public._try('select public.set_pick_reminders(false)') is null, 'member can opt out');
select public._assert(not (select pick_reminders from public.my_profile), 'profile shows reminders off');
select public._assert(public._try('select public.set_pick_reminders(true)') is null, 'member can opt back in');
select public._assert((select pick_reminders from public.my_profile), 'profile shows reminders on again');
reset role;

select public._assert(
  (select opted_out_at is null from private.pick_reminder_prefs where profile_id = (select id from public.profiles where email = 'brian@example.com')),
  'opting back in clears the opt-out time'
);

create temp table _tok as
select token from private.pick_reminder_prefs
where profile_id = (select id from public.profiles where email = 'chad@example.com');
grant select on _tok to anon, authenticated;

set role anon;
select public._assert(
  public.unsubscribe_pick_reminders((select token from _tok)) = 'unsubscribed',
  'email link opts them out without a login'
);
select public._assert(
  public.unsubscribe_pick_reminders((select token from _tok)) = 'already',
  'the link is safe to open twice'
);
reset role;

select public._assert(
  not (select enabled from private.pick_reminder_prefs where token = (select token from _tok)),
  'unsubscribe stored the opt-out'
);
select public._assert(
  (select opted_out_at is not null from private.pick_reminder_prefs where token = (select token from _tok)),
  'unsubscribe records when they opted out'
);

set role authenticated;
select public._as('authenticated', 'admin@example.test', (select admin_uid from _ids));
select public._assert(
  public._try($$select public.update_pool(p_pool := '00000000-0000-4000-8000-000000000001', p_pick_reminders := true)$$) is null,
  'commissioner can turn the pool on'
);
select public._assert(
  (select pick_reminders_enabled from public.v_my_pools where pool_id = '00000000-0000-4000-8000-000000000001'),
  'pool switch reads back on'
);
reset role;

insert into public.tournaments (id, week_number, name, purse, start_date, end_date, picks_locked, pick_deadline, is_pool_event)
values (
  '99999999-9999-4999-8999-999999999901',
  40,
  'Reminder Open',
  1000000,
  date '2026-12-20',
  date '2026-12-23',
  false,
  '2026-12-20 13:00:00+00',
  true
);
insert into public.pool_tournaments (pool_id, tournament_id, counts, picks_locked)
values ('00000000-0000-4000-8000-000000000001', '99999999-9999-4999-8999-999999999901', true, false);

update public.pool_memberships
   set status = 'inactive'
 where pool_id = '00000000-0000-4000-8000-000000000001'
   and profile_id = (select id from public.profiles where email = 'nate@example.com');

create temp table _claim as
select coalesce(jsonb_agg(jsonb_build_object(
  'pool_id', m.pool_id,
  'profile_id', m.profile_id,
  'tournament_id', '99999999-9999-4999-8999-999999999901',
  'kind', 'morning_before'
)), '[]'::jsonb) as rows
from public.pool_memberships m
where m.pool_id = '00000000-0000-4000-8000-000000000001';

select public._as('service_role', '', '00000000-0000-4000-8000-0000000000aa');

select public._assert(
  (select count(*) from public.claim_pick_reminders((select rows from _claim), timestamptz '2026-12-16 15:00:00+00')) = 0,
  'site switch off reserves nobody'
);

update private.pool_limits set pick_reminders_enabled = false;
update public.pools set pick_reminders_enabled = false where id = '00000000-0000-4000-8000-000000000001';
update private.pool_limits set pick_reminders_enabled = true;

select public._assert(
  (select count(*) from public.claim_pick_reminders((select rows from _claim), timestamptz '2026-12-16 15:00:00+00')) = 0,
  'pool switch off reserves nobody'
);

update public.pools set pick_reminders_enabled = true where id = '00000000-0000-4000-8000-000000000001';

select public._assert(
  (select count(*) from public.claim_pick_reminders((select rows from _claim), timestamptz '2026-12-16 08:00:00+00')) = 0,
  'overnight run reserves nobody'
);

select public._assert(
  (select count(*) from public.claim_pick_reminders((select rows from _claim), timestamptz '2026-12-16 15:00:00+00'))
  = (select count(*) from public.pool_memberships where pool_id = '00000000-0000-4000-8000-000000000001' and status = 'active' and profile_id <> (select id from public.profiles where email = 'chad@example.com')),
  'daytime claim skips inactive members and anyone who opted out'
);

select public._assert(
  (select count(*) from public.claim_pick_reminders((select rows from _claim), timestamptz '2026-12-16 16:00:00+00')) = 0,
  'a second run does not reserve the same reminder'
);

select public.finish_pick_reminder(id, 'sent') from public.pick_reminder_sends where status = 'pending';

select public._assert(
  (select count(*) from public.claim_pick_reminders((select rows from _claim), timestamptz '2026-12-16 16:00:00+00')) = 0,
  'a sent reminder is not reserved again'
);

update public.pick_reminder_sends
   set status = 'failed', sent_at = null
 where profile_id = (select id from public.profiles where email = 'brian@example.com')
   and kind = 'morning_before';

select public._assert(
  (select count(*) from public.claim_pick_reminders((select rows from _claim), timestamptz '2026-12-16 16:00:00+00')) = 1,
  'a failed reminder can be reserved again'
);
select public._assert(
  (select count(*) from public.pick_reminder_sends where profile_id = (select id from public.profiles where email = 'brian@example.com') and kind = 'morning_before') = 1,
  'the retry does not insert a second row'
);

update _claim set rows = (
  select coalesce(jsonb_agg(jsonb_build_object(
    'pool_id', m.pool_id,
    'profile_id', m.profile_id,
    'tournament_id', '99999999-9999-4999-8999-999999999901',
    'kind', 'last_call'
  )), '[]'::jsonb)
  from public.pool_memberships m
  where m.pool_id = '00000000-0000-4000-8000-000000000001'
);

select public._assert(
  (select count(*) from public.claim_pick_reminders((select rows from _claim), timestamptz '2026-12-16 16:00:00+00'))
  = (select count(*) from public.pool_memberships where pool_id = '00000000-0000-4000-8000-000000000001' and status = 'active' and profile_id <> (select id from public.profiles where email = 'chad@example.com')),
  'the last-call kind is a separate send'
);

insert into public.picks (pool_id, bagger_id, tournament_id, golfer_name, earnings)
values (
  '00000000-0000-4000-8000-000000000001',
  (select id from public.profiles where email = 'brian@example.com'),
  '99999999-9999-4999-8999-999999999901',
  'Reminder Golfer',
  0
);

delete from public.pick_reminder_sends;

select public._assert(
  (select count(*) from public.claim_pick_reminders((select rows from _claim), timestamptz '2026-12-16 16:00:00+00'))
  = (select count(*) from public.pool_memberships where pool_id = '00000000-0000-4000-8000-000000000001' and status = 'active' and profile_id not in (
      (select id from public.profiles where email = 'chad@example.com'),
      (select id from public.profiles where email = 'brian@example.com')
    )),
  'someone who already picked is left out of the last call'
);

update _claim set rows = (
  select coalesce(jsonb_agg(jsonb_build_object(
    'pool_id', m.pool_id,
    'profile_id', m.profile_id,
    'tournament_id', '99999999-9999-4999-8999-999999999901',
    'kind', 'field_set'
  )), '[]'::jsonb)
  from public.pool_memberships m
  where m.pool_id = '00000000-0000-4000-8000-000000000001'
);

select public._assert(
  (select count(*) from public.claim_pick_reminders((select rows from _claim), timestamptz '2026-12-16 16:00:00+00'))
  = (select count(*) from public.pool_memberships where pool_id = '00000000-0000-4000-8000-000000000001' and status = 'active' and profile_id <> (select id from public.profiles where email = 'chad@example.com')),
  'the field note still goes to someone who already picked'
);

update public.pool_tournaments
   set picks_locked = true
 where tournament_id = '99999999-9999-4999-8999-999999999901';
delete from public.pick_reminder_sends;
select public._assert(
  (select count(*) from public.claim_pick_reminders((select rows from _claim), timestamptz '2026-12-16 16:00:00+00')) = 0,
  'a locked event reserves nobody'
);

select public._assert(public.pick_reminders_master_enabled(), 'service role can read the site switch');
select public._assert(
  (select pick_reminder_inputs() -> 'pools' -> 0 ->> 'slug') = 'baggers',
  'service role can read reminder inputs'
);

set role authenticated;
select public._as('authenticated', 'brian@example.com', (select brian_uid from _ids));
select public._assert(
  public._try('select public.pick_reminders_master_enabled()') is not null,
  'a member cannot read the site switch'
);
reset role;

select 'pick-reminder assertions passed';
