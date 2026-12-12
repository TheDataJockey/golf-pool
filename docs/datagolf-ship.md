# DataGolf history — what Kyle runs

Checked read-only against project `iijfldracspwgezcwhtg` on 12 Dec 2026. This pull request does not apply SQL, deploy a function, change a secret, or edit cron.

## Migration history (verified, do not repair the live database)

`supabase_migrations.schema_migrations` has exactly these versions and no others. Four of the five files already matched the stored statement byte for byte. The fifth matched after the comment restore described below.

| Version | Name | File |
| --- | --- | --- |
| `20261208140029` | phase0_security | `supabase/migrations/20261208140029_phase0_security.sql` |
| `20261208174159` | multipool_phase2 | `supabase/migrations/20261208174159_multipool_phase2.sql` |
| `20261209001406` | open_pool_creation | `supabase/migrations/20261209001406_open_pool_creation.sql` |
| `20261210150000` | golf_history | `supabase/migrations/20261210150000_golf_history.sql` |
| `20261210150100` | pool_season_history | `supabase/migrations/20261210150100_pool_season_history.sql` |

Do not run `migration repair` on the live project. Do not re-apply these files. `supabase db push` from this repo only sends a migration whose version is not in that list.

`20261209001406_open_pool_creation.sql` still contains the sentence "Not applied to the live project by this file." That sentence is part of the statement that was applied. Leave the file alone. Editing it would make the repo differ from the live history.

`20261208174159_multipool_phase2.sql` had been edited after it was applied. The only difference was the comment that names the down script: the live statement says `supabase/rollback/20261209120000_multipool_phase2_down.sql`, and git had been updated to `20261208174159`. No executable SQL differed. This PR puts that comment back so the file matches the stored statement. The down script in this repo is still `supabase/rollback/20261208174159_multipool_phase2_down.sql`. Do not run either down script against the live database.

A local database that was migrated under the old filenames needs its history rewritten before `db push`. That repair is local only:

```sh
supabase migration repair --status reverted 20261208143000
supabase migration repair --status reverted 20261209120000
supabase migration repair --status reverted 20261210120000
supabase migration repair --status applied 20261208140029
supabase migration repair --status applied 20261208174159
supabase migration repair --status applied 20261209001406
```

The live project does not need `migration repair`.

## Migrations already on the live database

`golf_history` and `pool_season_history` are already recorded. Do not run them again. The season-history file replaces that year's snapshot if it is applied a second time.

There is no new migration in this pull request.

## Ship this pull request

1. Deploy `get-live-positions` only. Leave `verify_jwt` on, which is what `supabase/config.toml` already says.
2. Do not apply SQL, do not run `migration repair` on the live project, do not change Vault or cron, and do not run the backfill.
3. On the next live tournament, confirm job 16 is not answered with 401. The two shapes are under `get-live-positions` below.
4. Deploy the web app only if the production build still invokes `get-live-positions`. The app in this repo re-reads `weekly_field`.

## Deploy functions

The list in this section is the earlier history rollout. This pull request deploys `get-live-positions` only. Those earlier deploys used `verify_jwt` on (that is how `supabase/config.toml` is set):

- `get-field`
- `get-live-positions`
- `sync-earnings`
- `sync-schedule`
- `backfill-golf-history` (new)

Do not deploy `send-tag-notification` or `send-admin-notification` from this repo.

`get-live-positions` has `verify_jwt` on. The browser does not call it. Open Mookie's Pool tabs re-read `weekly_field`. The function also refuses a bearer that is not exactly `SUPABASE_SERVICE_ROLE_KEY` or a value in `SUPABASE_SECRET_KEYS`, before it claims a refresh or calls DataGolf. The public anon key is in that refused set. A refused call is `401` with `{ "error": "not authorized" }` and does not touch the database.

The live cron job `refresh-live-positions` (job 16) is already scheduled `*/5 11-23 * * 4,5,6,0`. It sends Vault secret `edge_cron_key` as `Authorization: Bearer`. That secret is an `sb_secret_` key (the name and the key type were checked; the value was not printed). Do not reschedule the job and do not paste the key into git. While no tournament is on, the job's `where exists` matches nothing. On 11 Dec 2026 those runs succeeded with `0 rows` and did not call the function, so this check did not see a live HTTP status.

Supabase's current docs say `verify_jwt` only accepts a JWT, and an `sb_secret_` key in `Authorization` fails before the function runs. An earlier note in this file said that key passes. Those disagree, and there was no live call to settle it. After you deploy `get-live-positions`, the next live round is the check:

- `{ "error": "not authorized" }` means the request reached this function and the bearer did not match an injected secret. `edge_cron_key` has to be one of the project's secret keys, which the platform injects as `SUPABASE_SECRET_KEYS`. Do not copy the value into a file.
- A platform `Invalid JWT` that never enters the function means the gateway rejected the non-JWT secret. Keep `verify_jwt` on. Point the cron bearer at the legacy service-role JWT through Vault (the function accepts it because that JWT is `SUPABASE_SERVICE_ROLE_KEY`). Do not put the key in SQL text or in git.

CORS allows `https://baggersgolf.com`, `https://baggers-golf-demo.vercel.app`, and `http` or `https` on `localhost` and `127.0.0.1`. Any other origin gets no `Access-Control-Allow-Origin`. OPTIONS is answered in the function before the auth check. The app does not call this function from the browser. If the platform starts rejecting OPTIONS before the function runs, that does not affect the cron or the open tabs.

The live job already has this shape. It is here so the bearer name is visible. Do not run it again:

```sql
select cron.unschedule('refresh-live-positions');
select cron.schedule(
  'refresh-live-positions',
  '*/5 11-23 * * 4,5,6,0',
  $$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'project_url')
           || '/functions/v1/get-live-positions',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'edge_cron_key')
    ),
    body := '{}'::jsonb
  )
  where exists (
    select 1 from public.tournaments t
    where t.start_date <= (timezone('America/New_York', now()))::date
      and t.end_datetime >= now()
  );
  $$
);
```

Do not run that `cron.schedule` again. Job 16 is already that job, and it already reads `edge_cron_key`. The block shows the shape that is live. In the SQL above, `edge_cron_key` is the Vault name, not the key.

That is every 5 minutes from 11:00 to 23:59 UTC, Thursday through Sunday, and only when a pool event is actually on. Six DataGolf calls per run is about 1.2 calls a minute. The function also returns immediately when no round is live, and it skips DataGolf when a refresh already landed in the last 3 minutes.

Jobs 8, 9, 10, 14, and 15 already call `get-field` and `sync-earnings` with the same `edge_cron_key` bearer. Leave them. `get-field` returns before DataGolf unless an event is live or starts within 4 days. `sync-earnings` and `sync-schedule` return before DataGolf unless an event ended in the last 14 days. Those three still accept any JWT the gateway accepts, including the public anon key. They are not called from the browser. `datagolf_reserve` stops every DataGolf caller, including them, at 40 requests in a rolling minute (DataGolf suspends the key for 5 minutes at 45). A follow-up can put the same service-secret check on them. This PR does not, so a mistake in that check cannot stop Monday's field or earnings jobs.

Then deploy the web app so open Mookie's Pool tabs stop calling `get-live-positions` and only re-read `weekly_field`.

## Backfill

After the migrations and the function deploy:

```sh
SUPABASE_URL=https://iijfldracspwgezcwhtg.supabase.co \
SUPABASE_SERVICE_ROLE_KEY='the sb_secret_ key' \
node scripts/backfill-golf-history.mjs
```

The script never prints the key. It prints the discovered event count and the call estimate, then repeats until the queue is empty. It is safe to stop and run again. Whether an `sb_secret_` bearer passes `verify_jwt` is the open question in the `get-live-positions` section above. This pull request does not run the backfill.

## Follow-up deploy

This list is the earlier history deploy, not the ship list for this pull request. This pull request deploys `get-live-positions` only. The functions below were the set to redeploy so the duplicate-row fix, the 2024–2026 coordinates, the weather fallback, and the OPTIONS preflight are what is live. Keep `verify_jwt` on.

- `backfill-golf-history`
- `get-field`
- `get-live-positions`
- `sync-earnings`
- `sync-schedule`
- `send-pool-invites`
- `send-pick-request`

`send-weekly-results` in this repo is still the hello-world template. Redeploy it only if that template is what is already live. Do not deploy `send-tag-notification` or `send-admin-notification`.

## Backfill re-run

Job 17 is the paused `backfill-golf-history` cron. After the follow-up function deploy, reset weather, then turn the job back on. The first call loads 2024–2026 course coordinates from `get-schedule` when `datagolf_sync_state` has no `schedule-locations` row. 2022 and 2023 are not requested. DataGolf returns 400 for those seasons, and a 400 is logged and skipped (`get-schedule <year> is not offered`) instead of failing the run.

Schedule rows have no year field. The calendar year saved on `golf_course_locations` is the year in `start_date` when that date is present, because that is the year on the backfill queue. When the row has no date either, the season that was requested is used.

Predictions for the 2020 PGA Championship list the same player twice. Every batch upsert now drops duplicate conflict keys first (the row with more filled fields, or the later row when they are equal), so that statement no longer returns `ON CONFLICT DO UPDATE command cannot affect row a second time`.

Run this in the SQL editor before resuming. It marks events that have no stored round weather as not done. Events that already have weather rows are left alone.

```sql
update public.datagolf_backfill_event b
set weather_done = false,
    last_error = null,
    updated_at = now()
where b.weather_done = true
  and not exists (
    select 1
    from public.golf_events e
    join public.golf_round_weather w on w.event_id = e.id
    where e.tour = b.tour
      and e.calendar_year = b.calendar_year
      and e.datagolf_event_id = b.datagolf_event_id
  );
```

Resume the paused job:

```sql
select cron.alter_job(17, active := true);
```

Watch the queue:

```sql
select count(*) as remaining
from public.datagolf_backfill_event
where rounds_done = false
   or predictions_done = false
   or weather_done = false;
```

When `remaining` is 0, remove job 17 so it stops calling DataGolf:

```sql
select cron.unschedule(17);
```

Schedule notes land on `datagolf_sync_state.note` where `job = 'schedule-locations'`. To force the coordinate load again, delete that row and resume. Do not leave job 17 running after the queue is empty.

Scope: the five most recent PGA Tour seasons in DataGolf's event list, plus Masters (event 14), PGA Championship (33), U.S. Open (26), and The Open (100) back to the earliest year on that list. Rounds and strokes gained come from `historical-raw-data/rounds` (majors from 1983, PGA Tour from 2004). Pre-tournament archive odds are requested only for 2020 and later. Earnings and FedExCup points are requested only for 2025 and later, because that is the year range DataGolf documents for `historical-event-data/events`. Older finishes still come from the rounds feed. Odds history and DFS feeds are not called.

A planning estimate, before the live event list is known: about 340–400 events, about 700–900 DataGolf calls, about 20–25 minutes of request time at 40 per minute, and about 35–50 minutes of wall clock with database writes. Open-Meteo is one call per event that has coordinates (direct from `get-schedule` for 2024–2026, or a same-course fallback for an older year). Those calls are not part of the DataGolf limit. The script sleeps 5 minutes if DataGolf answers 429.

`get-schedule` coordinates are stored per event and year. An event with no row for that exact year can use latitude and longitude from the same event in 2024–2026 when the course names are the same venue: abbreviations (`GC`, `CC`), sponsor prefixes (`Arnold Palmer's Bay Hill`), a city suffix, and a course listed inside a semicolon-separated host string. A different course does not match. Oakmont is not Pinehurst, South is not North, and Royal Birkdale is not Royal Troon. When two different pins both match, the event is skipped instead of picking one. Another year's dates are never used. If that event's own start date was not saved, the backfill reads `event_completed` from the rounds feed (one call) and treats the event as Thursday–Sunday. If the course still does not match, weather is skipped, the reason stays on `datagolf_backfill_event.last_error`, and the course is added to `golf_course_match_misses`. Coordinates already stored on that event's `golf_events` row are used as-is.

Going forward, `get-field` stores this week's pre-tournament odds and skill ratings. `sync-earnings` stores rounds, archive odds, and weather for events that just finished.

## Poll log

`datagolf_poll_log` gets one row per DataGolf HTTP call: endpoint, event id, year, time, status, row count, content hash, and `changed`. The first response that actually contains rows is `changed`, and so is any later hash change. Rows older than 180 days are deleted inside `datagolf_record_poll`.

```sql
select * from public.v_datagolf_first_change order by endpoint, weekday_et, hour_et;
```

`weekday_et` is 0–6 (Sunday–Saturday) and `hour_et` is the hour in America/New_York. That is the view to use when deciding whether Monday earnings really land between 8 AM and 1 PM ET.

## Past seasons CSV

Columns:

| Column | Required | Notes |
| --- | --- | --- |
| season_year | yes | 2024 |
| pool_slug | yes | must match `pools.slug` |
| member_name | yes | display name. Not looked up in profiles. |
| week_number | for a pick | blank on a standings-only row |
| tournament_name | for a pick | |
| golfer_name | for a pick | blank means this row is only a season total |
| finish_position | no | |
| earnings | no | pick earnings. `$` and commas are fine. |
| place | no | used when `golfer_name` is blank |
| total_earnings | no | used when `golfer_name` is blank. Otherwise the total is the sum of that member's pick earnings. |

```sh
SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... \
node scripts/import-pool-season.mjs scripts/pool-season-example.csv
```

Importing the same year again replaces that season's saved standings and picks. Members of the pool can open Past seasons and tap a year.

## Weather terms

Checked 9 Dec 2026.

- Historical API: `https://archive-api.open-meteo.com/v1/archive`. No API key.
- Licence page (https://open-meteo.com/en/licence): API data is CC BY 4.0. Attribution has to sit next to the data. The pick card links to https://open-meteo.com/ with the text "Weather data by Open-Meteo.com".
- Terms page (https://open-meteo.com/en/terms) describes the API as free for non-commercial use. Baggers is a private pool, so the free archive fits. A commercial product would need Open-Meteo's paid plan.
- Each event is one call: hourly temperature, humidity, precipitation, rain, wind speed, gusts, and direction, aggregated to a morning wave (7–11 local) and an afternoon wave (12–17 local).
- Call count is one per event that has a lat/long for that year. See the backfill estimate above. The free non-commercial cap is well above a few hundred calls.

## Help mail and auth replies

The app’s Help link opens `mailto:help@baggersgolf.com` with the subject “Baggers help” and a body that lists the person’s email, pool name, page, and app version. It does not include passwords or keys.

Invite mail and weekly pick requests are sent from `picks@baggersgolf.com` by the edge functions. Both now set Resend’s `reply_to` to `help@baggersgolf.com`. That starts working when those two functions are deployed. This change does not deploy them.

Signup, password-reset, and magic-link mail are sent by Supabase Auth, not those functions. The hosted Authentication → Emails → SMTP form has a sender address and no Reply-To field, so this repo cannot set it. To have replies to auth mail reach support, in the Supabase dashboard (do this yourself):

- Authentication → Emails → SMTP Settings: either send auth mail from `help@baggersgolf.com`, or keep the current sender and add a forward from that mailbox to `help@baggersgolf.com`.
- Do not change the live SMTP password or templates from a pull request. The HTML files in `supabase/auth-templates/` are still paste-in copies for the dashboard.

## Course aliases

Apply `supabase/migrations/20261212120000_course_match_aliases.sql` before deploying the functions that write weather. It does not call DataGolf and it does not change stored weather. Then deploy `backfill-golf-history` and `sync-earnings` with `verify_jwt` on. Do not reset `weather_done` for events that already have weather rows. An event that already has latitude and longitude on `golf_events` keeps that point.

Courses that still cannot be placed show up here after a weather pass:

```sql
select course, events, first_year, last_year, reason, candidates, last_seen_at
from public.v_golf_unmatched_courses
order by events desc, course;
```

An alias is a spelling plus a point, or a spelling plus the course name already stored for 2024–2026. It does not store dates. Weather keeps using the event's own start and end. Look up the pin before inserting one. The numbers below only show the shape of the statement.

```sql
insert into public.golf_course_aliases (alias_name, latitude, longitude, note)
values ('The Country Club', 42.210000, -71.150000, 'Brookline');

insert into public.golf_course_aliases (alias_name, canonical_name, note)
values ('Winged Foot GC', 'Winged Foot Golf Club', 'only helps once a covered year uses that name');
```

After the alias exists, re-queue only events that are on the miss list and have no weather rows. Leave every other event alone.

```sql
update public.datagolf_backfill_event b
set weather_done = false,
    last_error = null,
    updated_at = now()
where exists (
  select 1
  from public.golf_course_match_misses m
  where m.tour = b.tour
    and m.calendar_year = b.calendar_year
    and m.datagolf_event_id = b.datagolf_event_id
)
and not exists (
  select 1
  from public.golf_events e
  join public.golf_round_weather w on w.event_id = e.id
  where e.tour = b.tour
    and e.calendar_year = b.calendar_year
    and e.datagolf_event_id = b.datagolf_event_id
);
```

## Risks

- Job 16 already sends Vault `edge_cron_key` (`sb_secret_`) as the bearer, with `verify_jwt` on. Supabase's docs say that header fails the gateway check. This repo cannot confirm that from a live call: on 11 Dec 2026 the job returned `0 rows` because no tournament was on. Deploying `get-live-positions` from this PR does not change the cron. If the next live round 401s, use the two shapes in the ship section. Do not paste the key into git. Do not leave a backfill cron running after its queue is empty.
- `get-field`, `sync-earnings`, `sync-schedule`, and `backfill-golf-history` still accept the public anon JWT. They are not called from the browser. `datagolf_reserve` stops all of them at 40 requests a minute, under DataGolf's 45-per-minute suspension.
- The multipool migration file was restored to the statement stored on the live database. That edit does not run. Do not change the applied files again, and do not repair the live history.
- Duplicate players collapse to one row per conflict key. Two different people who share a DataGolf name would keep the fuller row. That is the same unique key the tables already have.
- A same-venue fallback copies lat/long from 2024–2026 when the course names match after abbreviations, sponsor prefixes, and layout words are accounted for. A renamed course that still does not match is listed in `v_golf_unmatched_courses` until an alias is added. A course that moved but kept the same name would reuse the later point. Two pins that both match are skipped. Another year's dates are not used. When the only date is `event_completed`, the start is treated as three days earlier (Thursday–Sunday). A weather-only re-run of an older event spends one extra rounds call to read that date.
- The first resumed backfill call spends up to three `get-schedule` requests (2024–2026) before it continues the queue. A 400 is recorded and not retried until the `schedule-locations` row is deleted.
- OPTIONS is answered inside the function, before DataGolf or Resend. POST still requires a bearer JWT. If the platform starts rejecting OPTIONS before the function runs, browser invites fail until that gateway check lets the preflight through.
- `sync-earnings` no longer walks every past event. History is the backfill's job. A pool event that ended more than 14 days ago and never got earnings will not be picked up by the Monday job.
- DataGolf's earnings endpoint is documented for 2025 and 2026 only. Older FedExCup points stay empty unless that feed grows.
- The first poll after deploy records "we saw rows", which is an upper bound if the data was already published. The weekday/hour view gets sharper after a few events of polling through the empty window.
- Open-Meteo non-commercial terms would not cover a paid product.
- Resetting `weather_done` re-queues events with no stored weather, including any Open-Meteo previously rejected. Those try once more and then stop, with the reason on `last_error`.
