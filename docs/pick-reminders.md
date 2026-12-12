# Pick reminders

Three emails, all America/New_York, for each season pool that has reminders on. Each one links to that pool's pick page (`/pick?bagger=…&week=…&pool=…`). Replies go to help@baggersgolf.com. There is no text message.

Nothing sends until both switches are on and the hourly job is scheduled. This file does not turn those on.

## When a note goes out

The job is hourly, at minute 5 (`5 * * * *`). Most runs send nothing. Each kind is sent once per member per event. A later run sees the send row and skips.

Round 1 is `tournaments.start_date`. A normal event starts Thursday. For any other start day, Wednesday means the calendar day before round 1, and Monday means the Monday of that week (the Monday before round 1).

| Kind | Who | When |
| --- | --- | --- |
| Field is set | Every opted-in member, including people who already picked | The first daytime run on or after that Monday, once `weekly_field` has this event. If the field is not in yet, the next daytime run after it lands. Stops when round 1's calendar day begins. |
| Morning reminder | Opted-in members who have not picked | 9:00–11:59 AM Eastern the day before round 1. For a Thursday start, that is Wednesday morning. |
| Last call | Opted-in members who still have not picked | 6:00–6:59 PM Eastern that same day. For a Thursday start, that is Wednesday at 6 PM. The :05 job hits this at 6:05 PM. |

Daytime means 7:00 AM through 8:59 PM Eastern. Nothing sends from 9:00 PM through 6:59 AM. Nothing sends after the pick deadline, for a locked event, or for Mookie's Pool. A person in two pools can get one set of notes per pool. Opting out stops every pool.

The morning window has three hourly chances (9:05, 10:05, 11:05). The 6 PM last call has one. A failed send is retried on a later run while that window is still open. A claim that never finished is retried after 15 minutes. The field note can still go out on Tuesday or Wednesday morning if Monday had no field. Resend's idempotency key is `pick-reminder/<pool>/<profile>/<tournament>/<kind>` and lasts 24 hours, so a retry does not deliver a second copy.

## Switches

Both default to off.

- Site: `private.pool_limits.pick_reminders_enabled`. The job returns immediately while this is false.
- Pool: `pools.pick_reminders_enabled`. A commissioner turns it on from Admin → Members. One click.
- Person: on until they stop it. My Profile has one button. The email link `https://baggersgolf.com/reminders/off?token=…` works without signing in. One-click unsubscribe from a mail client posts to the `unsubscribe-pick-reminders` function.

The profile control stays hidden until this migration is applied, because `my_profile` does not have the column yet.

## Ship

Do this by hand. Do not point it at a scratch database. Confirm `20261209001406_open_pool_creation.sql` is already on the project, because this migration adds a column to `private.pool_limits`.

1. Apply `supabase/migrations/20261212130000_pick_reminders.sql`. That does not schedule a job and does not send mail.
2. Deploy `send-pick-reminders` (`verify_jwt` on) and `unsubscribe-pick-reminders` (`verify_jwt` off). Do not deploy the other functions from this repo as part of this.
3. Deploy the web app so Admin Members, My Profile, and `/reminders/off` are live.
4. Confirm both switches are still off:

```sql
select pick_reminders_enabled from private.pool_limits;
select name, pick_reminders_enabled from public.pools;
```

5. Optional dry run. It returns counts only and does not mail anyone. Use the same Vault bearer the live crons already use. While the site switch is off, a normal call returns `{ "reason": "off" }`. A dry run still counts the pools that are on:

```sql
select net.http_post(
  url := (select decrypted_secret from vault.decrypted_secrets where name = 'project_url')
         || '/functions/v1/send-pick-reminders',
  headers := jsonb_build_object(
    'Content-Type', 'application/json',
    'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'sb_secret')
  ),
  body := '{"dry_run":true}'::jsonb
);
```

Use the Vault name that already holds the `sb_secret_` key if it is not `sb_secret`. Do not paste the key into git.

6. A commissioner opens Admin → Members and turns reminders on for that pool. Still no mail: the site switch is off and the job is not scheduled.
7. Schedule the job only after the function is deployed. `project_url` and the Vault secret must already exist. This is the same shape as the live-positions job. Any role that can log in to the database can read the secret while the request sits in `net.http_request_queue`.

```sql
select cron.schedule(
  'send-pick-reminders',
  '5 * * * *',
  $$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'project_url')
           || '/functions/v1/send-pick-reminders',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'sb_secret')
    ),
    body := '{}'::jsonb
  );
  $$
);
```

The job runs every hour, including at night. Night runs return without sending.

8. Turn the site switch on when mail should start:

```sql
update private.pool_limits set pick_reminders_enabled = true;
```

To stop every pool on the next run:

```sql
update private.pool_limits set pick_reminders_enabled = false;
```

A run that already passed the check can finish that pass. To remove the schedule: `select cron.unschedule('send-pick-reminders');`

The function reads `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, and `RESEND_API_KEY`. Those already exist for the other mailers. No new secret.

## Check on a throwaway database

```
PGHOST=/tmp PGPORT=5432 PGUSER=postgres sh supabase/tests/run-pick-reminders.sh
```

Never point that script at the live project.
