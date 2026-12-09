-- Checks for 20261209001406_open_pool_creation.sql, after the phase 2 migration.
-- Throwaway database only. Stops at the first failure.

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

select public._assert((select count(*) from public.pool_memberships where pool_id = '00000000-0000-4000-8000-000000000001') = 7, 'pool 1 still has its 7 members');
select public._assert((select max_members_per_pool from private.pool_limits) = 100, 'member cap default');
select public._assert((select max_pools_per_user from private.pool_limits) = 20, 'pool cap default');
select public._assert((select max_invites_per_day from private.pool_limits) = 50, 'invite cap default');

insert into auth.users (id, email, email_confirmed_at) values
  ('aaaa0000-0000-4000-8000-0000000000a1', 'alice.new@example.com', now()),
  ('aaaa0000-0000-4000-8000-0000000000b1', 'bob.guest@example.com', now());

create temp table _who as
select
  (select auth_user_id from public.profiles where name = 'Brian') as brian_uid,
  (select auth_user_id from public.profiles where name = 'Chad') as chad_uid;
grant select on _who to authenticated;

-- A brand-new confirmed account is not placed in Baggers or any other pool.
set role authenticated;
select public._as('authenticated', 'alice.new@example.com', 'aaaa0000-0000-4000-8000-0000000000a1');
select public.claim_profile('Alice');
select public._assert((select can_create_pools from public.my_profile) = false, 'flag stays off');
select public._assert((select count(*) from public.v_my_pools) = 0, 'plain sign-up joins no pool');
select public._assert(public._try($$select public.create_pool('Tuesday Night', 2026)$$) is null, 'Alice can create without the flag');
select public._assert((select role from public.v_my_pools where name = 'Tuesday Night') = 'commissioner', 'creator is commissioner');
reset role;
select public._assert((select count(*) from public.pool_memberships where pool_id = '00000000-0000-4000-8000-000000000001') = 7, 'creating a pool did not touch Baggers');

update private.pool_limits set max_pools_per_user = 2, max_members_per_pool = 10, max_invites_per_day = 2;

set role authenticated;
select public._as('authenticated', 'alice.new@example.com', 'aaaa0000-0000-4000-8000-0000000000a1');
select public._assert(public._try($$select public.create_pool('Wednesday League', 2026)$$) is null, 'second pool allowed');
select public._assert(public._try($$select public.create_pool('Thursday League', 2026)$$) like '%up to 2 pools%', 'third pool hits the cap');

create temp table _pool as
select id from public.pools where name = 'Tuesday Night';
grant select on _pool to authenticated;

select public._assert(
  (select public.prepare_pool_invites((select id from _pool), array['bob.guest@example.com', 'not-an-email', 'bob.guest@example.com', 'cara.guest@example.com']))
    = '[{"email":"bob.guest@example.com","outcome":"send"},{"email":"not-an-email","outcome":"invalid"},{"email":"bob.guest@example.com","outcome":"duplicate"},{"email":"cara.guest@example.com","outcome":"send"}]'::jsonb,
  'invites dedupe and validate');
select public._assert(
  (select public.prepare_pool_invites((select id from _pool), array['drew.guest@example.com'])) -> 0 ->> 'outcome' = 'daily_limit',
  'third send hits the daily cap');
reset role;

update private.pool_limits set max_invites_per_day = 10, max_members_per_pool = 2;
delete from public.pool_invite_sends;

set role authenticated;
select public._as('authenticated', 'alice.new@example.com', 'aaaa0000-0000-4000-8000-0000000000a1');
select public._assert(
  (select public.prepare_pool_invites((select id from _pool), array['erin.guest@example.com', 'fran.guest@example.com']))
    = '[{"email":"erin.guest@example.com","outcome":"send"},{"email":"fran.guest@example.com","outcome":"pool_full"}]'::jsonb,
  'member cap stops the extra invite');
select public._assert(public._try($$insert into public.pool_invites (pool_id, email, invited_by) select id, 'hack@example.com', (select id from public.my_profile) from _pool$$) is not null, 'no direct invite writes');
reset role;

-- Another member cannot see Alice's invites. The invitee can.
set role authenticated;
select public._as('authenticated', 'brian@example.com', (select brian_uid from _who));
select public._assert((select count(*) from public.pool_invites) = 0, 'Brian cannot see another pool''s invites');
reset role;

set role authenticated;
select public._as('authenticated', 'chad@example.com', (select chad_uid from _who));
select public._assert((select count(*) from public.pool_invites) = 0, 'Chad cannot see the invites');
reset role;

reset role;
create temp table _join as select invite_code from public.pools where name = 'Tuesday Night';
grant select on _join to authenticated;

set role authenticated;
select public._as('authenticated', 'bob.guest@example.com', 'aaaa0000-0000-4000-8000-0000000000b1');
select public.claim_profile('Bob');
select public._assert((select count(*) from public.pool_invites) = 1, 'Bob sees only his invite');
select public._assert((select email from public.pool_invites) = 'bob.guest@example.com', 'Bob sees his own address');
select public.join_pool((select invite_code from _join));
select public._assert((select status from public.pool_invites where email = 'bob.guest@example.com') = 'accepted', 'joining accepts the invite');
select public._assert((select membership_status from public.v_my_pools) = 'active', 'Bob is a member');
reset role;

set role anon;
select public._as('anon', null, null);
select public._assert(public._try('select count(*) from public.pool_invites') is not null, 'anon cannot read invites');
reset role;

select public._assert((select count(*) from public.pool_memberships where pool_id = '00000000-0000-4000-8000-000000000001') = 7, 'Baggers membership unchanged at the end');

select 'create-pool assertions passed';
