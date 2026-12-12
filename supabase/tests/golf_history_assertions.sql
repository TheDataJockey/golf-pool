-- Checks for golf history, the DataGolf poll log, and pool season snapshots.
-- Throwaway database only. Never run this against the live project.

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

create or replace function public._uid(p_email text) returns uuid language sql as
$$ select id from auth.users where lower(email) = lower(p_email) $$;

select public._assert((select count(*) from public.pool_season_standings) = 7, '2026 snapshot has one row per member');
select public._assert((select count(*) from public.pool_season_picks) = 154, 'snapshot keeps counting weeks only');
select public._assert(
  (select winner_name from public.pool_seasons where season_year = 2026) =
  (select display_name from public.pool_season_standings where place = 1 limit 1),
  'winner matches first place');

select public.snapshot_pool_season('00000000-0000-4000-8000-000000000001', 2026);
select public._assert((select count(*) from public.pool_season_standings) = 7, 'snapshot is idempotent');

select public._assert(public.datagolf_reserve('/preds/in-play') is null, 'first reserve is granted');
insert into public.datagolf_requests (endpoint, requested_at)
select '/preds/in-play', clock_timestamp()
from generate_series(1, 39);
select public._assert(public.datagolf_reserve('/preds/in-play') is not null, '41st call in a minute waits');
select public._assert((select count(*) from public.datagolf_requests) = 40, 'a rejected reserve does not take a slot');

select public._assert(public.claim_datagolf_job('live-positions', interval '3 minutes'), 'first live claim');
select public._assert(not public.claim_datagolf_job('live-positions', interval '3 minutes'), 'second live claim waits');

select public._assert(public.datagolf_record_poll('/historical-event-data/events', 14, 2025, 200, 120, 'hash-a', null), 'first payload counts as a change');
select public._assert(not public.datagolf_record_poll('/historical-event-data/events', 14, 2025, 200, 120, 'hash-a', null), 'same payload is not a new change');
select public._assert(public.datagolf_record_poll('/historical-event-data/events', 14, 2025, 200, 120, 'hash-b', null), 'a new hash is a change');
insert into public.datagolf_poll_log (endpoint, polled_at, http_status, row_count, changed)
values ('/old', now() - interval '200 days', 200, 1, true);
select public.datagolf_record_poll('/historical-event-data/events', 14, 2025, 404, 0, null, null);
select public._assert((select count(*) from public.datagolf_poll_log where endpoint = '/old') = 0, 'poll log keeps 180 days');
select public._assert((select count(*) from public.v_datagolf_first_change where endpoint = '/historical-event-data/events') >= 1, 'first-change view has a row');

create temp table _ids as
select public._uid('brian@example.com') as brian_uid;
grant select on _ids to authenticated, anon;

insert into public.golf_events (tour, calendar_year, datagolf_event_id, name)
values ('pga', 2024, 14, 'Masters Tournament');

select public._assert(
  public._try($$insert into public.golf_course_aliases (alias_name) values ('Nowhere')$$) is not null,
  'an alias needs a canonical name or coordinates');
select public._assert(
  public._try($$insert into public.golf_course_aliases (alias_name, latitude) values ('Half', 42)$$) is not null,
  'latitude and longitude are stored together');
insert into public.golf_course_aliases (alias_name, latitude, longitude, note)
values ('The Country Club', 42.210000, -71.150000, 'Brookline');
select public._assert(
  public._try($$insert into public.golf_course_aliases (alias_name, latitude, longitude) values ('the country club', 1, 2)$$) is not null,
  'alias names are unique ignoring case');
insert into public.golf_course_match_misses (tour, datagolf_event_id, calendar_year, course, reason, candidates)
values ('pga', 26, 1988, 'The Country Club', 'no coordinates for 1988; The Country Club does not match Oakmont Country Club', 'Oakmont Country Club');
insert into public.pools (id, name, slug, season, owner_id)
values ('00000000-0000-4000-8000-000000000099', 'Other', 'other-pool', 2024,
  (select id from public.profiles where name = 'Brian'));
insert into public.pool_seasons (pool_id, season_year, label, source)
values ('00000000-0000-4000-8000-000000000099', 2024, '2024', 'csv');

set role anon;
select public._as('anon', null, null);
select public._assert(public._try('select count(*) from public.golf_events') is not null, 'anon cannot read golf events');
select public._assert(public._try('select count(*) from public.golf_course_aliases') is not null, 'anon cannot read course aliases');
select public._assert(public._try('select count(*) from public.golf_course_match_misses') is not null, 'anon cannot read unmatched courses');
select public._assert(public._try('select count(*) from public.v_golf_unmatched_courses') is not null, 'anon cannot read the unmatched course list');
select public._assert(public._try('select count(*) from public.pool_seasons') is not null, 'anon cannot read seasons');
select public._assert(public._try('select public.datagolf_reserve(''/preds/in-play'')') is not null, 'anon cannot spend the budget');
reset role;

set role authenticated;
select public._as('authenticated', 'brian@example.com', (select brian_uid from _ids));
select public._assert((select count(*) from public.golf_events) >= 1, 'signed-in user can read golf events');
select public._assert((select count(*) from public.golf_course_aliases) = 1, 'signed-in user can read course aliases');
select public._assert((select course from public.v_golf_unmatched_courses) = 'The Country Club', 'signed-in user can read the unmatched course list');
select public._assert((select events from public.v_golf_unmatched_courses) = 1, 'unmatched list counts events for one course');
select public._assert(
  public._try($$insert into public.golf_course_aliases (alias_name, latitude, longitude) values ('Winged Foot GC', 41.000000, -73.000000)$$) is not null,
  'members cannot add course aliases');
select public._assert((select count(*) from public.pool_seasons where pool_id = '00000000-0000-4000-8000-000000000001') = 1, 'member sees own season');
select public._assert((select count(*) from public.pool_seasons where pool_id = '00000000-0000-4000-8000-000000000099') = 0, 'member cannot see another pool');
select public._assert(public._try('select public.datagolf_reserve(''/preds/in-play'')') is not null, 'members cannot spend the budget');
reset role;

select 'passed' as golf_history_checks;
