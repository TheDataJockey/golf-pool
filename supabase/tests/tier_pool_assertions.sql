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

select public._assert((select count(*) from public.picks where pool_id = '00000000-0000-4000-8000-000000000001') = 175, 'pool 1 picks unchanged');
select public._assert((select pool_type from public.pools where id = '00000000-0000-4000-8000-000000000001') = 'season', 'pool 1 stays a season pool');
select public._assert((select count(*) from public.season_event_sets where season = 2027 and set_key = 'signature' and included_by_default) = 9, 'nine default signature events');
select public._assert((select count(*) from public.season_event_sets where season = 2027 and set_key = 'majors' and included_by_default) = 4, 'four majors');
select public._assert(
  (select array_agg(datagolf_event_id order by datagolf_event_id) from public.season_event_sets where season = 2027 and set_key = 'signature' and included_by_default)
  = array[5, 7, 9, 11, 12, 23, 34, 480, 556],
  'signature ids match DataGolf');
select public._assert(
  (select array_agg(datagolf_event_id order by datagolf_event_id) from public.season_event_sets where season = 2027 and set_key = 'majors')
  = array[14, 26, 33, 100],
  'major ids');
select public._assert((select start_date from public.season_event_sets where season = 2027 and datagolf_event_id = 556) = date '2027-03-04', 'Cadillac start');
select public._assert((select end_date from public.season_event_sets where season = 2027 and datagolf_event_id = 480) = date '2027-05-16', 'Truist end');
select public._assert((select included_by_default from public.season_event_sets where season = 2027 and datagolf_event_id = 11) = true, 'Players is a standard signature event');
select public._assert((select count(*) from public.season_event_sets where season <> 2027) = 0, 'other seasons are not preloaded');

insert into auth.users (id, email, email_confirmed_at) values
  ('bbbb0000-0000-4000-8000-0000000000a1', 'alice.tier@example.com', now()),
  ('bbbb0000-0000-4000-8000-0000000000b1', 'bob.tier@example.com', now());

create temp table _who (
  who text primary key,
  uid uuid,
  profile_id uuid
);
insert into _who (who, uid) values
  ('alice', 'bbbb0000-0000-4000-8000-0000000000a1'),
  ('bob', 'bbbb0000-0000-4000-8000-0000000000b1'),
  ('chad', (select auth_user_id from public.profiles where name = 'Chad')),
  ('kyle', (select auth_user_id from public.profiles where name = 'Kyle'));
grant select, update on _who to authenticated;

create temp table _made (kind text primary key, id uuid);
grant select, insert, update on _made to authenticated;

set role authenticated;
select public._as('authenticated', 'alice.tier@example.com', 'bbbb0000-0000-4000-8000-0000000000a1');
select public.claim_profile('Alice Tier');
update _who set profile_id = (select id from public.my_profile) where who = 'alice';
select public._assert(public._try($$select public.create_pool('Nope', 2026, 'contest')$$) is not null, 'contest pools stay unused');
insert into _made values ('sig', public.create_pool('Signature 2027', 2027, 'signature'));
insert into _made values ('maj', public.create_pool('Majors 2027', 2027, 'majors'));
insert into _made values ('sea', public.create_pool('Tuesday Night', 2026));
select public._assert((select pool_type from public.pools where id = (select id from _made where kind = 'sig')) = 'tier', 'signature pool is a tier pool');
select public._assert((select settings ->> 'event_set' from public.pools where id = (select id from _made where kind = 'sig')) = 'signature', 'event set is signature');
select public._assert(
  (select pick_reminders_enabled from public.v_my_pools where pool_id = (select id from _made where kind = 'maj')) = false,
  'the pool list still has the reminder switch');
select public._assert(
  (select settings ->> 'score_mode' from public.v_my_pools where pool_id = (select id from _made where kind = 'maj')) = 'finish',
  'the pool list also has the tier settings');
select public._assert((select pick_reminders from public.my_profile) = true, 'my profile still has the reminder preference');
select public.update_pool((select id from _made where kind = 'maj'), null, null, null, null, false, true);
select public._assert(
  (select pick_reminders_enabled from public.v_my_pools where pool_id = (select id from _made where kind = 'maj')) = true,
  'update_pool still takes the reminder switch');
select public._assert((select settings ->> 'scores_that_count' from public.pools where id = (select id from _made where kind = 'maj')) = '4', 'best 4 is the default');
select public._assert((select count(*) from public.tier_pool_events where pool_id = (select id from _made where kind = 'sig')) = 9, 'signature pool copies nine events');
select public._assert((select count(*) from public.tier_pool_events where pool_id = (select id from _made where kind = 'maj')) = 4, 'majors pool copies four events');
select public._assert((select count(*) from public.tier_pool_events where pool_id = (select id from _made where kind = 'sea')) = 0, 'a season pool has no tier events');
select public._assert((select pool_type from public.pools where id = (select id from _made where kind = 'sea')) = 'season', 'plain create stays a season pool');
select public._assert(
  (select pick_deadline from public.tier_pool_events where pool_id = (select id from _made where kind = 'sig') and datagolf_event_id = 5)
  = (timestamp '2027-02-04' at time zone 'America/New_York'),
  'deadline is New York midnight on the start date');
select public._assert(public._try($$insert into public.season_event_sets (season, set_key, name) values (2027, 'signature', 'Hack Open')$$) is not null, 'a commissioner cannot edit the season list');
reset role;

set role authenticated;
select public._as('authenticated', 'bob.tier@example.com', 'bbbb0000-0000-4000-8000-0000000000b1');
select public.claim_profile('Bob Tier');
update _who set profile_id = (select id from public.my_profile) where who = 'bob';
reset role;

insert into public.pool_memberships (pool_id, profile_id, role, status, joined_at)
select id, (select profile_id from _who where who = 'bob'), 'member', 'active', now()
from _made where kind = 'maj';

insert into public.golf_events (tour, calendar_year, season, datagolf_event_id, name, is_major)
values ('pga', 2027, 2027, 14, 'Masters Tournament', true);

insert into public.golf_predictions (event_id, dg_id, player_name, win_pct)
select (select id from public.golf_events where datagolf_event_id = 14 and calendar_year = 2027),
       n, 'P' || lpad(n::text, 2, '0'), (13 - n)::numeric / 100
from generate_series(1, 12) n;

set role authenticated;
select public._as('authenticated', 'bob.tier@example.com', 'bbbb0000-0000-4000-8000-0000000000b1');
select public._assert(
  public._try($$select public.build_tier_field((select id from _made where kind = 'sig'), (select id from public.tier_pool_events where pool_id = (select id from _made where kind = 'maj') limit 1))$$) is not null,
  'a non-member cannot build another pool');
select public._as('authenticated', 'alice.tier@example.com', 'bbbb0000-0000-4000-8000-0000000000a1');
select public._assert(
  public.build_tier_field(
    (select id from _made where kind = 'maj'),
    (select id from public.tier_pool_events where pool_id = (select id from _made where kind = 'maj') and datagolf_event_id = 14)
  ) = 12,
  'twelve golfers are tiered from win odds');
select public._assert(
  (select player_name from public.tier_field_tiers where tier = 1 order by rank_in_field limit 1) = 'P01',
  'tier 1 starts with the shortest odds');
select public._assert(
  (select count(*) from public.tier_field_tiers where tier = 1 and pool_event_id = (select id from public.tier_pool_events where pool_id = (select id from _made where kind = 'maj') and datagolf_event_id = 14)) = 2,
  'six tiers of two');

-- Bob cannot file a tier-2 golfer under tier 1.
select public._as('authenticated', 'bob.tier@example.com', 'bbbb0000-0000-4000-8000-0000000000b1');
select public._assert(
  public._try($$
    insert into public.tier_picks (pool_id, profile_id, pool_event_id, tier, slot, player_name)
    select (select id from _made where kind = 'maj'),
           (select profile_id from _who where who = 'bob'),
           (select id from public.tier_pool_events where pool_id = (select id from _made where kind = 'maj') and datagolf_event_id = 14),
           1, 1, player_name
    from public.tier_field_tiers
    where tier = 2
    order by rank_in_field
    limit 1
  $$) like '%not in this tier%',
  'a pick has to come from that tier');
reset role;

-- Commissioner files both cards while picks are open.
set role authenticated;
select public._as('authenticated', 'alice.tier@example.com', 'bbbb0000-0000-4000-8000-0000000000a1');
insert into public.tier_picks (pool_id, profile_id, pool_event_id, tier, slot, player_name, dg_id)
select (select id from _made where kind = 'maj'),
       (select profile_id from _who where who = 'alice'),
       t.pool_event_id, t.tier, 1, t.player_name, t.dg_id
from public.tier_field_tiers t
where t.rank_in_field % 2 = 1;
insert into public.tier_picks (pool_id, profile_id, pool_event_id, tier, slot, player_name, dg_id)
select (select id from _made where kind = 'maj'),
       (select profile_id from _who where who = 'bob'),
       t.pool_event_id, t.tier, 1, t.player_name, t.dg_id
from public.tier_field_tiers t
where t.rank_in_field % 2 = 0;
select public._assert(public._try($$select public.build_tier_field((select id from _made where kind = 'maj'), (select pool_event_id from public.tier_picks limit 1))$$) like '%tiers stay%', 'an ordinary rebuild does not wipe cards');
select public._assert(public._try($$select public.rebuild_tier_field((select id from _made where kind = 'maj'), (select pool_event_id from public.tier_picks limit 1), 'nope')$$) like '%event name%', 'the event name has to be typed');
select public._assert(
  (public.update_tier_rules((select id from _made where kind = 'maj'), '{"tier_count":4,"scores_that_count":5,"tiebreaker":"total","score_mode":"money"}'::jsonb) ->> 'layout_refused') = 'true',
  'a layout change is refused without rejecting the other rules');
select public._assert((select settings ->> 'tier_count' from public.pools where id = (select id from _made where kind = 'maj')) = '6', 'tiers stay once cards exist');
select public._assert((select settings ->> 'scores_that_count' from public.pools where id = (select id from _made where kind = 'maj')) = '5', 'how many count still saved');
select public._assert((select settings ->> 'tiebreaker' from public.pools where id = (select id from _made where kind = 'maj')) = 'total', 'tiebreaker still saved');
select public._assert((select settings ->> 'score_mode' from public.pools where id = (select id from _made where kind = 'maj')) = 'money', 'scoring mode still saved');
select public._assert((select settings ? 'layout_refused' from public.pools where id = (select id from _made where kind = 'maj')) = false, 'the refusal flag is not stored on the pool');
select public.update_tier_rules((select id from _made where kind = 'maj'), '{"tier_count":6,"picks_per_tier":1,"scores_that_count":4,"tiebreaker":"next_best","score_mode":"finish"}'::jsonb);
reset role;

insert into public.golf_event_results (event_id, dg_id, player_name, finish_position, made_cut)
select (select id from public.golf_events where datagolf_event_id = 14 and calendar_year = 2027),
       n,
       'P' || lpad(n::text, 2, '0'),
       (array[1, 8, 2, 9, 3, 10, 4, 11, 5, 12, null, null]::integer[])[n],
       n <= 10
from generate_series(1, 12) n;

set role authenticated;
select public._as('authenticated', 'bob.tier@example.com', 'bbbb0000-0000-4000-8000-0000000000b1');
select public._assert((select start_date from public.tier_pool_events where pool_id = (select id from _made where kind = 'maj') and datagolf_event_id = 14) = date '2027-04-08', 'Masters date is copied onto the pool');
select public._assert((select start_date from public.season_event_sets where season = 2027 and datagolf_event_id = 11) = date '2027-03-11', 'Players starts March 11');
select public._assert((select end_date from public.season_event_sets where season = 2027 and datagolf_event_id = 100) = date '2027-07-18', 'The Open ends July 18');
select public._assert((select count(*) from public.tier_picks where profile_id = (select profile_id from _who where who = 'alice')) = 0, 'a member cannot read another card before the start');
select public._assert((select count(*) from public.tier_picks where profile_id = (select profile_id from _who where who = 'bob')) = 6, 'a member can read their own card');
reset role;
select set_config('request.jwt.claims', '', false);
update public.tier_pool_events
   set start_date = current_date - 1
 where pool_id = (select id from _made where kind = 'maj') and datagolf_event_id = 14;
set role authenticated;
select public._as('authenticated', 'bob.tier@example.com', 'bbbb0000-0000-4000-8000-0000000000b1');
select public._assert((select count(*) from public.tier_picks where profile_id = (select profile_id from _who where who = 'alice')) = 6, 'a member can read every card after the start');
reset role;
select set_config('request.jwt.claims', '', false);
update public.tier_pool_events
   set start_date = date '2027-04-08'
 where pool_id = (select id from _made where kind = 'maj') and datagolf_event_id = 14;
set role authenticated;
select public._as('authenticated', 'bob.tier@example.com', 'bbbb0000-0000-4000-8000-0000000000b1');
select public._assert((select count(*) from public.tier_picks where profile_id = (select profile_id from _who where who = 'alice')) = 0, 'moving the start back hides the other cards');
select public._assert(
  (select season_score from public.tier_standings((select id from _made where kind = 'maj')) where profile_id = (select profile_id from _who where who = 'alice')) = 10,
  'best 4 of the favorites is 10');
select public._assert(
  (select season_score from public.tier_standings((select id from _made where kind = 'maj')) where profile_id = (select profile_id from _who where who = 'bob')) = 38,
  'best 4 of the longshots is 38');
select public._assert(
  (select season_rank from public.tier_standings((select id from _made where kind = 'maj')) where profile_id = (select profile_id from _who where who = 'alice')) = 1,
  'lower total ranks first');
select public._assert(
  (select events::text from public.tier_standings((select id from _made where kind = 'maj')) where profile_id = (select profile_id from _who where who = 'alice')) not like '%P01%',
  'standings do not name golfers');

select public._as('authenticated', 'chad@example.com', (select uid from _who where who = 'chad'));
select public._assert((select count(*) from public.tier_picks) = 0, 'an outsider cannot read tier picks');
select public._assert((select count(*) from public.tier_pool_events where pool_id = (select id from _made where kind = 'maj')) = 0, 'an outsider cannot read the pool events');
select public._assert(public._try($$select * from public.tier_standings((select id from _made where kind = 'maj'))$$) is not null, 'an outsider cannot load standings');

select public._as('authenticated', 'alice.tier@example.com', 'bbbb0000-0000-4000-8000-0000000000a1');
update public.tier_pool_events
   set pick_deadline = now() - interval '1 hour'
 where pool_id = (select id from _made where kind = 'maj') and datagolf_event_id = 14;
select public._as('authenticated', 'bob.tier@example.com', 'bbbb0000-0000-4000-8000-0000000000b1');
select public._assert(
  public._try($$
    update public.tier_picks
       set player_name = 'P02'
     where profile_id = (select profile_id from _who where who = 'bob') and tier = 1
  $$) like '%closed%',
  'a member cannot change a pick after the deadline');
select public._as('authenticated', 'alice.tier@example.com', 'bbbb0000-0000-4000-8000-0000000000a1');
update public.tier_picks
   set player_name = (
     select player_name from public.tier_field_tiers
     where tier = 1 and rank_in_field % 2 = 0
     limit 1
   )
 where profile_id = (select profile_id from _who where who = 'bob') and tier = 1;
select public._assert(
  (select count(*) from public.pick_audit_log where table_name = 'tier_picks' and pool_id = (select id from _made where kind = 'maj')) >= 1,
  'an admin change after the deadline is logged');
select public._assert((select count(*) from public.tier_picks where profile_id = (select profile_id from _who where who = 'bob')) = 6, 'the commissioner can still read the card');

select public._assert(
  (select count(*) from public.tier_pool_events where pool_id = (select id from _made where kind = 'sig') and datagolf_event_id = 11) = 1,
  'The Players is on a new signature pool');
select public._assert(
  public._try($$select public.add_tier_pool_event((select id from _made where kind = 'sig'), (select id from public.season_event_sets where season = 2027 and datagolf_event_id = 11))$$) like '%already%',
  'The Players is not added a second time');
select public._as('authenticated', 'bob.tier@example.com', 'bbbb0000-0000-4000-8000-0000000000b1');
select public._assert(
  public._try($$select public.rebuild_tier_field((select id from _made where kind = 'maj'), (select id from public.tier_pool_events where pool_id = (select id from _made where kind = 'maj') and datagolf_event_id = 14), 'Masters Tournament')$$) like '%commissioners%',
  'a member cannot wipe the cards');
select public._as('authenticated', 'alice.tier@example.com', 'bbbb0000-0000-4000-8000-0000000000a1');
select public.update_tier_rules((select id from _made where kind = 'maj'), '{"tier_count":6,"picks_per_tier":1,"scores_that_count":4,"tiebreaker":"next_best","score_mode":"money"}'::jsonb);
reset role;
update public.golf_event_results
   set earnings = case when finish_position is null then 999999 else finish_position * 1000 end
 where event_id = (select id from public.golf_events where datagolf_event_id = 14 and calendar_year = 2027);
set role authenticated;
select public._as('authenticated', 'bob.tier@example.com', 'bbbb0000-0000-4000-8000-0000000000b1');
select public._assert(
  (select season_score from public.tier_standings((select id from _made where kind = 'maj')) where profile_id = (select profile_id from _who where who = 'bob')) = 42000,
  'money mode keeps the four biggest checks and a missed cut is zero');
select public._assert(
  (select season_rank from public.tier_standings((select id from _made where kind = 'maj')) where profile_id = (select profile_id from _who where who = 'bob')) = 1,
  'higher money ranks first');
select public._as('authenticated', 'alice.tier@example.com', 'bbbb0000-0000-4000-8000-0000000000a1');
select public._assert(
  public.rebuild_tier_field(
    (select id from _made where kind = 'maj'),
    (select id from public.tier_pool_events where pool_id = (select id from _made where kind = 'maj') and datagolf_event_id = 14),
    'Masters Tournament'
  ) = 12,
  'the commissioner can rebuild tiers by typing the event name');
select public._assert((select count(*) from public.tier_picks where pool_id = (select id from _made where kind = 'maj')) = 0, 'the rebuild wiped every card for that event');
select public._assert((select count(*) from public.tier_field_rebuilds where event_name = 'Masters Tournament' and picks_wiped = 12) = 1, 'the rebuild records who wiped the cards');
reset role;

-- Catalog edits do not rewrite a pool that already copied the old date.
set role authenticated;
select public._as('authenticated', 'kjbialek@gmail.com', (select uid from _who where who = 'kyle'));
update public.season_event_sets
   set start_date = date '2027-06-05'
 where season = 2027 and datagolf_event_id = 23 and set_key = 'signature';
select public._assert((select start_date from public.season_event_sets where season = 2027 and datagolf_event_id = 23) = date '2027-06-05', 'platform admin can edit the season list');
reset role;
select public._assert(
  (select start_date from public.tier_pool_events where pool_id = (select id from _made where kind = 'sig') and datagolf_event_id = 23) = date '2027-06-03',
  'an existing pool keeps the dates it was created with');

set role anon;
select public._as('anon', null, null);
select public._assert(public._try('select count(*) from public.tier_picks') is not null, 'anon cannot read picks');
select public._assert(public._try('select count(*) from public.season_event_sets') is not null, 'anon cannot read the season list');
reset role;

select 'tier pool assertions passed';
