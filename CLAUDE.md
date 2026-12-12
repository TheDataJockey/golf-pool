# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

"Baggers Golf Pool" (baggersgolf.com) — a season-long PGA Tour golf pick'em pool for a private group, plus a secondary sub-contest called "Mookie's Pool". Single-page React app backed by Supabase (Postgres + Auth + Storage + Edge Functions). No server of its own — all backend logic lives in Supabase.

See `README.md` for setup instructions, the full file map, and a plain-English walkthrough of the scoring rules — this file is aimed at Claude Code sessions working in the repo, not a general project intro.

## Commands

```
npm run dev       # start Vite dev server
npm run build     # production build
npm run lint      # ESLint (flat config, eslint.config.js)
npm run test      # Vitest — covers everything in src/lib/
npm run preview   # preview a production build
```

Env vars (`.env`, not committed): `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`.

## Architecture

### Two entry points, one bundle

`src/main.jsx` picks which top-level component to mount based on the URL, with no router library:
- path contains `"pick"` → `PickSubmission.jsx` — a standalone, unauthenticated page opened from an emailed link (`?bagger=<id>&week=<n>`) that lets a single bagger submit/change their weekly pick before the deadline.
- otherwise → `App.jsx` — the full authenticated app (dashboard, admin, etc.).

These two components do not share state; `PickSubmission.jsx` makes its own Supabase queries independently of `App.jsx`.

### `App.jsx` is a thin shell — the real content lives elsewhere

As of the 2026-07-19 rewrite, `App.jsx` is ~700 lines and owns only what's genuinely cross-cutting: auth/session, the core Supabase-fetched data arrays, which nav tab (`page` state) is active, and the persistent header/sidebar. There is still no router — `page` state plus conditional rendering drives navigation, with nav items declared in `NAV` (now in `src/lib/constants.js`, not `App.jsx`).

Everything else lives in its own file:
- `src/lib/` — pure functions, no React, fully unit-tested (`npm run test`): `constants.js` (colors, `NAV`, `ADMIN_EMAIL`, static lookup tables), `format.js` (currency formatting), `scoring.js` (all pool-scoring math — `tournamentEnd`, `getContestWeighting*`, `enrichContestPicks`, `computeMemberStandings`, `computeSeasonTotals`)
- `src/components/` — `Avatar.jsx`, the 3 admin-only panels (`AdminPicksPanel`, `AdminContestPanel`, `AdminMembersPanel`), `ProfileModal.jsx`, `TiebreakerModal.jsx`
- `src/components/pages/` — one file per nav tab, named to match: `Dashboard.jsx`, `ThisWeek.jsx`, `MyPick.jsx`, `PicksByWeek.jsx`, `Board.jsx`, `Schedule.jsx`, `Members.jsx`, `MookiesPool.jsx`

State ownership: each page component owns its own page-local UI state (search boxes, staged picks, modal-open flags) via its own `useState`. `App.jsx` only keeps state that's read by more than one page, or by the persistent header/sidebar (e.g. `activeBaggers`, `weekNums`). Before moving a piece of state, grep for every read/write site first — a few state variables look page-local but aren't (e.g. `uploadingAvatar` is shared between the Members page and the Profile modal, since either can trigger a photo upload).

All Supabase calls are still made directly from inside components with the shared `supabase` client (`src/supabase.js`) — there is no data-access layer or API client to route through.

### Several season pools, one shared golf calendar

Phase 2 (not applied to the live database from this repo) turns the single Baggers season into many copies. People live in `profiles` (renamed from `baggers`, same ids). Each pool is a `pools` row. `pool_memberships` says who is in it and whether they are `commissioner` or `member`. `pool_tournaments` says which events count, whether that pool locked picks, and an optional earlier deadline. `picks`, `posts`, and `pick_audit_log` carry `pool_id`.

Every picks and posts query in the app filters by `pool_id`. RLS lets a person read every pool they belong to, so a missing filter mixes two leaderboards. Helpers are in `src/lib/pools.js`.

After sign-in the app calls `claim_profile`, then reads `my_profile` and `v_my_pools`. `claim_profile` does not join a pool. Someone with zero pools sees Create a pool and Join with an invite code. The header dropdown (`PoolSwitcher`) renders only when that list has 2 or more pools. Any signed-in person may call `create_pool` (the `can_create_pools` flag is ignored). Caps are the single row in `private.pool_limits` (20 owned pools, 100 members, 50 invite emails per UTC day; platform admin is not capped on owned pools). Invites go through `prepare_pool_invites` and the `send-pool-invites` edge function. `pool_invites` is visible to the commissioner and the invitee only. Other writes go through `join_pool`, `pool_add_member`, `pool_set_member`, and `update_pool`. `pool_preview` is the only one `anon` can call.

The nav string `"main"` still means "season-pool screens". It is not a pool id. Do not rename it. Mookie's Pool stays on the `contest_*` tables and is on hold.

Scratch check (never point this at the live project):

```
PGHOST=/tmp PGPORT=5432 PGUSER=postgres sh supabase/tests/run-multipool.sh
```

### Two pool types share most of the schema

- **Season pools** — `profiles` + `pool_memberships` + `picks`. Pool #1 is the original Baggers season.
- **Tier pools** — `pool_type = 'tier'`, with `settings.event_set` of `majors` or `signature`. The season's events live in `season_event_sets` (platform admin edits that list). A pool copies them into `tier_pool_events`. Picks are `tier_picks` (a member reads only their own until that event's first round starts). `settings.score_mode` is `finish` or `money`. Tiers are built from `golf_predictions.win_pct`. `rebuild_tier_field` wipes that event's cards and writes `tier_field_rebuilds`. Scoring is in `src/lib/tierPool.js`. This is not Mookie's Pool.
- **Mookie's Pool ("contest")** — table `contest_members` (a separate member list, not the same rows as `profiles` — a person can exist in one, both, or neither), 5 golfer picks per tournament in `contest_picks`, historical results in `contest_scores`.
- A member's legacy `pools` array still exists, but the screens decide season-vs-contest tabs from pool membership plus a contest-directory lookup. `loggedInBagger` vs `loggedInMember` in `App.jsx` distinguishes "has a season profile" from "is only a `contest_members` row".
- Both pools read live tournament data from the shared `weekly_field` table (current OWGR rank + `current_position`), populated by the `get-field` and `get-live-positions` Edge Functions.
- Mookie's Pool scoring is OWGR-rank-weighted net scoring, not raw finish position — see `src/lib/scoring.js` for the actual rules (best-4-of-5 picks count, lower net score wins). There are now **two** selectable weighting scales per tournament (`tournaments.contest_scoring_method`: `'original'` or `'standard_bet'`, defaulting to `'original'`) — see the README's scoring table before assuming there's only one.
- Membership `status` (`active` / `inactive` / `invited` / `removed`) controls whether someone shows up in the current pool without deleting their picks. Contest members still use `contest_members.is_active`. See `AdminMembersPanel.jsx`.

### Admin

Admin Picks and Admin Members show for a commissioner of the current pool, or for `my_profile.is_platform_admin`. Admin Contest stays platform-admin only. The database check is `private.can_manage_pool()` / `private.is_platform_admin()` in `supabase/migrations/20261208174159_multipool_phase2.sql`. The app reads `profiles_safe` and `contest_members_safe`.

### Supabase Edge Functions (`supabase/functions/`)

Deno functions, each with its own `deno.json` and `.npmrc`, deployed independently of the Vite app (not built by `npm run build`):
- `get-field` — pulls the current tournament field + OWGR rankings from the Datagolf API, upserts into `weekly_field`. Fully implemented.
- `get-live-positions` — writes `weekly_field` and `picks.finish_position` with the service role. `verify_jwt` is on, and the function rejects the public anon key. Cron job `refresh-live-positions` calls it. Open Mookie's Pool tabs re-read `weekly_field` and do not call it.
- `send-pick-request` — for the next open event, emails each active member of each active pool where that event counts. One message per pool, link `/pick?bagger=<id>&week=<n>&pool=<slug>`. Deploying it is a rollout step, not something this PR does.
- `send-pick-reminders` — three emails, America/New_York, anchored on round 1 (`tournaments.start_date`; Thursday is the usual start): `field_set` on the Monday of that week once `weekly_field` has the event (every opted-in member), `morning_before` 9:00–11:59 AM the day before round 1, and `last_call` 6:00–6:59 PM that day (only members who have not picked). Site switch `private.pool_limits.pick_reminders_enabled` and per-pool `pools.pick_reminders_enabled` both default off. Opt-out is `private.pick_reminder_prefs` (one switch for every pool, plus `/reminders/off?token=`). See `docs/pick-reminders.md`. Do not schedule the cron or apply the migration from a session unless the owner asks.
- `send-weekly-results` — still the unmodified template, and still single-pool. A TODO in the file says so.
- `sync-earnings` and `sync-schedule` — production earnings jobs, copied into the repo. They use the service role, which the pick trigger treats as a trusted writer.
- `send-tag-notification` and `send-admin-notification` — disabled entrypoints in this repo (`enabled = false`). The live project still has them deployed with JWT verification off. Do not delete those live functions unless the owner asks. The Board no longer calls the tag mailer.

Local dev / config for these lives in `supabase/config.toml`. Secrets (`DATAGOLF_API_KEY`, `RESEND_API_KEY`, `SUPABASE_SERVICE_ROLE_KEY`) are Edge Function environment variables in Supabase, not in the repo's `.env`.

### Storage buckets

Two Supabase Storage buckets are used directly from the client: `avatars` (profile photos) and `"Post Images"` (bulletin board attachments, note the literal space in the bucket name).

### Styling

No CSS framework — everything is inline `style={{...}}` objects using a small palette of shared color constants (`BILLS_BLUE`, `BILLS_RED`, `BG`, `BORDER`, etc. — a Buffalo Bills–themed brand palette) in `src/lib/constants.js`. Responsive behavior is hand-rolled via an `isMobile` boolean (`window.innerWidth <= 768`, shortened to `m` when passed down as a prop) rather than CSS media queries. `src/index.css` is a minimal global reset only (no default browser margin, background matches the app's dark theme) — it is intentionally not where the app's actual visual design lives.

### Before trusting old context about "known bugs" here

This repo's history includes a stretch where an uncommitted, half-finished working-tree edit (never committed) was mistaken for the real app's state by an earlier session, and documented as fact. If something in a memory, an old note, or a stale doc describes a bug, always verify against `git status`/`git diff` and the actual current file before acting on it.
