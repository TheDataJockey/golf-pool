# Baggers Golf Pool

A season-long PGA Tour golf pick'em pool for a private group ("Baggers"), plus a secondary
side-contest called **Mookie's Pool**. Built as a single-page React app backed entirely by
Supabase (database, login, file storage, and a handful of small server-side functions) — there
is no separate backend server to run or deploy.

Live site: [baggersgolf.com](https://baggersgolf.com)

## What the two pools do

- **Main pool ("Baggers")** — every week, each bagger picks one PGA Tour golfer. That golfer's
  tournament earnings become the bagger's score for the week. A golfer can only be picked once
  per bagger per season, so you can't just keep picking whoever's hot.
- **Mookie's Pool ("the contest")** — a separate, harder game. Each member picks 5 golfers for
  the week; their best 4 finishes count (the worst one is dropped). Every pick's finish position
  gets adjusted by a points weighting based on that golfer's world ranking, so picking a famous
  favorite is penalized and picking an underdog is rewarded. Lowest total wins, like real golf
  scoring. The exact weighting scale used can differ week to week — see "Scoring in depth" below.

## Getting set up

```
npm install
npm run dev       # start a local dev server
npm run build     # build for production (outputs to dist/)
npm run lint      # check code style/quality
npm run test      # run the automated test suite
```

You'll also need a `.env` file (not committed to git) with:

```
VITE_SUPABASE_URL=<your Supabase project URL>
VITE_SUPABASE_ANON_KEY=<your Supabase anon/public key>
```

## Demo mode

A second build of the same app, for sharing. It shows every screen — leaderboards,
pick history, Mookie's Pool, the bulletin board, the emailed pick link, and the
admin tools — without signing into the real pool or changing any real data.

- **People are made up.** Names, emails (`@example.com`), birthdays, GHIN numbers,
  and every pick are generated. Nothing in the demo is a real member.
- **Golf is the real 2026 season** exported read-only from `tournaments`,
  `tournament_results`, and `weekly_field` (Datagolf's numbers, kept as stored,
  including The Open, whose results add up to about 78% of the purse).
- **The clock is frozen** at Tuesday, May 19, 2026, 15:00 UTC. The PGA Championship
  and every earlier pool event are complete. Picks are open for the next event,
  THE CJ CUP Byron Nelson. Later events stay on the schedule as upcoming. The
  fixture files still contain the full season, including events after that date.
- **Nothing is saved.** Making a pick, posting, or editing a profile changes the
  page until you reload. Reload starts over. The demo never reads or writes the
  live database and does not call Datagolf or Resend.

Sign in with one click. **View as Casey Morgan** is a member of two season pools
(Baggers sample and Weekend Warriors 2026) plus Mookie's Pool, so the pool
switcher is on the screen. **View as Jordan Hale** is the sample admin of the
first pool. **Sign in as Riley Park** is the commissioner of Weekend Warriors
only. The stand-alone pick link for Casey, for the open week, is:

`/pick?bagger=8540f520-354b-427f-a596-e6e57fc6e9c3&week=17&pool=baggers-sample`

### Run it locally

```
npm install
npm run dev:demo      # http://localhost:5173
npm run build:demo    # production demo bundle in dist/
npm run preview:demo  # serve that bundle
```

`npm run dev` and `npm run build` are unchanged. They do not set `VITE_DEMO_MODE`,
so they keep using the live Supabase project.

No Supabase keys are required for the demo. `.env.demo` sets `VITE_DEMO_MODE=true`
and blanks `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY` so a demo build cannot
embed the live project. Do not put real keys in `.env.demo`.

The open-week golfer list is the real CJ Cup field (the players in
`tournament_results` for that event), with live scores left blank because the
demo clock is before the first round. `weekly_field.json` is the raw table as
exported on 2026-12-08, which was Q-School rather than the CJ Cup, so the demo
does not use it as "this week." World ranks are not stored on
`tournament_results`, and the only rank snapshot in the database is that
Q-School field, so ranks are left blank on the pick list instead of being
copied from the wrong event. The weighting scale on Mookie's Pool is still the
one the app uses.

To refresh the golf files later (read-only; never prints the key):

```
SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... node scripts/export-demo-golf.mjs
node scripts/build-demo-fixtures.mjs
```

The export script selects only `tournaments`, `tournament_results`, and
`weekly_field`. Then the build script rewrites the made-up members and picks.

### Share it on Vercel without touching production

Use a **new** Vercel project pointed at this repo. Do not reuse the project
that serves baggersgolf.com, and do not attach that domain.

- Build command: `npm run build:demo`
- Output directory: `dist`
- Do **not** set `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, or any service-role
  key on that project. Do not copy the production environment variables over.
- Leave `VITE_DEMO_MODE` unset on the production project. Setting it there would
  turn the real site into the demo.

The demo URL is safe to forward. Visitors can click through as Casey or Jordan,
and a reload throws away anything they changed.

## How the app is structured

There's no router library — `src/main.jsx` looks at the page's URL and picks one of two
top-level screens to show:

- A URL containing `pick` (e.g. `/?bagger=123&week=5`, the link emailed to baggers each week)
  shows `PickSubmission.jsx` — a small, standalone page that lets one person submit their pick
  without logging in.
- Every other URL shows `App.jsx` — the full site (dashboard, admin tools, everything else).

These two don't share any code or state; `PickSubmission.jsx` fetches its own data directly.

### Where to find things

```
src/
  main.jsx              — picks which of the two screens above to show
  supabase.js           — the one shared connection to Supabase
  App.jsx               — the app "shell": login, shared data fetching, nav — see below
  PickSubmission.jsx     — the standalone emailed-pick-link page

  lib/                  — plain functions with no UI, fully unit-tested (npm run test)
    constants.js         — brand colors, the nav tab list, a couple of static lookup tables
    format.js             — dollar-amount formatting helpers
    scoring.js            — ALL the pool scoring math lives here (see below)

  components/
    Avatar.jsx                    — the circular profile-picture bubble used everywhere
    AdminPicksPanel.jsx            — admin tool: enter a bagger's pick on their behalf
    AdminContestPanel.jsx          — admin tool: enter a contest member's picks on their behalf
    AdminMembersPanel.jsx          — admin tool: manage/add/deactivate members
    ProfileModal.jsx               — the "My Profile" popup
    TiebreakerModal.jsx            — the popup shown after staging 5 Mookie's Pool picks
    pages/               — one file per nav tab, matching the tab names exactly:
      Dashboard.jsx, ThisWeek.jsx, MyPick.jsx, PicksByWeek.jsx,
      Board.jsx, Schedule.jsx, Members.jsx, MookiesPool.jsx
```

`App.jsx` itself only owns what's genuinely shared across every tab: who's logged in, the data
fetched from Supabase, which tab is currently showing, and the header/sidebar. Each tab's actual
content and its own on-screen state (search boxes, form fields, etc.) live in that tab's own file
under `components/pages/` and are passed only the data they need as props.

## Scoring in depth

All of this lives in `src/lib/scoring.js`, with a full test suite in `src/lib/scoring.test.js` —
if you ever change the scoring rules, the tests will tell you immediately if the math broke.

**Mookie's Pool weighting.** Every golfer has a world ranking (OWGR). Picking a highly-ranked
golfer is the "safe" choice, so a *penalty* (positive number) is added to their finish position;
picking a lower-ranked golfer is "risky," so a *bonus* (negative number) is subtracted instead.
There are two different weighting scales a tournament can use, chosen per week by Kyle:

| OWGR rank | "Original" (the classic scale) | "Standard Bet" (a wider spread) |
|---|---|---|
| 1–10  | +5 | +7 |
| 11–15 | +5 | +5 |
| 16–20 | +3 | +5 |
| 21–30 | +3 | +3 |
| 31–40 | 0  | 0  |
| 41–45 | 0  | -3 |
| 46–50 | -3 | -3 |
| 51–60 | -3 | -5 |
| 61+   | -5 | -7 |

Which scale applies to a given week is read from `tournaments.contest_scoring_method` in
Supabase (`'original'` or `'standard_bet'`) — **this column must exist in Supabase for the
"Standard Bet" option to be usable.** If it's missing or blank for a tournament, the app quietly
falls back to "Original," so nothing breaks for weeks Kyle hasn't set it on. Run once in the
Supabase SQL editor if it hasn't been added yet:

```sql
ALTER TABLE tournaments ADD COLUMN contest_scoring_method text DEFAULT 'original';
```

Switch it from the weighting reference card on the Mookie's Pool tab itself — the toggle updates
`contest_scoring_method` for that week immediately (no separate save step). This is intentionally
**not** admin-only — it's a shared pool setting anyone can change, unlike the admin-only tabs.
Every other tournament field (dates, purse, deadline) is still set directly in Supabase's table
editor, same as before.

**If the toggle appears to select an option and then snap back to "Original":** Row Level Security
is almost certainly blocking the write. The scoring-method column grant below is already applied
on the live database. Pick and member writes are a separate set of rules in
`supabase/migrations/20261208140029_phase0_security.sql` — do not add an `anon` insert or update
policy on `picks` or `contest_picks`. If the scoring toggle is blocked on a fresh database, run
this once in the Supabase SQL editor, scoped to just this one column so members still can't
rewrite tournament dates, purse, or deadlines:

```sql
CREATE POLICY "Members can update contest scoring method"
ON tournaments
FOR UPDATE
TO authenticated
USING (true)
WITH CHECK (true);

REVOKE UPDATE ON tournaments FROM authenticated;
GRANT UPDATE (contest_scoring_method) ON tournaments TO authenticated;
```

If it's still not saving after that, check `select * from pg_policies where tablename = 'tournaments';`
in the SQL editor for a conflicting or missing policy.

**Active/inactive members.** Baggers and contest members are never deleted from the app — Kyle
can mark someone "inactive" instead (Admin Members tab), which hides them from current-week
displays while keeping every bit of their past history intact. This needs an `is_active` boolean
column (default `true`) on both the `baggers` and `contest_members` tables:

```sql
ALTER TABLE baggers ADD COLUMN is_active boolean DEFAULT true;
ALTER TABLE contest_members ADD COLUMN is_active boolean DEFAULT true;
```

## Multiple pools

One login can belong to several copies of the season pool. Golfers, the schedule,
results, and earnings stay shared. Members, picks, the board, which events count,
and an optional earlier deadline are per pool. The header shows a pool menu only
when you are in two or more. Starting a pool requires the `can_create_pools` flag
(or platform admin). The database migration is in the repo and is **not** applied
to the live project by this app.

Every picks and posts read filters on `pool_id`. A new account is not added to
any pool. The empty screen offers **Create a pool** and **Join with an invite
code**. Any signed-in person can create one (the old `can_create_pools` flag is
no longer checked). Caps, in `private.pool_limits`: 20 pools owned per person
(the platform admin is not capped), 100 members per pool, and 50 invite emails
per commissioner per UTC day. Invite rows are visible only to that pool's
commissioner and the invited address.

Useful calls: `claim_profile`, `pool_preview`, `create_pool`, `join_pool`,
`prepare_pool_invites`, `pool_add_member`, `pool_set_member`, `update_pool`,
and the views `my_profile`, `v_my_pools`, `v_pool_events`, `profiles_safe`.

Branded auth emails (confirm signup, reset password, magic link) live in
`supabase/auth-templates/`. They are not applied to the live project from here.
Pool invite mail is sent by the `send-pool-invites` edge function with the
existing Resend sender.

To re-check the migration on a throwaway database (Postgres 15+, never the live project):

```
PGHOST=/tmp PGPORT=5432 PGUSER=postgres sh supabase/tests/run-multipool.sh
```

The last line should be `OK: up, checks, down, up, checks`. The down script is
`supabase/rollback/20261208174159_multipool_phase2_down.sql`. It refuses to run
when any pool other than pool #1 holds picks, posts, or pools, or when a profile
has no email.

## Tier pools (majors and signature events)

A third pool format sits next to the season pool. The creator picks it in the
same Create-a-pool flow:

- **Majors** — one card per major.
- **Signature** — the elevated events (Pebble Beach, Genesis, and the rest).

For each event, DataGolf win odds split the field into tiers. The default card
is 6 tiers, 1 golfer from each, and the best 4 finishes count. Lower is better.
A missed cut counts as one place worse than the field. The commissioner can
change the tier count, the picks per tier, how many scores count, and the
tiebreaker (next-best finish, or the total of every pick). There is no entry
fee and no payout.

Which tournaments belong to each set is stored per season in `season_event_sets`,
not in the app. A platform admin can edit that list. A new pool copies the
default rows for its season. Changing the list later does not rewrite a pool
that already exists. The 2027 signature list is seeded with DataGolf event ids
(all nine included by default, including Cadillac Championship 556, Truist
Championship 480, and THE PLAYERS Championship 11 on March 11–14). The four
majors are seeded for 2027 with their Thursday–Sunday dates. A commissioner
chooses finish position or prize money for the pool. Cards stay private until
the first round starts, then every member can see them.

Picks lock at the deadline (midnight America/New_York on the start date, unless
the commissioner sets an earlier one). After that, only a commissioner or the
platform admin can change a card. Members can read their own picks. Standings
show the score and the rank, not the other golfers.

Mookie's Pool is unchanged.

The migration is `supabase/migrations/20261212140000_tier_pools.sql`. It is
**not** applied to the live project from this repo. Check it on a throwaway
database:

```
PGHOST=/var/run/postgresql PGPORT=5432 PGUSER=postgres sh supabase/tests/run-tier-pools.sh
```

The last line should be `OK: tier pool checks`. The down script is
`supabase/rollback/20261212140000_tier_pools_down.sql`. It refuses to run while
any tier pool exists.

Apply the migration before deploying the app. The new create screen sends the
pool format, and the previous database function does not accept that argument.

## Supabase Edge Functions

A few small server-side functions live in `supabase/functions/`, deployed separately from the
web app (they're not part of `npm run build`):

- `get-field` — pulls the current tournament field + world rankings from the Datagolf API
- `get-live-positions` — refreshes live leaderboard positions during a tournament. Cron calls it. The browser re-reads `weekly_field` and does not call it. The public anon key is rejected.
- `send-pick-request` — one pick-request email per active pool for the next open event
- `send-pick-reminders` — field note on Monday, a reminder the morning before round 1, and a 6 PM Eastern last call. Off until a site switch and that pool's switch are both on. See `docs/pick-reminders.md`. Not scheduled from this repo.
- `send-weekly-results` — (not yet implemented; still single-pool)
- `sync-earnings` — writes official earnings and finishes onto picks after an event
- `sync-schedule` — older earnings sync, kept so the repo matches what is deployed
- `send-tag-notification` and `send-admin-notification` — disabled in this repo. Both are still deployed on the live project and should not be deleted until the owner says so.

## Testing

Pure logic (scoring math, currency formatting) is covered by an automated test suite —
run it with `npm run test`. UI screens that depend on a live Supabase connection aren't
automatically tested (mocking Supabase for that would cost more than it'd catch); instead,
click through this checklist in a browser after making a change that touches more than one file:

- [ ] Log in, and confirm the dashboard loads with the season leaderboard and charts
- [ ] This Week / My Pick / Picks by Week / Board / Schedule / Members tabs each load without errors
- [ ] Submit a pick on My Pick, then confirm it shows up on Picks by Week
- [ ] Post something on the Board, react to a post, and open a post's photo in the lightbox
- [ ] Mookie's Pool: stage 5 picks, confirm the tiebreaker modal, and submit
- [ ] Mookie's Pool: use the Original/Standard Bet toggle on the weighting card, confirm the point
      values shown next to each golfer update to match, and that the change is still there after
      reloading the page
- [ ] Admin Picks / Admin Contest tabs (logged in as the admin account) let you enter a pick
      on someone else's behalf
- [ ] Admin Members: add a member, then toggle them inactive and back to active — confirm they
      disappear/reappear from the Dashboard and Members tab (not from past picks/history)
- [ ] Open "My Profile," change a field, save, and confirm it persists after reloading
- [ ] Re-check the above at a mobile screen width — the app is hand-rolled responsive (no CSS
      media queries), so mobile and desktop layouts are genuinely different code paths
