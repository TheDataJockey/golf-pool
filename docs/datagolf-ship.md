# DataGolf history — what Kyle runs

Nothing in this change was applied to the live Supabase project or to production. The steps below are the whole rollout.

## Migration filenames already on the live database

The live `schema_migrations` versions do not match the old filenames. This branch renames the files so `supabase db push` will not try to run them again.

| Live version (already applied) | File now |
| --- | --- |
| `20261208140029` phase0_security | `supabase/migrations/20261208140029_phase0_security.sql` |
| `20261208174159` multipool_phase2 | `supabase/migrations/20261208174159_multipool_phase2.sql` |
| `20261209001406` open_pool_creation | `supabase/migrations/20261209001406_open_pool_creation.sql` |

Do not run those three files again. The open-pool file still has an old header line that says "Not applied". That line is stale. The live database already has that version.

A local database that was migrated under the old filenames needs its history rewritten before `db push`:

```sh
supabase migration repair --status reverted 20261208143000
supabase migration repair --status reverted 20261209120000
supabase migration repair --status reverted 20261210120000
supabase migration repair --status applied 20261208140029
supabase migration repair --status applied 20261208174159
supabase migration repair --status applied 20261209001406
```

The live project does not need `migration repair`.

## New migrations

Apply these two, in order, on the live database when you are ready. They do not call DataGolf.

```sh
supabase db push
```

Or run the files in the SQL editor:

1. `supabase/migrations/20261210150000_golf_history.sql`
2. `supabase/migrations/20261210150100_pool_season_history.sql`

The second file snapshots 2026 standings and picks for every pool that already has 2026 picks. It skips events the pool marked as not counting. Running it again replaces that snapshot.

## Deploy functions

Deploy these with `verify_jwt` on (that is how `supabase/config.toml` is set):

- `get-field`
- `get-live-positions`
- `sync-earnings`
- `sync-schedule`
- `backfill-golf-history` (new)

Do not deploy `send-tag-notification` or `send-admin-notification` from this repo.

`get-live-positions` on the live project currently has JWT verification off. After this deploy it requires a JWT. The browser no longer calls it. The cron job must send a real JWT in `Authorization`, not the `sb_secret` key. A secret key is not a JWT, so the platform returns 401 before the function runs.

The cron commands in `cron.job` currently store a secret key in the job SQL. Move that credential to Vault, then rotate the key. Do not paste it into git.

Suggested cron, after the Vault secrets `project_url` and `edge_service_jwt` exist (`edge_service_jwt` is the legacy service-role JWT):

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
      'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'edge_service_jwt')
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

That is every 5 minutes from 11:00 to 23:59 UTC, Thursday through Sunday, and only when a pool event is actually on. Six DataGolf calls per run is about 1.2 calls a minute. The function also returns immediately when no round is live, and it skips DataGolf when a refresh already landed in the last 3 minutes.

Point `get-field`, `sync-earnings`, and `sync-schedule` at the same Vault JWT. `get-field` returns before DataGolf unless an event is live or starts within 4 days. `sync-earnings` and `sync-schedule` return before DataGolf unless an event ended in the last 14 days.

Then deploy the web app so open Mookie's Pool tabs stop calling `get-live-positions` and only re-read `weekly_field`.

## Backfill

After the migrations and the function deploy:

```sh
SUPABASE_URL=https://iijfldracspwgezcwhtg.supabase.co \
SUPABASE_SERVICE_ROLE_KEY='the legacy service-role JWT' \
node scripts/backfill-golf-history.mjs
```

The script prints the discovered event count and the call estimate, then repeats until the queue is empty. It is safe to stop and run again.

Scope: the five most recent PGA Tour seasons in DataGolf's event list, plus Masters (event 14), PGA Championship (33), U.S. Open (26), and The Open (100) back to the earliest year on that list. Rounds and strokes gained come from `historical-raw-data/rounds` (majors from 1983, PGA Tour from 2004). Pre-tournament archive odds are requested only for 2020 and later. Earnings and FedExCup points are requested only for 2025 and later, because that is the year range DataGolf documents for `historical-event-data/events`. Older finishes still come from the rounds feed. Odds history and DFS feeds are not called.

A planning estimate, before the live event list is known: about 340–400 events, about 700–900 DataGolf calls, about 20–25 minutes of request time at 40 per minute, and about 35–50 minutes of wall clock with database writes. Open-Meteo is one call per event that has coordinates for that year (expected about 120–220 if `get-schedule` covers 2022–2026, fewer if older seasons 404). Those calls are not part of the DataGolf limit. The script sleeps 5 minutes if DataGolf answers 429.

`get-schedule` coordinates are stored per event and year. A major that changes courses does not reuse another year's lat/long. Events without coordinates are skipped for weather and not retried.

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

## Risks

- Deploy `get-live-positions` with JWT verification on before the cron sends a JWT, and live scores stop updating until the cron is fixed. The 3-minute claim and the off-season return are in the function either way.
- `sync-earnings` no longer walks every past event. History is the backfill's job. A pool event that ended more than 14 days ago and never got earnings will not be picked up by the Monday job.
- DataGolf's earnings endpoint is documented for 2025 and 2026 only. Older FedExCup points stay empty unless that feed grows.
- The first poll after deploy records "we saw rows", which is an upper bound if the data was already published. The weekday/hour view gets sharper after a few events of polling through the empty window.
- Open-Meteo non-commercial terms would not cover a paid product.
