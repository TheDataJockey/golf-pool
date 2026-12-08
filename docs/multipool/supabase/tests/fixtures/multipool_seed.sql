-- Synthetic data shaped like the live project on Dec 8, 2026
-- (7 people, 33 events, 175 picks, 14 contest members, 210 contest picks, 1 post). No real people.
-- Kyle's row uses the platform-admin address the migration looks for.
insert into public.tournaments (id, week_number, name, purse, start_date, end_date, picks_locked, pick_deadline, is_pool_event, contest_scoring_method, datagolf_event_id)
select gen_random_uuid(), w, 'Event ' || w, 9000000, date '2026-02-01' + (w * 7), date '2026-02-04' + (w * 7),
       w <= 25, (date '2026-02-01' + (w * 7))::timestamptz - interval '1 day', w not in (7, 14, 21), 'original', 1000 + w
from generate_series(1, 33) w;

insert into public.baggers (id, name, email, created_at, avatar_url, dob, ghin_number, driver, pools, is_active)
select ('00000000-0000-4000-8000-0000000001' || lpad(i::text, 2, '0'))::uuid, n, e, now() - (i || ' days')::interval, '⛳',
       date '1980-01-01' + i, 'GHIN' || i, 'Driver ' || i, array['main', 'contest'], true
from (values (1,'Kyle','kjbialek@gmail.com'),(2,'Brian','brian@example.com'),(3,'Chad','chad@example.com'),(4,'Dad','dad@example.com'),
             (5,'Dan','dan@example.com'),(6,'Devo','devo@example.com'),(7,'Nate','nate@example.com')) v(i, n, e);

insert into public.picks (bagger_id, tournament_id, golfer_name, datagolf_name, earnings, finish_position, submitted_at)
select b.id, t.id, 'Golfer ' || right(b.id::text, 2) || '-' || t.week_number, 'Golfer, ' || right(b.id::text, 2) || '-' || t.week_number,
       t.week_number * 1000 + right(b.id::text, 2)::int * 100, 1 + (t.week_number % 30), t.start_date
from public.baggers b join public.tournaments t on t.week_number <= 25;

insert into public.contest_members (id, name, email, bagger_id, pools)
select ('00000000-0000-4000-8000-0000000002' || lpad(i::text, 2, '0'))::uuid, 'Contest ' || i,
       case when i <= 7 then (select email from public.baggers where right(id::text, 2)::int = i)
            when i in (13, 14) then null else 'contest' || i || '@example.com' end,
       case when i <= 7 then (select id from public.baggers where right(id::text, 2)::int = i) end, array['contest']
from generate_series(1, 14) i;

insert into public.contest_picks (member_id, tournament_id, golfer_name, tiebreaker)
select m.id, t.id, 'Contest Golfer ' || g, case when g = 1 then -10 end
from (select id from public.contest_members order by name limit 12) m
join public.tournaments t on t.week_number between 1 and 4
cross join generate_series(1, 5) g
limit 210;

insert into public.posts (bagger_name, content, category, reactions) values ('Kyle', 'Welcome to the pool', 'general', '{}');
