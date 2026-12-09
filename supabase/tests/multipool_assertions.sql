-- Behavioral checks for 20261208174159_multipool_phase2.sql.
-- Run against a throwaway database that already has the post-Phase-0 schema and
-- data shaped like production (see run-multipool.sh and fixtures/). Never run against the live project.
-- Stops at the first failed check.

create or replace function public._assert(cond boolean, message text) returns void
language plpgsql as $$ begin if not coalesce(cond, false) then raise exception 'FAILED: %', message; end if; end; $$;

create or replace function public._as(role_name text, p_email text, p_sub uuid) returns void
language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('role', role_name, 'email', p_email, 'sub', p_sub)::text, false);
end; $$;

-- returns null if the statement succeeded, else the error text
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

-- ---- fixtures made as the table owner (no JWT) -----------------------------------
select set_config('request.jwt.claims', '', false);
insert into auth.users (id, email, email_confirmed_at) values
  ('aaaa0000-0000-4000-8000-0000000000a1', 'alice.new@example.com', now()),
  ('aaaa0000-0000-4000-8000-0000000000a2', 'unconfirmed@example.com', null);

-- an open tournament (future deadline, starts tomorrow) and use an existing closed one
insert into public.tournaments (id, week_number, name, purse, start_date, end_date, picks_locked, pick_deadline, is_pool_event, contest_scoring_method)
values ('99999999-9999-4999-8999-999999999999', 900, 'Test Open', 9000000, (case when current_date < date '2026-12-31' then current_date + 1 else date '2026-12-31' end), current_date + 4, false, now() + interval '2 days', true, 'original');
insert into public.pool_tournaments (pool_id, tournament_id)
select '00000000-0000-4000-8000-000000000001', '99999999-9999-4999-8999-999999999999';

select public._assert((select count(*) from public.pools) = 1, 'one pool after migration');
select public._assert((select count(*) from public.pool_memberships where pool_id = '00000000-0000-4000-8000-000000000001') = 7, 'seven members in pool 1');
select public._assert((select count(*) from public.profiles where auth_user_id is not null) = 7, 'all seven logins linked');
select public._assert((select count(*) from public.picks where pool_id = '00000000-0000-4000-8000-000000000001') = (select value from private.multipool_baseline where metric='picks'), 'all picks in pool 1');

-- leaderboard parity with the pre-migration sum per person
select public._assert(
  not exists (
    select 1 from (select bagger_id, sum(earnings) s from public.picks group by 1) a
    full join (select profile_id, season_total from public.v_pool_season_leaderboard where pool_id='00000000-0000-4000-8000-000000000001') b
      on a.bagger_id = b.profile_id
    where a.s is distinct from b.season_total),
  'leaderboard equals per-person pick totals');

-- ---- identities ---------------------------------------------------------------------
-- Kyle (platform admin), Brian (member of pool 1), Alice (new person)
create temp table _ids as
select (select id from public.profiles where lower(email) = 'kjbialek@gmail.com') as kyle,
       (select id from public.profiles where name = 'Brian') as brian,
       (select auth_user_id from public.profiles where lower(email) = 'kjbialek@gmail.com') as kyle_uid,
       (select auth_user_id from public.profiles where name = 'Brian') as brian_uid,
       (select auth_user_id from public.profiles where name = 'Chad') as chad_uid,
       (select email from public.profiles where name = 'Brian') as brian_email,
       (select email from public.profiles where name = 'Chad') as chad_email,
       (select email from public.profiles where lower(email) = 'kjbialek@gmail.com') as kyle_email;
grant select on _ids to authenticated, anon;


-- ---- anon sees nothing, can only preview an invite --------------------------------------
set role anon;
select public._as('anon', null, null);
select public._assert(public._try('select count(*) from public.picks') is not null, 'anon cannot read picks');
select public._assert(public._try('select count(*) from public.profiles') is not null, 'anon cannot read profiles');
select public._assert(public._try('select count(*) from public.profiles_safe') is not null, 'anon cannot read profiles_safe');
select public._assert(public._try('select count(*) from public.pools') is not null, 'anon cannot read pools');
select public._assert(public._try($$select * from public.pool_preview('nope')$$) is null, 'anon can call pool_preview');
reset role;

-- ---- Brian: a normal member of pool 1 -------------------------------------------------------
set role authenticated;
select public._as('authenticated', brian_email, brian_uid) from _ids;
select public._assert((select count(*) from public.picks) = 175, 'Brian sees pool 1 picks (all members)');
select public._assert((select count(*) from public.profiles_safe) = 7, 'Brian sees the 7 pool members only');
select public._assert((select count(*) from public.profiles_safe where email is not null) = 1, 'Brian sees only his own email');
select public._assert((select count(*) from public.profiles_safe where dob is not null or ghin_number is not null) <= 1, 'dob/ghin only for self');
select public._assert((select count(*) from public.v_my_pools) = 1, 'Brian has 1 pool');
select public._assert((select invite_code from public.v_my_pools) is null, 'Brian does not see the invite code');
select public._assert(public._try('select invite_code from public.pools') is not null, 'members cannot select pools.invite_code');
select public._assert((select count(*) from public.pools) = 1, 'Brian sees one pool');
select public._assert((select count(*) from public.pick_audit_log) = 0, 'Brian cannot read audit log');
select public._assert(public._try($$update public.profiles set is_platform_admin = true where id = (select brian from _ids)$$) is not null, 'cannot self-promote');
select public._assert(public._try($$update public.profiles set email = 'x@example.com' where id = (select brian from _ids)$$) is not null, 'cannot change own email');
select public._assert(public._try($$update public.pools set name = 'hijack'$$) is not null, 'no direct pool writes');
select public._assert(public._try($$insert into public.pool_memberships(pool_id, profile_id, role) select '00000000-0000-4000-8000-000000000001', brian, 'commissioner' from _ids$$) is not null, 'no direct membership writes');
select public._assert(public._try($$select public.update_pool('00000000-0000-4000-8000-000000000001', 'hijack')$$) is not null, 'member cannot update pool');
select public._assert(public._try($$select public.pool_set_member('00000000-0000-4000-8000-000000000001', (select brian from _ids), 'commissioner')$$) is not null, 'member cannot promote self');
select public._assert(public._try($$select public.create_pool('Brian Pool', 2026)$$) is not null, 'Brian cannot create pools until enabled');
-- own pick in the open week works, someone else's does not
select public._assert(public._try($$insert into public.picks (bagger_id, tournament_id, golfer_name, datagolf_name, pool_id) select brian, '99999999-9999-4999-8999-999999999999', 'Test Golfer', 'Golfer, Test', '00000000-0000-4000-8000-000000000001' from _ids$$) is null, 'Brian picks in pool 1');
select public._assert(public._try($$insert into public.picks (bagger_id, tournament_id, golfer_name, pool_id) select kyle, '99999999-9999-4999-8999-999999999999', 'Other Golfer', '00000000-0000-4000-8000-000000000001' from _ids$$) is not null, 'cannot pick for someone else');
select public._try($$update public.picks set earnings = 1000000 where tournament_id = '99999999-9999-4999-8999-999999999999'$$);
select public._assert((select earnings from public.picks where tournament_id = '99999999-9999-4999-8999-999999999999') = 0, 'earnings cannot be self-set');
reset role;

-- ---- Kyle: platform admin; enables Alice to create pools --------------------------------------
set role authenticated;
select public._as('authenticated', kyle_email, kyle_uid) from _ids;
select public._assert((select is_platform_admin from public.my_profile), 'Kyle is platform admin');
select public._assert((select count(*) from public.profiles_safe) = 7, 'Kyle sees all profiles');
select public._assert((select count(*) from public.profiles_safe where email is not null) = 7, 'Kyle sees emails');
select public._assert((select count(*) from public.v_my_pools where invite_code is not null) = 1, 'Kyle (commissioner) sees invite code');
reset role;

-- Alice signs up (new login, unknown email)
set role authenticated;
select public._as('authenticated', 'alice.new@example.com', 'aaaa0000-0000-4000-8000-0000000000a1');
select public._assert((select count(*) from public.profiles_safe) = 0, 'Alice sees no one before claiming');
select public.claim_profile('Alice');
select public._assert((select name from public.my_profile) = 'Alice', 'claim_profile created Alice');
select public._assert((select count(*) from public.profiles_safe where name = 'Alice') = 1, 'claim is idempotent');
select public._assert(public._try($$select public.claim_profile('Alice again')$$) is null, 'claim twice is fine');
select public._assert((select count(*) from public.profiles_safe where lower(email) = 'alice.new@example.com') = 1, 'still one Alice');
select public._assert(public._try($$select public.create_pool('Alice League', 2026)$$) is not null, 'Alice blocked until Kyle enables');
reset role;

-- unconfirmed email cannot claim
set role authenticated;
select public._as('authenticated', 'unconfirmed@example.com', 'aaaa0000-0000-4000-8000-0000000000a2');
select public._assert(public._try($$select public.claim_profile('X')$$) is not null, 'unconfirmed email cannot claim');
reset role;

-- Kyle flips the switch (SQL editor / admin screen)
select set_config('request.jwt.claims', '', false);
update public.profiles set can_create_pools = true where lower(email) = 'alice.new@example.com';

-- Alice creates pool 2 and is its commissioner
set role authenticated;
select public._as('authenticated', 'alice.new@example.com', 'aaaa0000-0000-4000-8000-0000000000a1');
create temp table _p2 as select public.create_pool('Alice League', 2026) as id;
grant select on _p2 to authenticated;
select public._assert((select count(*) from public.v_my_pools where role = 'commissioner' and invite_code is not null) = 1, 'Alice commissions pool 2 and sees its code');
select public._assert((select count(*) from public.picks) = 0, 'Alice sees none of pool 1 picks');
select public._assert((select count(*) from public.pools) = 1, 'Alice sees only her pool');
select public._assert((select count(*) from public.pool_tournaments where pool_id = (select id from _p2)) = (select count(*) from public.tournaments where extract(year from start_date) = 2026), 'pool 2 calendar seeded for 2026');
select public._assert(public._try($$select public.pool_add_member('00000000-0000-4000-8000-000000000001', 'x@example.com')$$) is not null, 'Alice cannot add to pool 1');
select public._assert(public._try($$select public.leave_pool((select id from _p2))$$) is not null, 'sole commissioner cannot leave');
reset role;

-- Alice invites Brian by link: Brian joins
create temp table _code as select invite_code from public.pools where id = (select id from _p2);
grant select on _code to authenticated, anon;
set role anon;
select public._as('anon', null, null);
select public._assert((select count(*) from public.pool_preview((select invite_code from _code))) = 1, 'preview by code works for anon');
select public._assert((select count(*) from public.pool_preview('wrong')) = 0, 'wrong code previews nothing');
reset role;
set role authenticated;
select public._as('authenticated', brian_email, brian_uid) from _ids;
select public.join_pool((select invite_code from _code));
select public._assert((select count(*) from public.v_my_pools) = 2, 'Brian now has 2 pools (switcher shows)');
select public._assert((select count(*) from public.picks) = 176, 'Brian sees 176 picks (pool 1 + his new pool-1 test pick)');
select public._assert((select count(*) from public.profiles_safe) = 8, 'Brian sees pool 1 members + Alice');
-- same person, same golfer, same week, different pool
select public._assert(public._try($$insert into public.picks (bagger_id, tournament_id, golfer_name, datagolf_name, pool_id) select brian, '99999999-9999-4999-8999-999999999999', 'Test Golfer', 'Golfer, Test', (select id from _p2) from _ids$$) is null, 'Brian can pick the same golfer in pool 2');
select public._assert(public._try($$insert into public.picks (bagger_id, tournament_id, golfer_name, pool_id) select brian, '99999999-9999-4999-8999-999999999999', 'Dup Golfer', '00000000-0000-4000-8000-000000000001' from _ids$$) is not null, 'one pick per week per pool');
reset role;

-- Pool 1 and pool 2 stay separate for Alice
set role authenticated;
select public._as('authenticated', 'alice.new@example.com', 'aaaa0000-0000-4000-8000-0000000000a1');
select public._assert((select count(*) from public.picks) = 1, 'Alice sees only pool 2 picks (Brian pick)');
select public._assert((select count(*) from public.profiles_safe where email is not null) = 2, 'Alice sees emails of herself and her member Brian');
select public._assert((select count(*) from public.profiles_safe where dob is not null or ghin_number is not null) = 0, 'Alice does not see dob/ghin');
select public._assert((select count(*) from public.profiles_safe where name = 'Kyle') = 0, 'Alice does not see Kyle');
-- commissioner late entry for Brian in pool 2: closed by moving the pool deadline into the past
update public.pool_tournaments set pick_deadline = now() - interval '1 hour'
 where pool_id = (select id from _p2) and tournament_id = '99999999-9999-4999-8999-999999999999';
select public._assert(public._try($$update public.pool_tournaments set pick_deadline = now() + interval '30 days' where pool_id = (select id from _p2) and tournament_id = '99999999-9999-4999-8999-999999999999'$$) is not null, 'deadline cannot be pushed past opening day');
select public._assert(public._try($$update public.picks set golfer_name = 'Late Golfer' where pool_id = (select id from _p2) and tournament_id = '99999999-9999-4999-8999-999999999999'$$) is null, 'commissioner edits after deadline');
select public._assert((select count(*) from public.pick_audit_log where pool_id = (select id from _p2)) = 1, 'late entry logged with pool id');
select public._try($$update public.picks set golfer_name = 'Hack' where pool_id = '00000000-0000-4000-8000-000000000001'$$);
select public._assert((select count(*) from public.picks where golfer_name = 'Hack') = 0, 'Alice cannot touch pool 1 picks');
reset role;

-- Brian cannot pick in pool 2 after the pool deadline, but still can in pool 1
set role authenticated;
select public._as('authenticated', brian_email, brian_uid) from _ids;
select public._try($$update public.picks set golfer_name = 'Brian Late' where pool_id = (select id from _p2)$$);
select public._assert((select count(*) from public.picks where golfer_name = 'Brian Late') = 0, 'Brian blocked after pool 2 deadline');
select public._assert(public._try($$update public.picks set golfer_name = 'Test Golfer 2' where pool_id = '00000000-0000-4000-8000-000000000001' and tournament_id = '99999999-9999-4999-8999-999999999999'$$) is null, 'Brian update runs');
select public._assert((select count(*) from public.picks where golfer_name = 'Test Golfer 2') = 1, 'Brian can still change pool 1 pick');
select public._assert((select count(*) from public.pick_audit_log) = 0, 'Brian cannot read audit log in pool 2');
reset role;

-- Removed members lose access, history stays
set role authenticated;
select public._as('authenticated', 'alice.new@example.com', 'aaaa0000-0000-4000-8000-0000000000a1');
select public.pool_set_member((select id from _p2), (select brian from _ids), null, 'removed');
reset role;
set role authenticated;
select public._as('authenticated', brian_email, brian_uid) from _ids;
select public._assert((select count(*) from public.v_my_pools) = 1, 'removed from pool 2: switcher hides');
select public._assert((select count(*) from public.picks where pool_id = (select id from _p2)) = 0, 'removed member sees nothing of pool 2');
select public._assert(public._try($$select public.join_pool((select invite_code from _code))$$) is not null, 'removed member cannot rejoin by code');
reset role;
select public._assert((select count(*) from public.picks where pool_id = (select id from _p2)) = 1, 'removed member pick history kept');

-- Platform admin can still see and fix any pool, logged
set role authenticated;
select public._as('authenticated', kyle_email, kyle_uid) from _ids;
select public._assert((select count(*) from public.pools) = 2, 'Kyle sees both pools');
select public._assert((select count(*) from public.picks where pool_id = (select id from _p2)) = 1, 'Kyle sees pool 2 picks');
reset role;

-- Service role (sync-earnings/get-live-positions) settles every pool at once
set role service_role;
select public._as('service_role', null, null);
update public.picks set earnings = 12345, finish_position = 7 where tournament_id = '99999999-9999-4999-8999-999999999999';
reset role;
select public._assert((select count(distinct pool_id) from public.picks where tournament_id = '99999999-9999-4999-8999-999999999999' and earnings = 12345) = 2, 'settlement hits both pools');

-- Mookie's Pool tables are untouched and still readable
set role authenticated;
select public._as('authenticated', chad_email, chad_uid) from _ids;
select public._assert((select count(*) from public.contest_members_safe) = 14, 'contest members unchanged');
select public._assert((select count(*) from public.contest_picks) = 210, 'contest picks unchanged');
reset role;

-- Baseline unchanged for existing data
select public._assert((select count(*) from public.contest_members) = 14 and (select count(*) from public.posts) = 1, 'existing data intact');
select 'multipool assertions passed' as result;
