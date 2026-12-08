-- Behavioral checks for the Phase 0 migration. Runs against the
-- throwaway database built by phase0_fixture.sql. Fails the psql
-- session on the first broken check.

insert into public.tournaments (id, week_number, name, purse, picks_locked, pick_deadline, contest_scoring_method)
values
  ('11111111-1111-1111-1111-111111111111', 1, 'Open', 1000000, false, now() + interval '2 days', 'original'),
  ('22222222-2222-2222-2222-222222222222', 2, 'Closed', 1000000, false, now() - interval '2 days', 'original'),
  ('33333333-3333-3333-3333-333333333333', 3, 'Locked', 1000000, true, now() + interval '2 days', 'original');

insert into public.baggers (id, name, email, ghin_number, dob, driver, created_at)
values
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Kyle', 'kjbialek@gmail.com', 'SECRET-ADMIN', '1980-01-01', 'Admin Driver', now() - interval '3 days'),
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'Member', 'member@example.com', 'SECRET-MEMBER', '1990-02-02', 'Member Driver', now() - interval '2 days'),
  ('cccccccc-cccc-cccc-cccc-cccccccccccc', 'Other', 'other@example.com', 'SECRET-OTHER', '1991-03-03', 'Other Driver', now() - interval '1 day');

insert into public.contest_members (id, name, email, ghin_number, created_at)
values
  ('dddddddd-dddd-dddd-dddd-dddddddddddd', 'Kyle', 'kjbialek@gmail.com', 'SECRET-ADMIN', now() - interval '3 days'),
  ('eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee', 'Member', 'member@example.com', 'SECRET-MEMBER', now() - interval '2 days'),
  ('ffffffff-ffff-ffff-ffff-ffffffffffff', 'Other', 'other@example.com', 'SECRET-OTHER', now() - interval '1 day');

-- Seed a closed-week pick as the table owner (no JWT), the way a
-- service migration would. Member and anon checks come afterwards.
select set_config('request.jwt.claims', '', false);
insert into public.picks (id, bagger_id, tournament_id, golfer_name, earnings, finish_position)
values (
  '10101010-1010-1010-1010-101010101010',
  'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
  '22222222-2222-2222-2222-222222222222',
  'Closed Golfer',
  12000,
  4
);

insert into public.contest_picks (id, member_id, tournament_id, golfer_name, tiebreaker)
values
  ('20202020-2020-2020-2020-202020202020', 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee', '11111111-1111-1111-1111-111111111111', 'Open Contest Golfer', -12),
  ('30303030-3030-3030-3030-303030303030', 'ffffffff-ffff-ffff-ffff-ffffffffffff', '22222222-2222-2222-2222-222222222222', 'Closed Contest Golfer', -10);

create or replace function public._assert(cond boolean, message text)
returns void
language plpgsql
as $$
begin
  if not cond then
    raise exception '%', message;
  end if;
end;
$$;

-- Identity helpers are session GUCs, so they survive into SET ROLE.
create or replace function public._jwt(role_name text, email text, subject uuid)
returns void
language plpgsql
as $$
begin
  perform set_config(
    'request.jwt.claims',
    json_build_object('role', role_name, 'email', email, 'sub', subject)::text,
    false
  );
end;
$$;

select public._assert(private.is_admin() = false, 'empty jwt must not be admin');
select public._assert(private.is_trusted_writer(), 'postgres with no jwt is a trusted writer');
select public._jwt('authenticated', 'member@example.com', 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb');
select public._assert(private.is_admin() = false, 'member jwt must not be admin');
select public._assert(private.is_trusted_writer() = false, 'member jwt must not be a trusted writer');
select public._jwt('authenticated', 'kjbialek@gmail.com', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa');
select public._assert(private.is_admin(), 'owner jwt must be admin');
select public._assert(private.is_trusted_writer() = false, 'admin jwt is not the service role');
select public._jwt('service_role', '', '00000000-0000-0000-0000-000000000000');
select public._assert(private.is_trusted_writer(), 'service role jwt is a trusted writer');
select public._assert(private.is_admin() = false, 'service role is not the admin');
select set_config('request.jwt.claims', '', false);

-- anon is blocked from writes and from PII --------------------------------
select public._jwt('anon', '', '00000000-0000-0000-0000-000000000000');
set role anon;

do $$
begin
  begin
    insert into public.picks (bagger_id, tournament_id, golfer_name)
    values ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', '11111111-1111-1111-1111-111111111111', 'Anon Golfer');
    raise exception 'anon inserted a pick';
  exception when insufficient_privilege then
    null;
  end;

  begin
    update public.picks set golfer_name = 'Anon Edit' where id = '10101010-1010-1010-1010-101010101010';
    raise exception 'anon updated a pick';
  exception when insufficient_privilege then
    null;
  end;

  begin
    insert into public.contest_picks (member_id, tournament_id, golfer_name)
    values ('eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee', '11111111-1111-1111-1111-111111111111', 'Anon Contest');
    raise exception 'anon inserted a contest pick';
  exception when insufficient_privilege then
    null;
  end;

  begin
    perform email from public.baggers;
    raise exception 'anon read baggers.email';
  exception when insufficient_privilege then
    null;
  end;

  begin
    perform ghin_number from public.contest_members;
    raise exception 'anon read contest_members.ghin_number';
  exception when insufficient_privilege then
    null;
  end;
end $$;

do $$
declare
  names int;
  leaked int;
  picks int;
begin
  select count(*) into names from public.baggers_safe where name in ('Kyle', 'Member', 'Other');
  select count(*) into leaked from public.baggers_safe where email is not null or ghin_number is not null or dob is not null;
  select count(*) into picks
  from public.picks p
  join public.baggers_safe b on b.id = p.bagger_id
  where b.name = 'Member';
  perform public._assert(names = 3, 'anon leaderboard directory is missing names');
  perform public._assert(leaked = 0, 'anon saw member PII on baggers_safe');
  perform public._assert(picks = 1, 'anon could not join picks to display names');
end $$;

reset role;

-- member: own pick before the deadline, nothing after, no one else's row --
select public._jwt('authenticated', 'member@example.com', 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb');
set role authenticated;

do $$
declare
  n int;
  own_email text;
  other_ghin text;
  other_driver text;
begin
  insert into public.picks (bagger_id, tournament_id, golfer_name, datagolf_name)
  values ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', '11111111-1111-1111-1111-111111111111', 'Open Golfer', 'Golfer, Open');

  update public.picks
    set golfer_name = 'Open Golfer Revised', earnings = 999999, finish_position = 1
    where bagger_id = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'
      and tournament_id = '11111111-1111-1111-1111-111111111111';
  get diagnostics n = row_count;
  perform public._assert(n = 1, 'member could not revise an open pick');

  perform public._assert(
    (select earnings = 0 and finish_position is null and golfer_name = 'Open Golfer Revised'
       from public.picks
      where tournament_id = '11111111-1111-1111-1111-111111111111'
        and bagger_id = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'),
    'member was able to write earnings or a finish'
  );

  begin
    insert into public.picks (bagger_id, tournament_id, golfer_name)
    values ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', '22222222-2222-2222-2222-222222222222', 'Late Golfer');
    raise exception 'member inserted after the deadline';
  exception
    when insufficient_privilege then
      null;
    when raise_exception then
      if sqlerrm = 'member inserted after the deadline' then
        raise;
      end if;
  end;

  begin
    insert into public.picks (bagger_id, tournament_id, golfer_name)
    values ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', '33333333-3333-3333-3333-333333333333', 'Locked Golfer');
    raise exception 'member inserted while picks are locked';
  exception
    when insufficient_privilege then
      null;
    when raise_exception then
      if sqlerrm = 'member inserted while picks are locked' then
        raise;
      end if;
  end;

  update public.picks
    set golfer_name = 'Sneaky Late'
    where id = '10101010-1010-1010-1010-101010101010';
  get diagnostics n = row_count;
  perform public._assert(n = 0, 'member updated a pick after the deadline');

  begin
    insert into public.picks (bagger_id, tournament_id, golfer_name)
    values ('cccccccc-cccc-cccc-cccc-cccccccccccc', '11111111-1111-1111-1111-111111111111', 'Stolen Pick');
    raise exception 'member inserted a pick for someone else';
  exception
    when insufficient_privilege then
      null;
    when raise_exception then
      if sqlerrm = 'member inserted a pick for someone else' then
        raise;
      end if;
  end;

  update public.picks
    set golfer_name = 'Stolen Late'
    where bagger_id = 'cccccccc-cccc-cccc-cccc-cccccccccccc';
  get diagnostics n = row_count;
  perform public._assert(n = 0, 'member updated someone else''s pick');

  insert into public.contest_picks (member_id, tournament_id, golfer_name, tiebreaker)
  values ('eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee', '11111111-1111-1111-1111-111111111111', 'Member Extra', -8);

  delete from public.contest_picks
    where id = '20202020-2020-2020-2020-202020202020';
  get diagnostics n = row_count;
  perform public._assert(n = 1, 'member could not delete their own contest pick before the deadline');

  delete from public.contest_picks
    where id = '30303030-3030-3030-3030-303030303030';
  get diagnostics n = row_count;
  perform public._assert(n = 0, 'member deleted someone else''s contest pick');

  begin
    insert into public.contest_picks (member_id, tournament_id, golfer_name)
    values ('eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee', '22222222-2222-2222-2222-222222222222', 'Late Contest');
    raise exception 'member inserted a contest pick after the deadline';
  exception
    when insufficient_privilege then
      null;
    when raise_exception then
      if sqlerrm = 'member inserted a contest pick after the deadline' then
        raise;
      end if;
  end;

  begin
    insert into public.baggers (name, email) values ('Newbie', 'newbie@example.com');
    raise exception 'member added a bagger';
  exception when insufficient_privilege or raise_exception then
    if sqlerrm = 'member added a bagger' then
      raise;
    end if;
  end;

  update public.baggers set ghin_number = 'SECRET-MEMBER-NEW'
    where id = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
  get diagnostics n = row_count;
  perform public._assert(n = 1, 'member could not update their own profile');

  begin
    update public.baggers set is_active = false
      where id = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
    raise exception 'member changed their own membership flag';
  exception when raise_exception then
    if sqlerrm = 'member changed their own membership flag' then
      raise;
    end if;
  end;

  update public.baggers set avatar_url = '🏌️'
    where id = 'cccccccc-cccc-cccc-cccc-cccccccccccc';
  get diagnostics n = row_count;
  perform public._assert(n = 1, 'member could not change a teammate avatar');

  begin
    update public.baggers set email = 'stolen@example.com'
      where id = 'cccccccc-cccc-cccc-cccc-cccccccccccc';
    raise exception 'member rewrote someone else''s email';
  exception when raise_exception then
    if sqlerrm = 'member rewrote someone else''s email' then
      raise;
    end if;
  end;

  select email, ghin_number into own_email, other_ghin
    from public.baggers_safe
    where id = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
  perform public._assert(own_email = 'member@example.com', 'member could not read their own email');

  select ghin_number, driver into other_ghin, other_driver
    from public.baggers_safe
    where id = 'cccccccc-cccc-cccc-cccc-cccccccccccc';
  perform public._assert(other_ghin is null and other_driver is null, 'member saw another member''s private profile');

  select count(*) into n
  from public.picks p
  join public.baggers_safe b on b.id = p.bagger_id
  where b.name is not null;
  perform public._assert(n >= 2, 'member leaderboard join failed');

  update public.tournaments
    set contest_scoring_method = 'standard_bet'
    where id = '11111111-1111-1111-1111-111111111111';
  get diagnostics n = row_count;
  perform public._assert(n = 1, 'member could not change the contest scoring method');

  begin
    update public.tournaments set purse = 1 where id = '11111111-1111-1111-1111-111111111111';
    raise exception 'member rewrote a tournament purse';
  exception when raise_exception then
    if sqlerrm = 'member rewrote a tournament purse' then
      raise;
    end if;
  end;

  begin
    insert into public.contest_scores (member_id, tournament_id, net_points)
    values ('eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee', '11111111-1111-1111-1111-111111111111', 1);
    raise exception 'member forged a contest score';
  exception when insufficient_privilege then
    null;
  end;

  select count(*) into n from public.pick_audit_log;
  perform public._assert(n = 0, 'a member''s own on-time pick was written to the audit log');
end $$;

reset role;

-- admin override after the deadline is allowed and logged ---------------
select public._jwt('authenticated', 'KJBIALEK@gmail.com', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa');
set role authenticated;

do $$
declare
  n int;
  old_golfer text;
  new_golfer text;
  actor text;
begin
  perform public._assert(
    (select count(*) = 3 from public.baggers_safe where ghin_number is not null),
    'admin could not see every GHIN'
  );
  perform public._assert(
    (select email from public.baggers_safe where id = 'cccccccc-cccc-cccc-cccc-cccccccccccc') = 'other@example.com',
    'admin could not see another member email'
  );

  update public.picks
    set golfer_name = 'Admin Override', earnings = 12000
    where id = '10101010-1010-1010-1010-101010101010';
  get diagnostics n = row_count;
  perform public._assert(n = 1, 'admin could not override a pick after the deadline');

  select old_value ->> 'golfer_name', new_value ->> 'golfer_name', actor_email
    into old_golfer, new_golfer, actor
  from public.pick_audit_log
  where row_id = '10101010-1010-1010-1010-101010101010'
    and action = 'update';
  perform public._assert(old_golfer = 'Closed Golfer', 'audit log lost the old pick');
  perform public._assert(new_golfer = 'Admin Override', 'audit log lost the new pick');
  perform public._assert(actor = 'kjbialek@gmail.com', 'audit log lost the admin email');

  delete from public.contest_picks where id = '30303030-3030-3030-3030-303030303030';
  get diagnostics n = row_count;
  perform public._assert(n = 1, 'admin could not delete a contest pick after the deadline');

  perform public._assert(
    (select count(*) = 1 from public.pick_audit_log
      where row_id = '30303030-3030-3030-3030-303030303030' and action = 'delete'),
    'admin contest-pick delete was not logged'
  );

  update public.baggers set is_active = false
    where id = 'cccccccc-cccc-cccc-cccc-cccccccccccc';
  get diagnostics n = row_count;
  perform public._assert(n = 1, 'admin could not change membership');
  update public.baggers set is_active = true
    where id = 'cccccccc-cccc-cccc-cccc-cccccccccccc';
end $$;

reset role;

-- service role can settle results after the deadline without an audit row
create temp table audit_snapshot as
  select count(*)::int as n from public.pick_audit_log;

select public._jwt('service_role', '', '00000000-0000-0000-0000-000000000000');
set role service_role;

update public.picks
  set finish_position = 8, earnings = 15000
  where id = '10101010-1010-1010-1010-101010101010';

reset role;
select set_config('request.jwt.claims', '', false);

do $$
declare
  after_count int;
begin
  select count(*) into after_count from public.pick_audit_log;
  perform public._assert(
    after_count = (select n from audit_snapshot),
    'service-role scoring was logged as an admin override'
  );
  perform public._assert(
    (select finish_position = 8 and earnings = 15000
       from public.picks
      where id = '10101010-1010-1010-1010-101010101010'),
    'service role could not update finish and earnings'
  );
end $$;

-- A second apply of the migration is covered by the shell runner.
select public._assert(true, 'phase 0 checks finished');
