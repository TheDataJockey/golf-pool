# Pick reminders

Members who have not picked yet get two emails before the deadline. Each email has one link to that pool's pick page (`/pick?bagger=…&week=…&pool=…`). Replies go to help@baggersgolf.com.

Nothing sends until both switches are on and the hourly job is scheduled. This file does not turn those on.

## When a note goes out

The job is hourly, at minute 5 (`5 * * * *`), America/New_York. Most runs send nothing. Each kind is sent once; a later run in the same window sees the send row and skips.

Deadlines in this pool are 8:00 AM Eastern (13:00 UTC in winter). A warning three hours before that would be about 5:00 AM, so the second note is the evening before instead.

| Kind | When |
| --- | --- |
| Morning before | 9:00–11:59 AM Eastern on the calendar day before the deadline. For a Thursday 8:00 AM deadline, that is Wednesday morning. |
| Last call, early deadline | 7:00–8:59 PM Eastern on the calendar day before, when a 2–5 hour warning would fall before 7:00 AM. That is the usual 8:00 AM deadline. |
| Last call, later deadline | 2 hours up to 5 hours before the deadline, and only between 7:00 AM and 9:00 PM Eastern. A Wednesday 6:00 PM deadline gets this Wednesday afternoon. |

Nothing sends from 9:00 PM through 6:59 AM Eastern, after the deadline, after the person has picked, or for a locked event. Mookie's Pool is not included. A person in two pools can get one pair of notes per pool. Opting out stops every pool.

If the job misses a whole window, that note is skipped. The other window can still send. A failed send is retried on a later run while the window is still open. A claim that never finished is retried after 15 minutes. Resend's idempotency key is `pick-reminder/<pool>/<profile>/<tournament>/<kind>` and lasts 24 hours, so that retry does not deliver a second copy.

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
