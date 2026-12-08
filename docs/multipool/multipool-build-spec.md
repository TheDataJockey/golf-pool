# Build spec: Multiple pools (Phase 2) for the Baggers golf pool app

Written Dec 8, 2026 (ET). Owner: Kyle Bialek. Repo: `TheDataJockey/golf-pool` (React + Vite, Supabase project `iijfldracspwgezcwhtg`, Vercel project `golf-pool`, auto-deploys from `master`).
Design record: `baggers-golf-data-design.html`, section 8 "Phase 2 · Multiple Pools" (business requirements, WHY, ERD, joins, fix steps).
Rollback archive of the pre-change state: git tag `archive-pre-multipool-2026-12-08` (commit `51c8f5b`), plus the private archive folder/zip described in `ROLLBACK.md`.

This file is self-contained: the SQL, the test harness and the fixtures are embedded in the appendices, so one agent can do the whole PR from this file alone.

## 0. Rules for whoever builds this

1. **One pull request**, branched from `master` at or after `51c8f5b`. The migration, the app and the demo change ship together because the migration renames `baggers` to `profiles` and removes `baggers_safe`.
2. **Do not apply the migration to the live Supabase project.** Not from the PR, not from the CLI, not from the MCP. Applying it is Kyle's step (section 9). The PR only adds the files.
3. Do not merge. Do not change any Vercel project, domain or env var. Never print or commit secrets, and never commit a real data export (the archive contains member emails, birthdays and GHIN numbers).
4. Only the synthetic fixtures in the appendices go into the repo. The demo uses synthetic people on `example.com` and real public 2026 golf results. Never use Kyle's personal or Generations Getaway photos anywhere (use emoji or neutral illustrations as avatars).
5. Naming: the second kind of pool is "Mookie's Pool" (the existing `contest_*` tables). Never call it "Hawk". Mookie's Pool is **on hold**: leave `pools.pool_type = 'contest'` and `pools.settings` as room for it, build nothing for it, and do not touch the `contest_*` tables, `MookiesPool.jsx` or `AdminContestPanel.jsx`.
6. Kyle prefers simple, low-click screens: one scrolling page, one-tap actions, no extra menus or tabs. Where this spec says "one tap", honor it.

## 1. Goal and scope

Kyle wants several **separate copies of the same Baggers season pool**, each with its own commissioner. Everyone shares the same golfers, events, results and earnings. What differs per pool: members, picks, standings, board posts, which events count, and optional per-pool lock/deadline. One login and one profile can belong to several pools and switch between them. Kyle stays platform super-admin (sees and can fix every pool).

In scope: database migration (not applied), app changes, one edge function rewrite, demo changes, tests, docs.
Out of scope: Mookie's Pool rules or rule-sets, payments, per-pool scoring formulas, a native app, changing the earnings sync.

### Behavior that must hold (the contract)

- Existing data becomes **pool #1 "Baggers" (season 2026)**: 7 people, 175 picks, $66,088,112 earnings, 1 post, 33 events, 14 contest members, 210 contest picks. Nothing is lost; the migration itself compares counts before and after and aborts on any difference.
- A member sees only pools they belong to. The pool switcher appears only when they belong to 2 or more pools.
- A pick belongs to exactly one pool. The same person may pick the same golfer in two pools. Within one pool the old rules still hold (one pick per event per person, a golfer once per season per person).
- Commissioners manage their own pool only: invite by link or email, set a member active/inactive/removed, promote/demote, choose which events count, per-pool lock and a deadline that can only be **earlier** than the event's own deadline (never later than opening day), enter or fix a member's pick (logged).
- Email, birthday, GHIN and gear are visible to the person themselves, to the commissioner of a pool they share (email only), and to the platform admin.
- `sync-earnings`, `get-live-positions`, `sync-schedule` stay global: one settlement run updates the picks of every pool.

## 2. What is already built (do not rewrite; copy from the appendices)

| Path in the PR | What | Status |
|---|---|---|
| `supabase/migrations/20261209120000_multipool_phase2.sql` | the migration (Appendix A) | written, tested on a scratch Postgres 17, **not applied anywhere** |
| `supabase/rollback/20261209120000_multipool_phase2_down.sql` | down script (Appendix B), refuses if other pools hold picks/posts or any email is null | tested |
| `supabase/tests/multipool_assertions.sql` | 75 behavior checks (Appendix C) | all pass |
| `supabase/tests/run-multipool.sh` | harness: up + checks, then up + down + up + checks on throwaway databases (Appendix D) | passes |
| `supabase/tests/fixtures/{stub.sql,multipool_seed.sql,post_phase0_schema.sql}` | Supabase stand-ins, synthetic data, post-Phase-0 schema (Appendices E, F, G) | works |

Use the files exactly as given. If something in them has to change, change the file **and** re-run the harness; the numbers 75 / 175 / 7 above must still hold.

Required local check (any machine with Postgres 15+ and pgcrypto):
```
PGHOST=/tmp PGPORT=5432 PGUSER=postgres sh supabase/tests/run-multipool.sh
# expected last line: OK: up, checks, down, up, checks
```
It only creates `baggers_mp_test1` and `baggers_mp_test2`. It must never be pointed at the live project.

### The database contract the app builds on (from the migration)

Tables: `profiles` (renamed `baggers`, same ids; adds `auth_user_id`, `is_platform_admin`, `can_create_pools`), `pools` (`id, name, slug, season, pool_type, status setup|active|archived, owner_id, invite_code, invite_enabled, invite_expires_at, settings jsonb`), `pool_memberships` (PK `pool_id, profile_id`; `role commissioner|member`; `status invited|active|inactive|removed`), `pool_tournaments` (PK `pool_id, tournament_id`; `counts`, `picks_locked`, `pick_deadline`, `note`). `picks`, `posts`, `pick_audit_log` gain `pool_id`. `picks.bagger_id` keeps its name and points at `profiles.id`; `(pool_id, bagger_id)` is a composite FK to `pool_memberships`.

Views (read-only, `authenticated`): `profiles_safe` (replaces `baggers_safe`; only people who share a pool with you; email/dob/GHIN/gear masked by role), `my_profile` (own row + flags), `v_my_pools` (my pools, my role, invite code for commissioners only), `v_pool_events` (per-pool event calendar with effective deadline/lock and `is_open`), `v_pool_season_leaderboard`.

RPCs (all `security definer`, authenticated; `pool_preview` also anon):
`claim_profile(p_name)` link this login to a profile by confirmed email, or create one; returns profile id.
`pool_preview(p_code)` returns pool name, season, commissioner (so the join page can say what you are joining).
`create_pool(p_name, p_season)` returns pool id; requires `can_create_pools` (or platform admin); limit 5 active; seeds `pool_tournaments` from events dated in `p_season`; caller becomes commissioner.
`join_pool(p_code, p_pool_id)` join by invite code (or accept an invitation by id).
`leave_pool(p_pool)`.
`pool_add_member(p_pool, p_email, p_name)` commissioner adds or invites by email.
`pool_set_member(p_pool, p_profile, p_role, p_status)` commissioner.
`update_pool(p_pool, p_name, p_invite_enabled, p_invite_expires_at, p_status, p_rotate_code)` commissioner.
Direct table access that remains: `pool_tournaments` select/insert/update (commissioner of that pool; the guard trigger enforces the deadline rule), `picks` insert/update own pick (RLS + guard trigger), `posts` per pool, `profiles` update own non-privileged columns.

**Important behavior:** RLS lets a person read picks of *every* pool they belong to. So **every picks/posts query in the app must filter by `pool_id`**, or standings from two pools will be mixed.

## 3. App changes (the part still to build)

Create `src/lib/pools.js` first (pure functions, unit-tested): `slugFromUrl(search)`, `pickCurrentPool(pools, storedSlug, urlSlug)` (URL `?pool=` wins, then last-used from `localStorage["baggers.pool"]`, then the only pool, then the first active pool), `isCommissioner(poolRow)`, `canManagePool(profile, poolRow)` (platform admin or commissioner), `inviteUrl(origin, code)`, `effectiveDeadline(poolEvent)` (reads `v_pool_events.pick_deadline`), `groupByPool(rows)`.

### `src/App.jsx`
- After sign-in and before loading data, call `supabase.rpc("claim_profile")`. It links the login to its profile by confirmed email, or creates a profile. Remove the client-side email string match (`b.find(bagger => bagger.email...)`); identity now comes from `my_profile` (`id`, flags). Keep the contest-only path (`contest_members_safe`) untouched.
- Load `v_my_pools`. Keep `currentPool` in state; persist the slug in `localStorage["baggers.pool"]`; honor `?pool=<slug>`.
- Replace `baggers_safe` with `profiles_safe`; filter members to the current pool via `pool_memberships` (select `profile_id, role, status` where `pool_id = currentPool.id`), then the member list used by every page = active members in this pool (plus inactive ones shown only to commissioners).
- picks: `supabase.from("picks").select("*, profiles(name, avatar_url), tournaments(week_number, name)").eq("pool_id", currentPool.id)`. posts: `.eq("pool_id", currentPool.id)`. Tournaments: read `v_pool_events` for the pool (adds `counts`, effective `pick_deadline`, `locked`, `is_open`) and merge with the shared tournament fields.
- Avatars: `uploadAvatar`/`setEmojiAvatar` write to `profiles` (not `baggers`). Storage path stays `public/{profileId}.{ext}`.
- Admin: replace the `email === ADMIN_EMAIL` test with `my_profile.is_platform_admin || isCommissioner(currentPool)`. Keep `DEMO_ADMIN_EMAIL` logic only inside demo mode (see section 5). Nothing may fall back to comparing an email string for authorization in production code; the database already enforces roles, the UI check is only for hiding tabs.
- **Pool switcher** in the header: a single dropdown showing the pool name; rendered only if `pools.length >= 2`. One tap to open, one tap to pick. Add a "＋ Start a pool" row at the bottom only if `my_profile.can_create_pools || is_platform_admin`, and "Join with a code" for everyone (a small text link, not a tab).
- If the person has no pool at all (new sign-up): show one centered card, "Enter your invite code or open your invite link", with a code field. Nothing else.
- Page order and navigation stay as they are. Admin tabs (`Admin Picks`, `Admin Members`) show for commissioners of the *current* pool; `Admin Contest` stays platform-admin only (unchanged, on hold).

### `src/main.jsx`
- Routing today is `path.includes('pick') ? <PickSubmission/> : <App/>`. Change to exact matching: `/pick` (and `/pick/`) → `PickSubmission`; `/join/<code>` → `App` with the code stored (sessionStorage) so it survives sign-in; everything else → `App`. Reason: a pool slug or invite code containing "pick" would otherwise open the wrong screen.

### `src/PickSubmission.jsx` (emailed link, now `/pick?bagger=<id>&week=<n>&pool=<slug>`)
- Read `pool` from the URL. Resolve it through `v_my_pools`; if the signed-in person is not an active member, show "You're not in this pool" with a link to the app.
- `baggers_safe` → `profiles_safe`. Pick queries add `.eq("pool_id", pool.id)`. Upsert includes `pool_id` and uses `onConflict: "pool_id,bagger_id,tournament_id"`.
- Replace the `isAdmin = sessionEmail === adminEmail` check with `my_profile.is_platform_admin || commissioner of this pool`.
- Open/closed: use `v_pool_events.is_open` instead of the local deadline logic, so per-pool lock and deadline apply.

### `src/components/pages/MyPick.jsx`, `src/components/AdminPicksPanel.jsx`
- Upserts add `pool_id: currentPool.id` and `onConflict: "pool_id,bagger_id,tournament_id"`. (Constraint name in SQL: `picks_pool_bagger_tournament_key`, see the migration.) "Golfer already used this season" checks use only this pool's picks. Show the effective deadline for this pool and hide the form if `is_open` is false.
- `AdminPicksPanel`: only for commissioners/platform admin of the current pool; members list = this pool's members. Entering a pick for someone else is logged by the existing trigger into `pick_audit_log` (now with `pool_id` and `reason`); add an optional one-line "reason" field if cheap, otherwise leave blank.

### `src/components/AdminMembersPanel.jsx`
- Writes go through RPCs, not table writes: add person → `pool_add_member(pool, email, name)`; activate/deactivate/remove → `pool_set_member`; promote/demote → `pool_set_member(role)`.
- Show the invite link `https://baggersgolf.com/join/<invite_code>` (code from `v_my_pools`) with one "Copy link" button, a toggle for `invite_enabled`, and "New link" (`update_pool(p_rotate_code => true)`).
- Per-pool events: a list of `v_pool_events` with a checkbox "counts for this pool", a lock toggle, and an optional earlier deadline (writes `pool_tournaments`). Do not allow a later deadline in the UI; the database rejects it too.
- The old second tab "Contest members" stays as it is.

### `src/components/ProfileModal.jsx`
- `from("baggers").update` → `from("profiles").update`. Do **not** send `email` in the update (the guard trigger rejects changes to email and privileged columns; email is managed by sign-in).

### Other pages
- `Board.jsx`: posts select/insert/delete/update filtered/inserted with `pool_id`.
- `Dashboard.jsx`, `Members.jsx`, `PicksByWeek.jsx`, `ThisWeek.jsx`, `Schedule.jsx`: take the pool-filtered `picks`, `baggers` (members of this pool), and pool events from `App`; `p.baggers?.name` becomes `p.profiles?.name`. Events with `counts = false` are shown greyed ("doesn't count in this pool") and excluded from totals. `computeSeasonTotals` in `src/lib/scoring.js` accepts the same shape after the rename (`p.profiles?.name`); update its test.
- `src/lib/constants.js`: remove `ADMIN_EMAIL` from production use (keep an exported value only if the demo needs it). NAV entries keep `pools: ["main"]`; the string "main" there means "season pool UI", not a pool id. Do not rename it.
- New small screens (keep them tiny): `JoinPool.jsx` (route `/join/<code>`: calls `pool_preview`, shows "Join *Pool name* (season, commissioner)?" and one Join button → `join_pool`), and a "Start a pool" sheet (name + season, one Create button → `create_pool`, then land in the new pool's Admin Members with the invite link shown).

### Edge function `supabase/functions/send-pick-request/index.ts`
Today it reads `baggers` and emails everyone. It uses the service role (bypasses RLS), is `verify_jwt = true`, and runs on a schedule. Rewrite: find the next event whose picks are open; for every pool with `status = 'active'` where that event `counts` (via `pool_tournaments`), read active `pool_memberships` joined to `profiles` (name, email), and email each person **one message per pool**, with the pool name in the subject and in the text, and the link `https://baggersgolf.com/pick?bagger=<profile_id>&week=<n>&pool=<slug>`. Skip pools whose event is locked for the pool (`pool_tournaments.picks_locked`). Keep the Resend call and sender as is. Do not log emails. Deploying edge functions is part of Kyle's rollout step, not the PR.
The other functions (`sync-earnings`, `sync-schedule`, `get-live-positions`, `send-weekly-results`, `send-admin-notification`, `send-tag-notification`, `get-field`) do not read `baggers`; only `send-pick-request` has to change. `send-weekly-results` still sends one email for the one pool; leave it, but add a TODO comment that it is single-pool.

### Docs
Update `README.md` / `CLAUDE.md` (the pool model, the RPC list, "filter by pool_id", how to run `run-multipool.sh`).

## 4. Vitest cases (add to the existing suite; `npm test`)

`src/lib/pools.test.js`:
1. `pickCurrentPool`: URL slug wins over stored slug; stored slug wins over default; the only pool is chosen; unknown slug falls back to the first active pool; an archived pool is never chosen by default; empty list → null.
2. `canManagePool` / `isCommissioner`: platform admin on any pool; commissioner only on their own; plain member false; inactive commissioner false.
3. `inviteUrl` builds `https://baggersgolf.com/join/<code>` and url-encodes odd codes.
4. `effectiveDeadline`: uses the pool override when present, else the event's.
5. `groupByPool` keeps order and doesn't mix pools.

Component/page tests (React Testing Library if already used; else pure-logic tests):
6. Switcher renders only when `pools.length >= 2`; one pool → no switcher.
7. `/join/<code>` shows the preview text and calls `join_pool` once on tap; a bad code shows the error and stays on the page.
8. `main.jsx` routing: `/pick` and `/pick/` → PickSubmission; `/my-pickle`, `/join/pickens` → App.
9. Totals: `computeSeasonTotals` with `profiles` shape; an event with `counts=false` is excluded.
10. Picks/posts queries always include `pool_id` (spy on the Supabase stub; fail if a `picks` select has no `pool_id` filter).

SQL: `supabase/tests/multipool_assertions.sql` (75 checks) via `run-multipool.sh`.

## 5. Demo (`baggers-golf-demo`, public, never talks to Supabase)

The demo uses a fake client (`src/demo/demoClient.js`) with JSON fixtures. It must mirror the new shape:

- Fixtures (`scripts/build-demo-fixtures.mjs` generates them; keep it the single source): rename `baggers.json` → `profiles.json`; add `pools.json`, `pool_memberships.json`, `pool_tournaments.json`; add `pool_id` to `picks.json` and `posts.json`.
- **Two pools.** "Baggers (sample)" (the existing demo group) and **"Weekend Warriors 2026"** with commissioner **Riley Park** and 6 synthetic example.com members. Casey Morgan (member, `casey.morgan@example.com`) belongs to both, so the switcher is visible in the demo. Jordan Hale stays the admin of the first pool. Riley Park signs in via a new button ("Sign in as Riley, commissioner of Weekend Warriors").
- Both pools share the **same real 2026 golf data** (events, field, results, earnings). Weekend Warriors picks are generated deterministically from the same golfers (seeded, different choices) so standings differ. All names/avatars synthetic (emoji or neutral illustrations).
- `demoClient.js`: table map `baggers_safe → profiles_safe` and `picks.baggers → profiles`; add the new tables; emulate `v_my_pools`, `my_profile`, `v_pool_events`, the RPCs it needs for the demo flow (`claim_profile` returns the profile id; `create_pool`, `join_pool`, `pool_preview` may return a friendly "not available in the demo" message); make `guardPickWrite` pool-aware (`pool_id` required; same pool-scoped uniqueness; effective deadline/lock via `pool_tournaments`); keep the identity-by-email sign-in (`identity.js` gains Riley).
- `src/demo/demo.test.js`: add tests: Casey sees the switcher with 2 pools and the standings differ per pool; Casey picking in pool 2 doesn't change pool 1; Riley can manage Weekend Warriors but not the first pool; a non-member cannot read the other pool's picks; the demo still makes zero network calls (existing guard test).
- The demo banner stays "Demo – sample members, real 2026 golf results".

## 6. Acceptance checklist (tick each in the PR description)

Database (scratch only)
- [ ] `run-multipool.sh` ends with `OK: up, checks, down, up, checks`; 75 checks.
- [ ] No file in the PR contains a secret, a real email other than the existing admin address already in the migration, or real member data.
- [ ] Down script header says it refuses when other pools hold data; ROLLBACK.md still accurate.

App
- [ ] `npm run lint`, `npm test`, `npm run build` pass; demo build (`VITE_DEMO_MODE=true`) passes.
- [ ] Every `picks` and `posts` query filters by `pool_id`; no `from("baggers")`, no `baggers_safe`, no email-string admin check left in production code (`rg -n "baggers_safe|from\(.baggers.\)|ADMIN_EMAIL" src` shows only demo/identity or nothing).
- [ ] With one pool the app looks the same as today (no switcher, no new tabs).
- [ ] With two pools: switcher appears, switching changes members, standings, board and picks, and `?pool=<slug>` works.
- [ ] `/pick?bagger=…&week=…&pool=…` works signed in, shows "not in this pool" for outsiders; `/join/<code>` works; a route containing "pick" elsewhere does not open PickSubmission.
- [ ] Commissioner sees only their pool's admin tabs; platform admin sees everything; members see none.
- [ ] Edge function `send-pick-request` rewritten, type-checks, sends one email per pool (verify against a stub; do not send real email from the PR).
- [ ] Preview deployment URL listed in the PR. (Preview points at the live Supabase; before the migration is applied it will fail to load `v_my_pools`. That is expected; test the preview only after Kyle applies the migration, or use the demo build for UI review.)

## 7. Rollout (Kyle's steps, in this order, after review)

1. Confirm the archive exists (tag `archive-pre-multipool-2026-12-08`, archive zip) and note the current Vercel production deployment id for `vercel rollback`.
2. In Supabase Auth settings, turn on email sign-up **with confirmation** (needed so new commissioners and members can create accounts; `claim_profile` requires a confirmed email).
3. Apply `20261209120000_multipool_phase2.sql` in a quiet window (it aborts itself if counts differ). Then **immediately** merge the PR (Vercel deploys in about a minute). Between the two, the old UI cannot read `baggers_safe`; plan for a couple of minutes of downtime.
4. Deploy the `send-pick-request` edge function.
5. Smoke test as Kyle: pool #1 shows the same standings as before (total $66,088,112; 175 picks). Create a second pool, invite one test email, join, make a pick, confirm it does not show in pool #1.
6. Optional hardening already inside the migration: removes insert/update/delete grants from `contest_members_safe` for anon/authenticated (found while archiving).

Rollback: if something is wrong before any second pool exists, run the down script, then `vercel rollback <previous deployment id>`. If pool data exists, follow `ROLLBACK.md` (export, then option A/B/C). Nothing in the PR can touch the live database by itself.

## 8. Assumptions (change if Kyle disagrees)

- Pool #1 is named "Baggers", slug `baggers`, season 2026, owned by Kyle.
- New pools are created by people Kyle enables (`can_create_pools`, max 5 active each), not by anyone who signs up.
- Invite links are reusable until the commissioner turns them off or rotates them; invitations by email stay `invited` until accepted.
- A person who is removed keeps their past picks in that pool (history is kept) but cannot rejoin by code; a commissioner must add them back.
- The earnings sync stays global; the weekly results email stays single-pool for now.

## 9. Open questions only Kyle can answer

1. Email sign-up with confirmation: may it be turned on in the Supabase Auth settings (a dashboard setting; not checked or changed by this work)?
2. Should new commissioners need your `can_create_pools` switch (current design), or may any signed-in person start a pool?

---
# Appendices: files to add verbatim

Each appendix is one file. Path first, then the full content.

## Appendix A: `supabase/migrations/20261209120000_multipool_phase2.sql`

```sql
-- Phase 2: multiple pools.
--
-- Turns the single hard-coded Baggers pool into "pool #1" of many.
--   * baggers  -> profiles          (renamed in place; same ids, so picks keep working)
--   * new      pools, pool_memberships, pool_tournaments
--   * picks, posts, pick_audit_log get pool_id (existing rows -> pool #1)
--   * admin is no longer an email address: platform admin flag + per-pool commissioner
--   * RLS: members only see pools they belong to
--   * golfers, tournaments, results and earnings stay shared by every pool
--
-- Expand-style and reversible: nothing is dropped except two unique
-- constraints on picks (replaced by pool-scoped ones). The legacy
-- profiles.pools array is kept until the contract step. The matching
-- down script is supabase/rollback/20261209120000_multipool_phase2_down.sql.
--
-- Deploy together with the app release (the app reads profiles/pools).
-- Safe to re-run only up to the preflight; apply once, record in
-- supabase_migrations.schema_migrations.
--
-- Mookie's Pool (contest_*) is untouched. pools.pool_type = 'contest' is
-- reserved for it, nothing uses it yet.

-- 0. Preflight ------------------------------------------------------------
do $$
declare
  admin_n int;
begin
  if to_regclass('public.baggers') is null then
    raise exception 'multipool: public.baggers not found (already migrated?)';
  end if;
  if exists (select 1 from public.picks where bagger_id is null or tournament_id is null) then
    raise exception 'multipool: picks with null bagger_id/tournament_id; fix first';
  end if;
  if exists (select lower(email) from public.baggers group by 1 having count(*) > 1) then
    raise exception 'multipool: duplicate emails differing only by case in baggers';
  end if;
  select count(*) into admin_n from public.baggers where lower(email) = 'kjbialek@gmail.com';
  if admin_n <> 1 then
    raise exception 'multipool: expected exactly 1 baggers row for the platform admin, found %', admin_n;
  end if;
end $$;

create schema if not exists private;

-- Counts before, compared after. Dropped in the contract step.
create table if not exists private.multipool_baseline (
  metric text primary key,
  value numeric not null,
  taken_at timestamptz not null default now()
);
revoke all on table private.multipool_baseline from public, anon, authenticated;
insert into private.multipool_baseline (metric, value)
select 'people', count(*) from public.baggers
union all select 'picks', count(*) from public.picks
union all select 'picks_earnings', coalesce(sum(earnings), 0) from public.picks
union all select 'posts', count(*) from public.posts
union all select 'tournaments', count(*) from public.tournaments
union all select 'contest_members', count(*) from public.contest_members
union all select 'contest_picks', count(*) from public.contest_picks
on conflict (metric) do nothing;

-- 1. One person per profile (baggers renamed in place) ---------------------
-- The old guard/audit triggers call functions that still name public.baggers.
-- Pause them while we rename and backfill; they are replaced and re-enabled in step 5.
alter table public.baggers disable trigger user;
alter table public.picks disable trigger user;
alter table public.baggers rename to profiles;
alter index if exists public.baggers_pkey rename to profiles_pkey;
alter index if exists public.baggers_email_key rename to profiles_email_key;
alter index if exists public.baggers_email_lower_idx rename to profiles_email_lower_idx;
alter trigger baggers_guard_write on public.profiles rename to profiles_guard_write;

alter table public.profiles
  add column auth_user_id uuid unique references auth.users (id) on delete set null,
  add column is_platform_admin boolean not null default false,
  add column can_create_pools boolean not null default false,
  alter column email drop not null;

create unique index profiles_email_ci_key on public.profiles (lower(email)) where email is not null;

-- Link existing people to their logins by confirmed email, once.
update public.profiles p
set auth_user_id = u.id
from auth.users u
where p.auth_user_id is null
  and p.email is not null
  and u.email is not null
  and lower(u.email) = lower(p.email)
  and u.email_confirmed_at is not null;

-- Kyle is the platform super-admin. This is the only place the address appears.
update public.profiles
set is_platform_admin = true, can_create_pools = true
where lower(email) = 'kjbialek@gmail.com';

-- 2. Pools ---------------------------------------------------------------------
create table public.pools (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 2 and 80),
  slug text not null unique check (slug ~ '^[a-z0-9][a-z0-9-]{1,40}$'),
  season integer not null check (season between 2020 and 2100),
  pool_type text not null default 'season' check (pool_type in ('season', 'contest')),
  status text not null default 'active' check (status in ('setup', 'active', 'archived')),
  owner_id uuid not null references public.profiles (id),
  invite_code text not null unique default encode(extensions.gen_random_bytes(8), 'hex'),
  invite_enabled boolean not null default true,
  invite_expires_at timestamptz,
  settings jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  archived_at timestamptz
);
comment on table public.pools is
  'One row per pool. Pool #1 (id 00000000-0000-4000-8000-000000000001) is the original Baggers pool. settings is room for a rule-set reference (Mookie''s Pool work is on hold).';

create table public.pool_memberships (
  pool_id uuid not null references public.pools (id) on delete cascade,
  profile_id uuid not null references public.profiles (id) on delete cascade,
  role text not null default 'member' check (role in ('commissioner', 'member')),
  status text not null default 'active' check (status in ('invited', 'active', 'inactive', 'removed')),
  invited_by uuid references public.profiles (id),
  joined_at timestamptz,
  created_at timestamptz not null default now(),
  primary key (pool_id, profile_id)
);
create index pool_memberships_profile_idx on public.pool_memberships (profile_id, status);

create table public.pool_tournaments (
  pool_id uuid not null references public.pools (id) on delete cascade,
  tournament_id uuid not null references public.tournaments (id) on delete cascade,
  counts boolean not null default true,
  picks_locked boolean not null default false,
  pick_deadline timestamptz,
  note text,
  primary key (pool_id, tournament_id)
);
comment on column public.pool_tournaments.pick_deadline is
  'Null means use tournaments.pick_deadline. A pool is also locked when tournaments.picks_locked is true.';

-- Seed pool #1 ------------------------------------------------------------------
insert into public.pools (id, name, slug, season, pool_type, status, owner_id)
select '00000000-0000-4000-8000-000000000001', 'Baggers', 'baggers', 2026, 'season', 'active', p.id
from public.profiles p
where p.is_platform_admin;

insert into public.pool_memberships (pool_id, profile_id, role, status, joined_at, created_at)
select '00000000-0000-4000-8000-000000000001', p.id,
       case when p.is_platform_admin then 'commissioner' else 'member' end,
       case when coalesce(p.is_active, true) then 'active' else 'inactive' end,
       p.created_at, p.created_at
from public.profiles p
where 'main' = any (coalesce(p.pools, array[]::text[]))
   or p.is_platform_admin
   or p.id in (select distinct bagger_id from public.picks);

insert into public.pool_tournaments (pool_id, tournament_id, counts, picks_locked)
select '00000000-0000-4000-8000-000000000001', t.id, coalesce(t.is_pool_event, true), false
from public.tournaments t;

-- 3. pool_id on picks, posts, audit log -----------------------------------------
alter table public.picks add column pool_id uuid references public.pools (id);
update public.picks set pool_id = '00000000-0000-4000-8000-000000000001';
alter table public.picks alter column pool_id set not null;
-- Season rules were global per person (a golfer once per season, one pick per week).
-- They become per pool. no_repeat_golfer is the live case-insensitive version.
drop index if exists public.no_repeat_golfer;
alter table public.picks
  drop constraint if exists picks_bagger_id_tournament_id_key,
  drop constraint if exists unique_bagger_golfer_season;
create unique index picks_pool_bagger_golfer_ci_key
  on public.picks (pool_id, bagger_id, lower(golfer_name));
alter table public.picks
  add constraint picks_pool_bagger_tournament_key unique (pool_id, bagger_id, tournament_id),
  add constraint picks_pool_bagger_golfer_key unique (pool_id, bagger_id, golfer_name),
  add constraint picks_membership_fkey foreign key (pool_id, bagger_id)
    references public.pool_memberships (pool_id, profile_id) on delete restrict;
create index picks_pool_tournament_idx on public.picks (pool_id, tournament_id);

alter table public.posts add column pool_id uuid references public.pools (id);
update public.posts set pool_id = '00000000-0000-4000-8000-000000000001';
alter table public.posts alter column pool_id set not null;
create index posts_pool_created_idx on public.posts (pool_id, created_at desc);

alter table public.pick_audit_log
  add column pool_id uuid references public.pools (id),
  add column reason text;
alter table public.pick_audit_log
  add constraint pick_audit_log_pool_chk check (table_name <> 'picks' or pool_id is not null) not valid;
create index pick_audit_log_pool_idx on public.pick_audit_log (pool_id, created_at desc);

-- 4. Helper functions (private) --------------------------------------------------
create or replace function private.my_profile_id()
returns uuid language sql stable security definer set search_path = '' as $$
  select p.id from public.profiles p where p.auth_user_id = auth.uid() limit 1;
$$;

create or replace function private.is_platform_admin()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.profiles p
    where p.auth_user_id = auth.uid() and p.is_platform_admin
  );
$$;

-- Old name, new meaning. Mookie's Pool policies and guards keep calling it.
create or replace function private.is_admin()
returns boolean language sql stable security definer set search_path = '' as $$
  select private.is_platform_admin();
$$;

create or replace function private.bagger_id_for_session()
returns uuid language sql stable security definer set search_path = '' as $$
  select private.my_profile_id();
$$;

create or replace function private.is_pool_member(p_pool uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.pool_memberships m
    where m.pool_id = p_pool and m.profile_id = private.my_profile_id()
      and m.status in ('active', 'inactive')
  );
$$;

create or replace function private.is_active_pool_member(p_pool uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.pool_memberships m
    where m.pool_id = p_pool and m.profile_id = private.my_profile_id() and m.status = 'active'
  );
$$;

create or replace function private.is_pool_commissioner(p_pool uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.pool_memberships m
    where m.pool_id = p_pool and m.profile_id = private.my_profile_id()
      and m.role = 'commissioner' and m.status = 'active'
  );
$$;

create or replace function private.can_manage_pool(p_pool uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select private.is_platform_admin() or private.is_pool_commissioner(p_pool);
$$;

-- Can the signed-in person see a pool row (member, invitee, or admin)?
create or replace function private.can_see_pool(p_pool uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select private.is_platform_admin() or exists (
    select 1 from public.pool_memberships m
    where m.pool_id = p_pool and m.profile_id = private.my_profile_id()
      and m.status in ('invited', 'active', 'inactive')
  );
$$;

-- Does the signed-in person share an active/inactive pool with this profile
-- (commissioners also see people they invited)?
create or replace function private.shares_pool_with(p_profile uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select p_profile = private.my_profile_id()
    or private.is_platform_admin()
    or exists (
      select 1
      from public.pool_memberships me
      join public.pool_memberships them on them.pool_id = me.pool_id
      where me.profile_id = private.my_profile_id()
        and me.status in ('active', 'inactive')
        and them.profile_id = p_profile
        and (them.status in ('active', 'inactive') or me.role = 'commissioner')
    );
$$;

-- Email is visible to the person, the platform admin, and a commissioner of
-- any pool the person belongs to. Birth date, GHIN and equipment stay
-- person + platform admin only.
create or replace function private.can_see_profile_email(p_profile uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select p_profile = private.my_profile_id()
    or private.is_platform_admin()
    or exists (
      select 1
      from public.pool_memberships me
      join public.pool_memberships them on them.pool_id = me.pool_id
      where me.profile_id = private.my_profile_id()
        and me.role = 'commissioner' and me.status = 'active'
        and them.profile_id = p_profile
    );
$$;

create or replace function private.can_see_profile_private(p_profile uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select p_profile = private.my_profile_id() or private.is_platform_admin();
$$;

-- True only inside the sign-in/invite RPCs below, which set it for their own transaction.
create or replace function private.in_rpc()
returns boolean language sql stable set search_path = '' as $$
  select coalesce(current_setting('private.rpc', true), '') = 'on';
$$;

-- Pool-aware pick window. The old one-argument version stays for Mookie's Pool.
create or replace function private.picks_are_open(p_pool uuid, p_tournament uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
    from public.tournaments t
    left join public.pool_tournaments pt
      on pt.pool_id = p_pool and pt.tournament_id = t.id
    where t.id = p_tournament
      and coalesce(t.picks_locked, false) = false
      and coalesce(pt.picks_locked, false) = false
      and (coalesce(pt.pick_deadline, t.pick_deadline) is null
           or coalesce(pt.pick_deadline, t.pick_deadline) > now())
  );
$$;

do $$
declare f text;
begin
  foreach f in array array[
    'private.my_profile_id()', 'private.is_platform_admin()', 'private.is_admin()',
    'private.bagger_id_for_session()', 'private.is_pool_member(uuid)',
    'private.is_active_pool_member(uuid)', 'private.is_pool_commissioner(uuid)',
    'private.can_manage_pool(uuid)', 'private.can_see_pool(uuid)',
    'private.shares_pool_with(uuid)', 'private.can_see_profile_email(uuid)',
    'private.can_see_profile_private(uuid)', 'private.picks_are_open(uuid, uuid)', 'private.in_rpc()'
  ] loop
    execute format('revoke all on function %s from public', f);
    execute format('grant execute on function %s to anon, authenticated, service_role', f);
  end loop;
end $$;

-- 5. Guards and audit -------------------------------------------------------------
create or replace function private.guard_profiles_write()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if private.is_trusted_writer() or private.is_platform_admin() or private.in_rpc() then
    return new;
  end if;
  if tg_op = 'INSERT' then
    raise exception 'profiles are created at sign-in or by an admin';
  end if;
  if new.id is distinct from old.id then
    raise exception 'profile id cannot be changed';
  end if;
  if new.is_platform_admin is distinct from old.is_platform_admin
     or new.can_create_pools is distinct from old.can_create_pools
     or new.auth_user_id is distinct from old.auth_user_id
     or new.created_at is distinct from old.created_at
     or new.is_active is distinct from old.is_active
     or new.pools is distinct from old.pools then
    raise exception 'only an admin can change account or membership fields';
  end if;
  if new.id = private.my_profile_id() then
    if new.email is distinct from old.email then
      raise exception 'email follows your sign-in email; change it in account settings';
    end if;
    return new;
  end if;
  -- Teammates in the same pool may change each other's avatar and nothing else.
  if (to_jsonb(new) - 'avatar_url') is distinct from (to_jsonb(old) - 'avatar_url') then
    raise exception 'you can only edit your own profile';
  end if;
  return new;
end;
$$;

drop trigger if exists profiles_guard_write on public.profiles;
create trigger profiles_guard_write
  before insert or update on public.profiles
  for each row execute function private.guard_profiles_write();
drop function if exists private.guard_baggers_write();

create or replace function private.guard_picks_write()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_pool uuid := coalesce(new.pool_id, old.pool_id);
begin
  if private.is_trusted_writer() or private.can_manage_pool(v_pool) then
    if tg_op = 'UPDATE' and new.pool_id is distinct from old.pool_id then
      raise exception 'a pick cannot move to another pool';
    end if;
    return new;
  end if;

  if tg_op = 'INSERT' then
    if new.bagger_id is distinct from private.my_profile_id() then
      raise exception 'you can only create your own pick';
    end if;
    if not private.is_active_pool_member(new.pool_id) then
      raise exception 'you are not an active member of this pool';
    end if;
    if not private.picks_are_open(new.pool_id, new.tournament_id) then
      raise exception 'picks are closed for this tournament';
    end if;
    new.earnings := 0;
    new.finish_position := null;
    return new;
  end if;

  if old.bagger_id is distinct from private.my_profile_id()
     or new.bagger_id is distinct from old.bagger_id
     or new.pool_id is distinct from old.pool_id
     or new.tournament_id is distinct from old.tournament_id then
    raise exception 'you can only change your own pick';
  end if;
  if not private.picks_are_open(old.pool_id, old.tournament_id) then
    raise exception 'picks are closed for this tournament';
  end if;
  new.earnings := old.earnings;
  new.finish_position := old.finish_position;
  new.submitted_at := old.submitted_at;
  return new;
end;
$$;

create or replace function private.audit_pick_override()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  old_row jsonb; new_row jsonb; row_data jsonb;
  subject uuid; tournament uuid; own_subject uuid; v_pool uuid;
  can_override boolean; is_override boolean; is_open boolean;
begin
  if tg_op <> 'INSERT' then old_row := to_jsonb(old); end if;
  if tg_op <> 'DELETE' then new_row := to_jsonb(new); end if;
  row_data := coalesce(new_row, old_row);
  tournament := nullif(row_data ->> 'tournament_id', '')::uuid;
  v_pool := nullif(row_data ->> 'pool_id', '')::uuid;

  if tg_table_name = 'picks' then
    subject := nullif(row_data ->> 'bagger_id', '')::uuid;
    own_subject := private.my_profile_id();
    can_override := private.can_manage_pool(v_pool);
    is_open := private.picks_are_open(v_pool, tournament);
  else
    subject := nullif(row_data ->> 'member_id', '')::uuid;
    own_subject := private.contest_member_id_for_session();
    can_override := private.is_admin();
    is_open := private.picks_are_open(tournament);
  end if;

  is_override := can_override
    and not private.is_trusted_writer()
    and (not is_open or subject is distinct from own_subject);

  if is_override then
    insert into public.pick_audit_log (
      actor_id, actor_email, action, table_name, row_id, subject_id,
      tournament_id, old_value, new_value, pool_id
    ) values (
      auth.uid(), nullif(private.jwt_email(), ''), lower(tg_op), tg_table_name,
      nullif(row_data ->> 'id', '')::uuid, subject, tournament,
      old_row, new_row, v_pool
    );
  end if;

  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;

-- Last commissioner cannot be removed or demoted (platform admin can still fix it by SQL).
create or replace function private.guard_membership_commissioner()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  losing boolean;
begin
  if old.role = 'commissioner' and old.status = 'active' then
    losing := tg_op = 'DELETE' or new.role <> 'commissioner' or new.status <> 'active';
    if losing
       and not exists (
         select 1 from public.pool_memberships m
         where m.pool_id = old.pool_id and m.profile_id <> old.profile_id
           and m.role = 'commissioner' and m.status = 'active')
       and exists (select 1 from public.pools p where p.id = old.pool_id and p.status <> 'archived') then
      raise exception 'a pool needs at least one active commissioner';
    end if;
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;
drop trigger if exists pool_memberships_guard_commissioner on public.pool_memberships;
create trigger pool_memberships_guard_commissioner
  before update or delete on public.pool_memberships
  for each row execute function private.guard_membership_commissioner();

-- A commissioner may move a pool's deadline, but not past the tournament's opening day
-- (until first_tee_at exists: start_date + 1 day, New York time). Stops "reopen" after play starts.
create or replace function private.guard_pool_tournaments_write()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_start date;
begin
  if private.is_trusted_writer() or private.is_platform_admin() then
    return new;
  end if;
  if tg_op = 'UPDATE' and (new.pool_id is distinct from old.pool_id or new.tournament_id is distinct from old.tournament_id) then
    raise exception 'pool and tournament cannot change';
  end if;
  if new.pick_deadline is not null then
    select t.start_date into v_start from public.tournaments t where t.id = new.tournament_id;
    if v_start is not null
       and new.pick_deadline > ((v_start::timestamp + interval '1 day') at time zone 'America/New_York') then
      raise exception 'a pick deadline cannot be later than the first day of the tournament';
    end if;
  end if;
  return new;
end;
$$;
revoke all on function private.guard_pool_tournaments_write() from public;
grant execute on function private.guard_pool_tournaments_write() to anon, authenticated, service_role;
drop trigger if exists pool_tournaments_guard_write on public.pool_tournaments;
create trigger pool_tournaments_guard_write
  before insert or update on public.pool_tournaments
  for each row execute function private.guard_pool_tournaments_write();

alter table public.profiles enable trigger user;
alter table public.picks enable trigger user;

revoke all on function private.guard_profiles_write() from public;
revoke all on function private.guard_picks_write() from public;
revoke all on function private.audit_pick_override() from public;
revoke all on function private.guard_membership_commissioner() from public;
grant execute on function private.guard_profiles_write() to anon, authenticated, service_role;
grant execute on function private.guard_picks_write() to anon, authenticated, service_role;
grant execute on function private.audit_pick_override() to anon, authenticated, service_role;
grant execute on function private.guard_membership_commissioner() to anon, authenticated, service_role;

-- 6. Row level security -----------------------------------------------------------
alter table public.pools enable row level security;
alter table public.pool_memberships enable row level security;
alter table public.pool_tournaments enable row level security;

-- New tables: Supabase default privileges grant everything to anon/authenticated. Undo that.
revoke all on table public.pools, public.pool_memberships, public.pool_tournaments
  from public, anon, authenticated;
grant select on public.pool_memberships to authenticated;
-- invite_code is not readable by members; commissioners get it through v_my_pools.
grant select (id, name, slug, season, pool_type, status, owner_id, invite_enabled,
              invite_expires_at, settings, created_at, archived_at)
  on public.pools to authenticated;
grant select, insert, update on public.pool_tournaments to authenticated;

create policy pools_select on public.pools
  for select to authenticated
  using ((select private.can_see_pool(id)));

create policy pool_memberships_select on public.pool_memberships
  for select to authenticated
  using (
    (select private.is_platform_admin())
    or profile_id = (select private.my_profile_id())
    or (select private.is_pool_member(pool_id))
  );

create policy pool_tournaments_select on public.pool_tournaments
  for select to authenticated
  using ((select private.can_see_pool(pool_id)));
create policy pool_tournaments_insert on public.pool_tournaments
  for insert to authenticated
  with check ((select private.can_manage_pool(pool_id)));
create policy pool_tournaments_update on public.pool_tournaments
  for update to authenticated
  using ((select private.can_manage_pool(pool_id)))
  with check ((select private.can_manage_pool(pool_id)));

-- profiles: rows for people you share a pool with (+ yourself, + platform admin)
drop policy if exists baggers_select on public.profiles;
drop policy if exists baggers_update_member on public.profiles;
drop policy if exists baggers_admin_all on public.profiles;
create policy profiles_select on public.profiles
  for select to authenticated
  using ((select private.shares_pool_with(id)));
create policy profiles_update on public.profiles
  for update to authenticated
  using ((select private.shares_pool_with(id)))
  with check ((select private.shares_pool_with(id)));
create policy profiles_admin_all on public.profiles
  for all to authenticated
  using ((select private.is_platform_admin()))
  with check ((select private.is_platform_admin()));

revoke all on table public.profiles from anon;
revoke insert, delete on table public.profiles from authenticated;

-- picks: scoped to the pool
drop policy if exists picks_select on public.picks;
drop policy if exists picks_insert_own on public.picks;
drop policy if exists picks_update_own on public.picks;
drop policy if exists picks_admin_all on public.picks;
create policy picks_select on public.picks
  for select to authenticated
  using ((select private.is_platform_admin()) or (select private.is_pool_member(pool_id)));
create policy picks_insert_own on public.picks
  for insert to authenticated
  with check (
    bagger_id = (select private.my_profile_id())
    and (select private.is_active_pool_member(pool_id))
    and (select private.picks_are_open(pool_id, tournament_id))
    and coalesce(earnings, 0) = 0
    and finish_position is null
  );
create policy picks_update_own on public.picks
  for update to authenticated
  using (
    bagger_id = (select private.my_profile_id())
    and (select private.is_active_pool_member(pool_id))
    and (select private.picks_are_open(pool_id, tournament_id))
  )
  with check (
    bagger_id = (select private.my_profile_id())
    and (select private.is_active_pool_member(pool_id))
    and (select private.picks_are_open(pool_id, tournament_id))
  );
create policy picks_manage on public.picks
  for all to authenticated
  using ((select private.can_manage_pool(pool_id)))
  with check ((select private.can_manage_pool(pool_id)));
revoke all on table public.picks from anon;

-- posts: the board belongs to the pool
drop policy if exists "authenticated users can delete posts" on public.posts;
drop policy if exists "authenticated users can insert posts" on public.posts;
drop policy if exists "authenticated users can read posts" on public.posts;
drop policy if exists "authenticated users can update posts" on public.posts;
create policy posts_select on public.posts
  for select to authenticated
  using ((select private.is_platform_admin()) or (select private.is_pool_member(pool_id)));
create policy posts_insert on public.posts
  for insert to authenticated
  with check ((select private.is_active_pool_member(pool_id)));
create policy posts_update on public.posts
  for update to authenticated
  using ((select private.is_pool_member(pool_id)))
  with check ((select private.is_pool_member(pool_id)));
create policy posts_delete on public.posts
  for delete to authenticated
  using (
    (select private.can_manage_pool(pool_id))
    or bagger_name = (select p.name from public.profiles p where p.id = (select private.my_profile_id()))
  );

-- audit log: the pool's commissioner and the platform admin
drop policy if exists pick_audit_log_admin_select on public.pick_audit_log;
create policy pick_audit_log_select on public.pick_audit_log
  for select to authenticated
  using (
    (select private.is_platform_admin())
    or (pool_id is not null and (select private.is_pool_commissioner(pool_id)))
  );

-- 7. Safe views and the screens' read models ----------------------------------------
drop view if exists public.baggers_safe;
create or replace view public.profiles_safe
with (security_barrier = true, security_invoker = false) as
select
  p.id, p.name, p.username, p.avatar_url, p.is_active, p.created_at,
  case when private.can_see_profile_email(p.id) then p.email end as email,
  case when private.can_see_profile_private(p.id) then p.dob end as dob,
  case when private.can_see_profile_private(p.id) then p.ghin_number end as ghin_number,
  case when private.can_see_profile_private(p.id) then p.driver end as driver,
  case when private.can_see_profile_private(p.id) then p.fairway_wood end as fairway_wood,
  case when private.can_see_profile_private(p.id) then p.irons end as irons,
  case when private.can_see_profile_private(p.id) then p.putter end as putter,
  case when private.can_see_profile_private(p.id) then p.golf_ball end as golf_ball,
  case when private.can_see_profile_private(p.id) then p.shirt_brands end as shirt_brands,
  case when private.can_see_profile_private(p.id) then p.pant_brands end as pant_brands,
  case when private.can_see_profile_private(p.id) then p.shoe_brands end as shoe_brands,
  case when private.can_see_profile_private(p.id) then p.weather_gear_brands end as weather_gear_brands,
  case when private.can_see_profile_private(p.id) then p.custom_shirt end as custom_shirt,
  case when private.can_see_profile_private(p.id) then p.custom_pant end as custom_pant,
  case when private.can_see_profile_private(p.id) then p.custom_shoe end as custom_shoe,
  case when private.can_see_profile_private(p.id) then p.custom_weather end as custom_weather
from public.profiles p
where private.shares_pool_with(p.id);

-- The signed-in person's own row, including flags the table grants hide.
create or replace view public.my_profile
with (security_barrier = true, security_invoker = false) as
select p.id, p.name, p.username, p.avatar_url, p.email, p.is_platform_admin, p.can_create_pools, p.created_at
from public.profiles p
where p.id = private.my_profile_id();

create or replace view public.v_my_pools
with (security_barrier = true, security_invoker = false) as
select
  pl.id as pool_id, pl.name, pl.slug, pl.season, pl.pool_type, pl.status as pool_status,
  m.role, m.status as membership_status,
  case when m.role = 'commissioner' and m.status = 'active' then pl.invite_code end as invite_code,
  pl.invite_enabled
from public.pool_memberships m
join public.pools pl on pl.id = m.pool_id
where m.profile_id = private.my_profile_id()
  and m.status in ('invited', 'active', 'inactive');

create or replace view public.v_pool_events
with (security_invoker = true) as
select
  pt.pool_id, t.id as tournament_id, t.week_number, t.name, t.course, t.purse,
  t.start_date, t.end_date, pt.counts,
  coalesce(pt.pick_deadline, t.pick_deadline) as pick_deadline,
  (coalesce(t.picks_locked, false) or pt.picks_locked) as locked,
  private.picks_are_open(pt.pool_id, t.id) as is_open
from public.pool_tournaments pt
join public.tournaments t on t.id = pt.tournament_id;

create or replace view public.v_pool_season_leaderboard
with (security_invoker = true) as
select
  pk.pool_id, pk.bagger_id as profile_id, coalesce(pr.name, 'Former member') as name,
  count(*) as picks_made,
  coalesce(sum(pk.earnings), 0) as season_total,
  count(*) filter (where pk.finish_position = 1) as wins
from public.picks pk
left join public.profiles pr on pr.id = pk.bagger_id
group by pk.pool_id, pk.bagger_id, pr.name;

revoke all on table public.profiles_safe, public.my_profile, public.v_my_pools,
  public.v_pool_events, public.v_pool_season_leaderboard from public, anon, authenticated;
grant select on public.profiles_safe, public.my_profile, public.v_my_pools,
  public.v_pool_events, public.v_pool_season_leaderboard to authenticated;

-- The old directory view listed every row. Replaced by profiles_safe.
drop view if exists public.baggers_safe;

-- Hardening found while archiving: Supabase default privileges gave anon and authenticated
-- INSERT/UPDATE/DELETE on the *_safe views. They are auto-updatable views owned by postgres,
-- so those grants reach the base table past RLS. Reads only, please.
revoke insert, update, delete, truncate, trigger, references
  on table public.contest_members_safe from public, anon, authenticated;

-- 8. RPCs -----------------------------------------------------------------------------
-- All writes to pools and memberships go through these. Each checks the caller.
create or replace function public.claim_profile(p_name text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_email text; v_confirmed timestamptz; v_id uuid;
begin
  if v_uid is null then raise exception 'sign in first'; end if;
  perform set_config('private.rpc', 'on', true);
  select id into v_id from public.profiles where auth_user_id = v_uid;
  if v_id is not null then return v_id; end if;

  select u.email, u.email_confirmed_at into v_email, v_confirmed from auth.users u where u.id = v_uid;
  if v_email is null or v_confirmed is null then
    raise exception 'confirm your email address first';
  end if;

  update public.profiles
     set auth_user_id = v_uid
   where lower(email) = lower(v_email) and auth_user_id is null
   returning id into v_id;
  if v_id is not null then return v_id; end if;

  if exists (select 1 from public.profiles where lower(email) = lower(v_email)) then
    raise exception 'this email already belongs to another account';
  end if;

  insert into public.profiles (name, email, auth_user_id, pools)
  values (coalesce(nullif(btrim(p_name), ''), split_part(v_email, '@', 1)), lower(v_email), v_uid, array[]::text[])
  returning id into v_id;
  return v_id;
end;
$$;

create or replace function public.pool_preview(p_code text)
returns table (name text, season integer, commissioner text)
language sql stable security definer set search_path = '' as $$
  select pl.name, pl.season, o.name
  from public.pools pl
  join public.profiles o on o.id = pl.owner_id
  where pl.invite_code = lower(btrim(p_code))
    and pl.invite_enabled and pl.status <> 'archived'
    and (pl.invite_expires_at is null or pl.invite_expires_at > now());
$$;

create or replace function public.create_pool(p_name text, p_season integer)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  me public.profiles;
  v_id uuid := gen_random_uuid();
  v_slug text;
begin
  select * into me from public.profiles where id = private.my_profile_id();
  if me.id is null then raise exception 'sign in first'; end if;
  if not (me.is_platform_admin or me.can_create_pools) then
    raise exception 'ask the site admin to enable pool creation for your account';
  end if;
  if (select count(*) from public.pools where owner_id = me.id and status <> 'archived') >= 5
     and not me.is_platform_admin then
    raise exception 'pool limit reached';
  end if;
  v_slug := trim(both '-' from regexp_replace(lower(p_name), '[^a-z0-9]+', '-', 'g'));
  if char_length(v_slug) < 2 then v_slug := 'pool'; end if;
  v_slug := left(v_slug, 30) || '-' || p_season::text || '-' || substr(replace(v_id::text, '-', ''), 1, 4);

  insert into public.pools (id, name, slug, season, owner_id)
  values (v_id, btrim(p_name), v_slug, p_season, me.id);
  insert into public.pool_memberships (pool_id, profile_id, role, status, joined_at)
  values (v_id, me.id, 'commissioner', 'active', now());
  insert into public.pool_tournaments (pool_id, tournament_id, counts)
  select v_id, t.id, coalesce(t.is_pool_event, true)
  from public.tournaments t
  where extract(year from t.start_date) = p_season;
  return v_id;
end;
$$;

create or replace function public.join_pool(p_code text default null, p_pool_id uuid default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  me uuid := private.my_profile_id();
  pl public.pools;
  m public.pool_memberships;
begin
  if me is null then raise exception 'sign in first'; end if;
  if p_code is not null then
    select * into pl from public.pools
    where invite_code = lower(btrim(p_code)) and invite_enabled and status <> 'archived'
      and (invite_expires_at is null or invite_expires_at > now());
  elsif p_pool_id is not null then
    select pl2.* into pl from public.pools pl2
    join public.pool_memberships i on i.pool_id = pl2.id and i.profile_id = me and i.status = 'invited'
    where pl2.id = p_pool_id and pl2.status <> 'archived';
  end if;
  if pl.id is null then raise exception 'invite not valid'; end if;

  select * into m from public.pool_memberships where pool_id = pl.id and profile_id = me;
  if m.profile_id is null then
    insert into public.pool_memberships (pool_id, profile_id, role, status, joined_at)
    values (pl.id, me, 'member', 'active', now());
  elsif m.status = 'removed' and p_pool_id is null then
    raise exception 'ask the commissioner to add you back';
  elsif m.status in ('invited', 'inactive', 'removed') then
    update public.pool_memberships set status = 'active', joined_at = coalesce(joined_at, now())
    where pool_id = pl.id and profile_id = me;
  end if;
  return pl.id;
end;
$$;

create or replace function public.leave_pool(p_pool uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  update public.pool_memberships set status = 'removed'
  where pool_id = p_pool and profile_id = private.my_profile_id();
end;
$$;

create or replace function public.pool_add_member(p_pool uuid, p_email text, p_name text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_email text := lower(btrim(p_email));
  v_profile uuid;
begin
  if not private.can_manage_pool(p_pool) then raise exception 'commissioners only'; end if;
  perform set_config('private.rpc', 'on', true);
  if v_email is null or v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'enter a valid email'; end if;
  select id into v_profile from public.profiles where lower(email) = v_email;
  if v_profile is null then
    insert into public.profiles (name, email, pools)
    values (coalesce(nullif(btrim(p_name), ''), split_part(v_email, '@', 1)), v_email, array[]::text[])
    returning id into v_profile;
  end if;
  insert into public.pool_memberships (pool_id, profile_id, role, status, invited_by)
  values (p_pool, v_profile, 'member', 'invited', private.my_profile_id())
  on conflict (pool_id, profile_id) do update
    set status = case when public.pool_memberships.status = 'removed' then 'invited' else public.pool_memberships.status end;
  return v_profile;
end;
$$;

create or replace function public.pool_set_member(
  p_pool uuid, p_profile uuid, p_role text default null, p_status text default null)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not private.can_manage_pool(p_pool) then raise exception 'commissioners only'; end if;
  if p_role is not null and p_role not in ('commissioner', 'member') then raise exception 'bad role'; end if;
  if p_status is not null and p_status not in ('invited', 'active', 'inactive', 'removed') then raise exception 'bad status'; end if;
  update public.pool_memberships
     set role = coalesce(p_role, role), status = coalesce(p_status, status),
         joined_at = case when coalesce(p_status, status) = 'active' then coalesce(joined_at, now()) else joined_at end
   where pool_id = p_pool and profile_id = p_profile;
  if not found then raise exception 'not a member of this pool'; end if;
end;
$$;

create or replace function public.update_pool(
  p_pool uuid, p_name text default null, p_invite_enabled boolean default null,
  p_invite_expires_at timestamptz default null, p_status text default null,
  p_rotate_code boolean default false)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not private.can_manage_pool(p_pool) then raise exception 'commissioners only'; end if;
  if p_status is not null and p_status not in ('setup', 'active', 'archived') then raise exception 'bad status'; end if;
  update public.pools set
    name = coalesce(nullif(btrim(p_name), ''), name),
    invite_enabled = coalesce(p_invite_enabled, invite_enabled),
    invite_expires_at = coalesce(p_invite_expires_at, invite_expires_at),
    status = coalesce(p_status, status),
    archived_at = case when p_status = 'archived' then now() when p_status is not null then null else archived_at end,
    invite_code = case when p_rotate_code then encode(extensions.gen_random_bytes(8), 'hex') else invite_code end
  where id = p_pool;
end;
$$;

do $$
declare f text;
begin
  foreach f in array array[
    'public.claim_profile(text)', 'public.create_pool(text, integer)',
    'public.join_pool(text, uuid)', 'public.leave_pool(uuid)',
    'public.pool_add_member(uuid, text, text)', 'public.pool_set_member(uuid, uuid, text, text)',
    'public.update_pool(uuid, text, boolean, timestamptz, text, boolean)'
  ] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated, service_role', f);
  end loop;
end $$;
revoke all on function public.pool_preview(text) from public;
grant execute on function public.pool_preview(text) to anon, authenticated, service_role;

-- 9. Post-checks: nothing lost -----------------------------------------------------------
do $$
declare b record; now_val numeric;
begin
  for b in select * from private.multipool_baseline loop
    now_val := case b.metric
      when 'people' then (select count(*) from public.profiles)
      when 'picks' then (select count(*) from public.picks)
      when 'picks_earnings' then (select coalesce(sum(earnings), 0) from public.picks)
      when 'posts' then (select count(*) from public.posts)
      when 'tournaments' then (select count(*) from public.tournaments)
      when 'contest_members' then (select count(*) from public.contest_members)
      when 'contest_picks' then (select count(*) from public.contest_picks)
    end;
    if now_val is distinct from b.value then
      raise exception 'multipool: % changed from % to %', b.metric, b.value, now_val;
    end if;
  end loop;
  if exists (select 1 from public.picks pk where not exists (
      select 1 from public.pool_memberships m where m.pool_id = pk.pool_id and m.profile_id = pk.bagger_id)) then
    raise exception 'multipool: a pick has no membership';
  end if;
end $$;
```

## Appendix B: `supabase/rollback/20261209120000_multipool_phase2_down.sql`

```sql
-- DOWN for 20261209120000_multipool_phase2.sql. Returns structure to the post-Phase-0 state
-- (archive tag archive-pre-multipool-2026-12-08). Run only with Kyle's OK, and deploy the previous
-- app release (tag archive-pre-multipool-2026-12-08, deployment dpl_7Aaqi4xv3VVcvcwhw9jJwG8yZFWu) with it.
--
-- Pool #1's people, picks and posts are kept. Anything in other pools is NOT silently dropped:
-- the script stops and tells you to export and remove it first.
-- Old function bodies and policies below are the exact live definitions captured in the archive.

do $$
begin
  if exists (select 1 from public.picks where pool_id <> '00000000-0000-4000-8000-000000000001')
     or exists (select 1 from public.posts where pool_id <> '00000000-0000-4000-8000-000000000001') then
    raise exception 'down: picks or posts exist in other pools. Export them (see ROLLBACK.md) and delete them first.';
  end if;
  if exists (select 1 from public.pools where id <> '00000000-0000-4000-8000-000000000001') then
    raise exception 'down: other pools exist. Export and delete them first so nothing is dropped silently.';
  end if;
  if exists (select 1 from public.profiles where email is null) then
    raise exception 'down: profiles without an email exist; baggers.email was NOT NULL';
  end if;
end $$;

-- 1. Policies and views added by the migration
drop policy if exists profiles_select on public.profiles;
drop policy if exists profiles_update on public.profiles;
drop policy if exists profiles_admin_all on public.profiles;
drop policy if exists picks_select on public.picks;
drop policy if exists picks_insert_own on public.picks;
drop policy if exists picks_update_own on public.picks;
drop policy if exists picks_manage on public.picks;
drop policy if exists posts_select on public.posts;
drop policy if exists posts_insert on public.posts;
drop policy if exists posts_update on public.posts;
drop policy if exists posts_delete on public.posts;
drop policy if exists pick_audit_log_select on public.pick_audit_log;
drop view if exists public.v_pool_season_leaderboard;
drop view if exists public.v_pool_events;
drop view if exists public.v_my_pools;
drop view if exists public.my_profile;
drop view if exists public.profiles_safe;

-- 2. RPCs
drop function if exists public.claim_profile(text);
drop function if exists public.pool_preview(text);
drop function if exists public.create_pool(text, integer);
drop function if exists public.join_pool(text, uuid);
drop function if exists public.leave_pool(uuid);
drop function if exists public.pool_add_member(uuid, text, text);
drop function if exists public.pool_set_member(uuid, uuid, text, text);
drop function if exists public.update_pool(uuid, text, boolean, timestamptz, text, boolean);

-- 3. Triggers
drop trigger if exists pool_memberships_guard_commissioner on public.pool_memberships;
drop trigger if exists profiles_guard_write on public.profiles;
drop trigger if exists picks_guard_write on public.picks;
drop trigger if exists picks_audit_override on public.picks;
drop trigger if exists contest_picks_audit_override on public.contest_picks;

-- 4. Pool columns, constraints, tables
alter table public.pick_audit_log drop constraint if exists pick_audit_log_pool_chk;
alter table public.pick_audit_log drop column if exists pool_id, drop column if exists reason;
alter table public.posts drop column if exists pool_id;
alter table public.picks drop constraint if exists picks_membership_fkey;
alter table public.picks drop constraint if exists picks_pool_bagger_tournament_key;
alter table public.picks drop constraint if exists picks_pool_bagger_golfer_key;
drop index if exists public.picks_pool_bagger_golfer_ci_key;
alter table public.picks drop column if exists pool_id;
alter table public.picks
  add constraint picks_bagger_id_tournament_id_key unique (bagger_id, tournament_id),
  add constraint unique_bagger_golfer_season unique (bagger_id, golfer_name);
create unique index no_repeat_golfer on public.picks (bagger_id, lower(golfer_name));
drop table if exists public.pool_tournaments;
drop table if exists public.pool_memberships;
drop table if exists public.pools;

-- 5. profiles back to baggers
drop index if exists public.profiles_email_ci_key;
alter table public.profiles
  drop column if exists auth_user_id,
  drop column if exists is_platform_admin,
  drop column if exists can_create_pools,
  alter column email set not null;
alter table public.profiles rename to baggers;
alter index if exists public.profiles_pkey rename to baggers_pkey;
alter index if exists public.profiles_email_key rename to baggers_email_key;
alter index if exists public.profiles_email_lower_idx rename to baggers_email_lower_idx;

-- 6. Old functions (exact live definitions)
drop function if exists private.guard_profiles_write();
drop function if exists private.guard_membership_commissioner();
drop function if exists private.guard_pool_tournaments_write();
CREATE OR REPLACE FUNCTION private.is_admin()
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select private.jwt_email() = 'kjbialek@gmail.com';
$function$;

CREATE OR REPLACE FUNCTION private.bagger_id_for_session()
 RETURNS uuid
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select b.id
  from public.baggers b
  where b.email is not null
    and lower(b.email) = private.jwt_email()
  order by b.created_at
  limit 1;
$function$;

CREATE OR REPLACE FUNCTION private.guard_baggers_write()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if private.is_trusted_writer() or private.is_admin() then
    return new;
  end if;

  if tg_op = 'INSERT' then
    raise exception 'only an admin can add baggers';
  end if;

  if new.id is distinct from old.id then
    raise exception 'bagger id cannot be changed';
  end if;

  if new.id = private.bagger_id_for_session() then
    if new.is_active is distinct from old.is_active
       or new.pools is distinct from old.pools
       or new.created_at is distinct from old.created_at then
      raise exception 'only an admin can change membership';
    end if;
    return new;
  end if;

  if (to_jsonb(new) - 'avatar_url') is distinct from (to_jsonb(old) - 'avatar_url') then
    raise exception 'you can only edit your own profile';
  end if;

  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION private.guard_picks_write()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if private.is_trusted_writer() or private.is_admin() then
    return new;
  end if;

  if tg_op = 'INSERT' then
    if new.bagger_id is distinct from private.bagger_id_for_session() then
      raise exception 'you can only create your own pick';
    end if;
    if not private.picks_are_open(new.tournament_id) then
      raise exception 'picks are closed for this tournament';
    end if;
    new.earnings := 0;
    new.finish_position := null;
    return new;
  end if;

  if old.bagger_id is distinct from private.bagger_id_for_session()
     or new.bagger_id is distinct from old.bagger_id
     or new.tournament_id is distinct from old.tournament_id then
    raise exception 'you can only change your own pick';
  end if;
  if not private.picks_are_open(old.tournament_id) then
    raise exception 'picks are closed for this tournament';
  end if;

  new.earnings := old.earnings;
  new.finish_position := old.finish_position;
  new.submitted_at := old.submitted_at;
  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION private.audit_pick_override()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  old_row jsonb;
  new_row jsonb;
  row_data jsonb;
  subject uuid;
  tournament uuid;
  own_subject uuid;
  is_override boolean;
begin
  if tg_op <> 'INSERT' then
    old_row := to_jsonb(old);
  end if;
  if tg_op <> 'DELETE' then
    new_row := to_jsonb(new);
  end if;
  row_data := coalesce(new_row, old_row);
  tournament := nullif(row_data ->> 'tournament_id', '')::uuid;

  if tg_table_name = 'picks' then
    subject := nullif(row_data ->> 'bagger_id', '')::uuid;
    own_subject := private.bagger_id_for_session();
  else
    subject := nullif(row_data ->> 'member_id', '')::uuid;
    own_subject := private.contest_member_id_for_session();
  end if;

  is_override := private.is_admin()
    and not private.is_trusted_writer()
    and (
      not private.picks_are_open(tournament)
      or subject is distinct from own_subject
    );

  if is_override then
    insert into public.pick_audit_log (
      actor_id,
      actor_email,
      action,
      table_name,
      row_id,
      subject_id,
      tournament_id,
      old_value,
      new_value
    ) values (
      auth.uid(),
      nullif(private.jwt_email(), ''),
      lower(tg_op),
      tg_table_name,
      nullif(row_data ->> 'id', '')::uuid,
      subject,
      tournament,
      old_row,
      new_row
    );
  end if;

  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$function$;

drop function if exists private.picks_are_open(uuid, uuid);
drop function if exists private.in_rpc();
drop function if exists private.can_see_profile_private(uuid);
drop function if exists private.can_see_profile_email(uuid);
drop function if exists private.shares_pool_with(uuid);
drop function if exists private.can_see_pool(uuid);
drop function if exists private.can_manage_pool(uuid);
drop function if exists private.is_pool_commissioner(uuid);
drop function if exists private.is_active_pool_member(uuid);
drop function if exists private.is_pool_member(uuid);
drop function if exists private.is_platform_admin();
drop function if exists private.my_profile_id();
drop table if exists private.multipool_baseline;

create trigger baggers_guard_write before insert or update on public.baggers
  for each row execute function private.guard_baggers_write();
create trigger picks_guard_write before insert or update on public.picks
  for each row execute function private.guard_picks_write();
create trigger picks_audit_override after insert or update or delete on public.picks
  for each row execute function private.audit_pick_override();
create trigger contest_picks_audit_override after insert or update or delete on public.contest_picks
  for each row execute function private.audit_pick_override();

-- 7. Old policies (exact live definitions)
create policy "baggers_admin_all" on public.baggers as permissive for all to authenticated using (( SELECT private.is_admin() AS is_admin)) with check (( SELECT private.is_admin() AS is_admin));
create policy "baggers_select" on public.baggers as permissive for select to anon, authenticated using (true);
create policy "baggers_update_member" on public.baggers as permissive for update to authenticated using (true) with check (true);
create policy "pick_audit_log_admin_select" on public.pick_audit_log as permissive for select to authenticated using (( SELECT private.is_admin() AS is_admin));
create policy "picks_admin_all" on public.picks as permissive for all to authenticated using (( SELECT private.is_admin() AS is_admin)) with check (( SELECT private.is_admin() AS is_admin));
create policy "picks_insert_own" on public.picks as permissive for insert to authenticated with check (((bagger_id = ( SELECT private.bagger_id_for_session() AS bagger_id_for_session)) AND ( SELECT private.picks_are_open(picks.tournament_id) AS picks_are_open) AND (COALESCE(earnings, (0)::numeric) = (0)::numeric) AND (finish_position IS NULL)));
create policy "picks_select" on public.picks as permissive for select to anon, authenticated using (true);
create policy "picks_update_own" on public.picks as permissive for update to authenticated using (((bagger_id = ( SELECT private.bagger_id_for_session() AS bagger_id_for_session)) AND ( SELECT private.picks_are_open(picks.tournament_id) AS picks_are_open))) with check (((bagger_id = ( SELECT private.bagger_id_for_session() AS bagger_id_for_session)) AND ( SELECT private.picks_are_open(picks.tournament_id) AS picks_are_open)));
create policy "authenticated users can delete posts" on public.posts as permissive for delete to authenticated using (true);
create policy "authenticated users can insert posts" on public.posts as permissive for insert to authenticated with check (true);
create policy "authenticated users can read posts" on public.posts as permissive for select to authenticated using (true);
create policy "authenticated users can update posts" on public.posts as permissive for update to authenticated using (true);

-- 8. Old view
create view public.baggers_safe with (security_barrier=true, security_invoker=false) as
 SELECT id,
    name,
    username,
    avatar_url,
    pools,
    is_active,
    created_at,
        CASE
            WHEN private.can_see_pii(email) THEN email
            ELSE NULL::text
        END AS email,
        CASE
            WHEN private.can_see_pii(email) THEN dob
            ELSE NULL::date
        END AS dob,
        CASE
            WHEN private.can_see_pii(email) THEN ghin_number
            ELSE NULL::text
        END AS ghin_number,
        CASE
            WHEN private.can_see_pii(email) THEN driver
            ELSE NULL::text
        END AS driver,
        CASE
            WHEN private.can_see_pii(email) THEN fairway_wood
            ELSE NULL::text
        END AS fairway_wood,
        CASE
            WHEN private.can_see_pii(email) THEN irons
            ELSE NULL::text
        END AS irons,
        CASE
            WHEN private.can_see_pii(email) THEN putter
            ELSE NULL::text
        END AS putter,
        CASE
            WHEN private.can_see_pii(email) THEN golf_ball
            ELSE NULL::text
        END AS golf_ball,
        CASE
            WHEN private.can_see_pii(email) THEN shirt_brands
            ELSE NULL::text[]
        END AS shirt_brands,
        CASE
            WHEN private.can_see_pii(email) THEN pant_brands
            ELSE NULL::text[]
        END AS pant_brands,
        CASE
            WHEN private.can_see_pii(email) THEN shoe_brands
            ELSE NULL::text[]
        END AS shoe_brands,
        CASE
            WHEN private.can_see_pii(email) THEN weather_gear_brands
            ELSE NULL::text[]
        END AS weather_gear_brands,
        CASE
            WHEN private.can_see_pii(email) THEN custom_shirt
            ELSE NULL::text
        END AS custom_shirt,
        CASE
            WHEN private.can_see_pii(email) THEN custom_pant
            ELSE NULL::text
        END AS custom_pant,
        CASE
            WHEN private.can_see_pii(email) THEN custom_shoe
            ELSE NULL::text
        END AS custom_shoe,
        CASE
            WHEN private.can_see_pii(email) THEN custom_weather
            ELSE NULL::text
        END AS custom_weather
   FROM baggers b;
revoke all on table public.baggers_safe from public;
grant select on table public.baggers_safe to anon, authenticated;

-- 9. Old grants
grant insert, delete on table public.baggers to authenticated;
grant select (id, name, username, avatar_url, pools, is_active) on table public.baggers to anon;
grant select on table public.picks to anon;
```

## Appendix C: `supabase/tests/multipool_assertions.sql`

```sql
-- Behavioral checks for 20261209120000_multipool_phase2.sql.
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
```

## Appendix D: `supabase/tests/run-multipool.sh`

```sh
#!/bin/sh
# Runs the multipool migration against THROWAWAY databases only. Never touches the live project.
#   PGHOST=/tmp PGPORT=5432 PGUSER=postgres sh supabase/tests/run-multipool.sh
# Needs a local Postgres 15+ with pgcrypto (postgresql-contrib). psql reads the usual PG* variables.
#
# DB 1: post-Phase-0 schema + synthetic data -> up -> 75 behavior checks.
# DB 2: same start -> up -> down (clean state, must succeed) -> up again -> checks again.
set -eu
ROOT="$(CDPATH= cd -- "$(dirname "$0")/../.." && pwd)"
T="$ROOT/supabase/tests"
UP="$ROOT/supabase/migrations/20261209120000_multipool_phase2.sql"
DOWN="$ROOT/supabase/rollback/20261209120000_multipool_phase2_down.sql"
export PGOPTIONS="-c client_min_messages=warning"
P="psql -v ON_ERROR_STOP=1 -q"

build() {  # $1 = database name
  $P -d postgres -c "drop database if exists \"$1\"" -c "create database \"$1\""
  $P -d "$1" -f "$T/fixtures/stub.sql"
    $P -d "$1" -f "$T/fixtures/post_phase0_schema.sql"
  $P -d "$1" -f "$T/fixtures/multipool_seed.sql"
  $P -d "$1" -c "insert into auth.users (id, email, email_confirmed_at) select gen_random_uuid(), email, now() from public.baggers"
}

build baggers_mp_test1
$P -d baggers_mp_test1 -f "$UP"
$P -d baggers_mp_test1 -f "$T/multipool_assertions.sql" | grep -E "passed"

build baggers_mp_test2
$P -d baggers_mp_test2 -f "$UP"
$P -d baggers_mp_test2 -f "$DOWN"
$P -d baggers_mp_test2 -tAc "select to_regclass('public.baggers') is not null and to_regclass('public.pools') is null" | grep -qx t
$P -d baggers_mp_test2 -f "$UP"
$P -d baggers_mp_test2 -f "$T/multipool_assertions.sql" | grep -E "passed"
echo "OK: up, checks, down, up, checks"
```

## Appendix E: `supabase/tests/fixtures/stub.sql`

```sql
-- Minimal stand-ins for what Supabase provides, for the throwaway test database only.
do $$ begin
  if not exists (select 1 from pg_roles where rolname='anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname='authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname='service_role') then create role service_role nologin bypassrls; end if;
end $$;
grant anon, authenticated, service_role to current_user;
create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;
create schema if not exists auth;
create table if not exists auth.users (id uuid primary key default gen_random_uuid(), email text, email_confirmed_at timestamptz);
create or replace function auth.jwt() returns jsonb language sql stable as
$$ select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
create or replace function auth.uid() returns uuid language sql stable as
$$ select nullif(auth.jwt() ->> 'sub', '')::uuid $$;
grant usage on schema public, auth, extensions to anon, authenticated, service_role;
grant execute on function auth.uid(), auth.jwt() to anon, authenticated, service_role;
```

## Appendix F: `supabase/tests/fixtures/multipool_seed.sql`

```sql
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
```

## Appendix G: `supabase/tests/fixtures/post_phase0_schema.sql`

```sql
-- Baggers (golf-pool) live schema export, Supabase project iijfldracspwgezcwhtg
-- Taken 2026-12-08 from master 51c8f5b, AFTER migration phase0_security (20261208140029). READ-ONLY export; reconstructed from catalogs.
-- Used as the starting schema for supabase/tests/run-multipool.sh. Reference/restore aid. For a faithful restore of structure+data prefer the JSON data dumps + this file. No secrets included.

create extension if not exists "uuid-ossp" with schema extensions;
create extension if not exists "pgcrypto" with schema extensions;
set check_function_bodies = off;
create schema if not exists private;

-- ===== TABLES =====
create table public.baggers (
  "id" uuid default gen_random_uuid() not null,
  "name" text not null,
  "email" text not null,
  "created_at" timestamp with time zone default now(),
  "avatar_url" text,
  "username" text,
  "dob" date,
  "ghin_number" text,
  "driver" text,
  "fairway_wood" text,
  "irons" text,
  "putter" text,
  "golf_ball" text,
  "shirt_brands" text[],
  "pant_brands" text[],
  "shoe_brands" text[],
  "weather_gear_brands" text[],
  "custom_shirt" text,
  "custom_pant" text,
  "custom_shoe" text,
  "custom_weather" text,
  "pools" text[] default ARRAY['main'::text],
  "is_active" boolean default true,
  constraint "baggers_pkey" PRIMARY KEY (id),
  constraint "baggers_email_key" UNIQUE (email)
);
create table public.contest_members (
  "id" uuid default gen_random_uuid() not null,
  "name" text not null,
  "email" text,
  "bagger_id" uuid,
  "created_at" timestamp with time zone default now(),
  "pools" text[] default ARRAY['contest'::text],
  "avatar_url" text,
  "username" text,
  "dob" date,
  "ghin_number" text,
  "driver" text,
  "fairway_wood" text,
  "irons" text,
  "putter" text,
  "golf_ball" text,
  "shirt_brands" text[],
  "pant_brands" text[],
  "shoe_brands" text[],
  "weather_gear_brands" text[],
  "custom_shirt" text,
  "custom_pant" text,
  "custom_shoe" text,
  "custom_weather" text,
  "is_active" boolean default true,
  constraint "contest_members_pkey" PRIMARY KEY (id)
);
create table public.contest_picks (
  "id" uuid default gen_random_uuid() not null,
  "member_id" uuid,
  "tournament_id" uuid,
  "golfer_name" text not null,
  "datagolf_name" text,
  "submitted_at" timestamp with time zone default now(),
  "tiebreaker" integer,
  constraint "contest_picks_pkey" PRIMARY KEY (id),
  constraint "contest_picks_member_id_tournament_id_golfer_name_key" UNIQUE (member_id, tournament_id, golfer_name)
);
create table public.contest_scores (
  "id" uuid default gen_random_uuid() not null,
  "pick_id" uuid,
  "member_id" uuid,
  "tournament_id" uuid,
  "golfer_name" text,
  "datagolf_name" text,
  "owgr_rank" integer,
  "finish_position" integer,
  "weighting" integer,
  "net_points" integer,
  "round_date" date default CURRENT_DATE,
  "updated_at" timestamp with time zone default now(),
  constraint "contest_scores_pkey" PRIMARY KEY (id)
);
create table public.contest_tournaments (
  "id" uuid default gen_random_uuid() not null,
  "tournament_id" uuid,
  "created_at" timestamp with time zone default now(),
  constraint "contest_tournaments_pkey" PRIMARY KEY (id)
);
create table public.datagolf_raw (
  "id" uuid default gen_random_uuid() not null,
  "endpoint" text not null,
  "data" jsonb not null,
  "created_at" timestamp with time zone default now(),
  constraint "datagolf_raw_pkey" PRIMARY KEY (id)
);
create table public.earnings_sync_log (
  "id" uuid default gen_random_uuid() not null,
  "tournament_id" uuid,
  "synced_at" timestamp with time zone default now(),
  "picks_updated" integer,
  "total_earnings" numeric,
  "first_found_at" timestamp with time zone,
  "notes" text,
  constraint "earnings_sync_log_pkey" PRIMARY KEY (id)
);
create table public.field_refresh_log (
  "id" uuid default gen_random_uuid() not null,
  "tournament_id" uuid,
  "refreshed_at" timestamp with time zone default now(),
  "player_count" integer,
  "first_field_found_at" timestamp with time zone,
  "run_number" integer,
  "notes" text,
  constraint "field_refresh_log_pkey" PRIMARY KEY (id)
);
create table public.pick_audit_log (
  "id" uuid default gen_random_uuid() not null,
  "created_at" timestamp with time zone default now() not null,
  "actor_id" uuid,
  "actor_email" text,
  "action" text not null,
  "table_name" text not null,
  "row_id" uuid,
  "subject_id" uuid,
  "tournament_id" uuid,
  "old_value" jsonb,
  "new_value" jsonb,
  constraint "pick_audit_log_pkey" PRIMARY KEY (id),
  constraint "pick_audit_log_action_chk" CHECK ((action = ANY (ARRAY['insert'::text, 'update'::text, 'delete'::text]))),
  constraint "pick_audit_log_table_chk" CHECK ((table_name = ANY (ARRAY['picks'::text, 'contest_picks'::text])))
);
create table public.picks (
  "id" uuid default gen_random_uuid() not null,
  "bagger_id" uuid,
  "tournament_id" uuid,
  "golfer_name" text not null,
  "earnings" numeric default 0,
  "submitted_at" timestamp with time zone default now(),
  "finish_position" integer,
  "datagolf_name" text,
  constraint "picks_pkey" PRIMARY KEY (id),
  constraint "picks_bagger_id_tournament_id_key" UNIQUE (bagger_id, tournament_id),
  constraint "unique_bagger_golfer_season" UNIQUE (bagger_id, golfer_name)
);
create table public.posts (
  "id" uuid default gen_random_uuid() not null,
  "bagger_name" text not null,
  "content" text not null,
  "category" text default 'banter'::text not null,
  "reactions" jsonb default '{}'::jsonb,
  "created_at" timestamp with time zone default now(),
  "image_url" text,
  constraint "posts_pkey" PRIMARY KEY (id)
);
create table public.tournament_results (
  "id" uuid default gen_random_uuid() not null,
  "tournament_id" uuid,
  "datagolf_event_id" integer,
  "player_name" text,
  "datagolf_name" text,
  "dg_id" integer,
  "fin_text" text,
  "finish_position" integer,
  "earnings" numeric,
  "r1" numeric,
  "r2" numeric,
  "r3" numeric,
  "r4" numeric,
  "total_to_par" numeric,
  "made_cut" boolean,
  "synced_at" timestamp with time zone default now(),
  constraint "tournament_results_pkey" PRIMARY KEY (id),
  constraint "tournament_results_tournament_id_datagolf_name_key" UNIQUE (tournament_id, datagolf_name)
);
create table public.tournaments (
  "id" uuid default gen_random_uuid() not null,
  "week_number" integer not null,
  "name" text not null,
  "course" text,
  "purse" numeric,
  "start_date" date,
  "end_date" date,
  "is_locked" boolean default false,
  "created_at" timestamp with time zone default now(),
  "picks_locked" boolean default false,
  "pick_deadline" timestamp with time zone,
  "datagolf_event_id" integer,
  "pool_week" integer,
  "logo_url" text,
  "is_pool_event" boolean default true,
  "end_datetime" timestamp with time zone,
  "contest_scoring_method" text default 'original'::text,
  constraint "tournaments_pkey" PRIMARY KEY (id),
  constraint "tournaments_week_number_key" UNIQUE (week_number)
);
create table public.weekly_field (
  "id" uuid default gen_random_uuid() not null,
  "player_name" text not null,
  "dg_id" integer,
  "owgr_rank" integer,
  "amateur" boolean default false,
  "updated_at" timestamp with time zone default now(),
  "event_name" text,
  "event_id" text,
  "display_name" text,
  "datagolf_name" text,
  "current_position" integer,
  "current_score" text,
  "score_r1" integer,
  "score_r2" integer,
  "score_r3" integer,
  "score_r4" integer,
  "total_score" integer,
  "score_to_par" integer,
  "total_to_par" integer,
  "current_round_score" integer,
  "thru" integer,
  "r1" integer,
  "r2" integer,
  "r3" integer,
  "r4" integer,
  "made_cut" boolean,
  constraint "weekly_field_pkey" PRIMARY KEY (id),
  constraint "weekly_field_dg_id_key" UNIQUE (dg_id)
);

-- ===== FOREIGN KEYS =====
alter table public.contest_members add constraint "contest_members_bagger_id_fkey" FOREIGN KEY (bagger_id) REFERENCES baggers(id);
alter table public.contest_picks add constraint "contest_picks_member_id_fkey" FOREIGN KEY (member_id) REFERENCES contest_members(id);
alter table public.contest_picks add constraint "contest_picks_tournament_id_fkey" FOREIGN KEY (tournament_id) REFERENCES tournaments(id);
alter table public.contest_scores add constraint "contest_scores_member_id_fkey" FOREIGN KEY (member_id) REFERENCES contest_members(id);
alter table public.contest_scores add constraint "contest_scores_pick_id_fkey" FOREIGN KEY (pick_id) REFERENCES contest_picks(id);
alter table public.contest_scores add constraint "contest_scores_tournament_id_fkey" FOREIGN KEY (tournament_id) REFERENCES tournaments(id);
alter table public.contest_tournaments add constraint "contest_tournaments_tournament_id_fkey" FOREIGN KEY (tournament_id) REFERENCES tournaments(id);
alter table public.earnings_sync_log add constraint "earnings_sync_log_tournament_id_fkey" FOREIGN KEY (tournament_id) REFERENCES tournaments(id);
alter table public.field_refresh_log add constraint "field_refresh_log_tournament_id_fkey" FOREIGN KEY (tournament_id) REFERENCES tournaments(id);
alter table public.picks add constraint "picks_bagger_id_fkey" FOREIGN KEY (bagger_id) REFERENCES baggers(id) ON DELETE CASCADE;
alter table public.picks add constraint "picks_tournament_id_fkey" FOREIGN KEY (tournament_id) REFERENCES tournaments(id) ON DELETE CASCADE;
alter table public.tournament_results add constraint "tournament_results_tournament_id_fkey" FOREIGN KEY (tournament_id) REFERENCES tournaments(id);

-- ===== INDEXES (non-constraint) =====
CREATE INDEX baggers_email_lower_idx ON public.baggers USING btree (lower(email));
CREATE INDEX contest_members_email_lower_idx ON public.contest_members USING btree (lower(email));
CREATE INDEX pick_audit_log_created_at_idx ON public.pick_audit_log USING btree (created_at DESC);
CREATE UNIQUE INDEX no_repeat_golfer ON public.picks USING btree (bagger_id, lower(golfer_name));
CREATE INDEX idx_tournament_results_datagolf_name ON public.tournament_results USING btree (datagolf_name);
CREATE INDEX idx_tournament_results_tournament_id ON public.tournament_results USING btree (tournament_id);

-- ===== ROW LEVEL SECURITY =====
alter table public.picks enable row level security;
alter table public.posts enable row level security;
alter table public.datagolf_raw enable row level security;
alter table public.earnings_sync_log enable row level security;
alter table public.field_refresh_log enable row level security;
alter table public.contest_tournaments enable row level security;
alter table public.contest_members enable row level security;
alter table public.contest_picks enable row level security;
alter table public.pick_audit_log enable row level security;
alter table public.weekly_field enable row level security;
alter table public.tournament_results enable row level security;
alter table public.baggers enable row level security;
alter table public.contest_scores enable row level security;
alter table public.tournaments enable row level security;

-- ===== FUNCTIONS (public + private) =====
-- private.audit_pick_override()  secdef=True owner=postgres acl=['postgres=X/postgres', 'anon=X/postgres', 'authenticated=X/postgres', 'service_role=X/postgres']
CREATE OR REPLACE FUNCTION private.audit_pick_override()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  old_row jsonb;
  new_row jsonb;
  row_data jsonb;
  subject uuid;
  tournament uuid;
  own_subject uuid;
  is_override boolean;
begin
  if tg_op <> 'INSERT' then
    old_row := to_jsonb(old);
  end if;
  if tg_op <> 'DELETE' then
    new_row := to_jsonb(new);
  end if;
  row_data := coalesce(new_row, old_row);
  tournament := nullif(row_data ->> 'tournament_id', '')::uuid;

  if tg_table_name = 'picks' then
    subject := nullif(row_data ->> 'bagger_id', '')::uuid;
    own_subject := private.bagger_id_for_session();
  else
    subject := nullif(row_data ->> 'member_id', '')::uuid;
    own_subject := private.contest_member_id_for_session();
  end if;

  is_override := private.is_admin()
    and not private.is_trusted_writer()
    and (
      not private.picks_are_open(tournament)
      or subject is distinct from own_subject
    );

  if is_override then
    insert into public.pick_audit_log (
      actor_id,
      actor_email,
      action,
      table_name,
      row_id,
      subject_id,
      tournament_id,
      old_value,
      new_value
    ) values (
      auth.uid(),
      nullif(private.jwt_email(), ''),
      lower(tg_op),
      tg_table_name,
      nullif(row_data ->> 'id', '')::uuid,
      subject,
      tournament,
      old_row,
      new_row
    );
  end if;

  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$function$;

-- private.bagger_id_for_session()  secdef=True owner=postgres acl=['postgres=X/postgres', 'authenticated=X/postgres']
CREATE OR REPLACE FUNCTION private.bagger_id_for_session()
 RETURNS uuid
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select b.id
  from public.baggers b
  where b.email is not null
    and lower(b.email) = private.jwt_email()
  order by b.created_at
  limit 1;
$function$;

-- private.can_see_pii(row_email text)  secdef=False owner=postgres acl=['postgres=X/postgres', 'anon=X/postgres', 'authenticated=X/postgres', 'service_role=X/postgres']
CREATE OR REPLACE FUNCTION private.can_see_pii(row_email text)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select private.is_admin()
    or (
      row_email is not null
      and private.jwt_email() <> ''
      and lower(row_email) = private.jwt_email()
    );
$function$;

-- private.contest_member_id_for_session()  secdef=True owner=postgres acl=['postgres=X/postgres', 'authenticated=X/postgres']
CREATE OR REPLACE FUNCTION private.contest_member_id_for_session()
 RETURNS uuid
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select c.id
  from public.contest_members c
  where c.email is not null
    and lower(c.email) = private.jwt_email()
  order by c.created_at
  limit 1;
$function$;

-- private.guard_baggers_write()  secdef=True owner=postgres acl=['postgres=X/postgres', 'anon=X/postgres', 'authenticated=X/postgres', 'service_role=X/postgres']
CREATE OR REPLACE FUNCTION private.guard_baggers_write()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if private.is_trusted_writer() or private.is_admin() then
    return new;
  end if;

  if tg_op = 'INSERT' then
    raise exception 'only an admin can add baggers';
  end if;

  if new.id is distinct from old.id then
    raise exception 'bagger id cannot be changed';
  end if;

  if new.id = private.bagger_id_for_session() then
    if new.is_active is distinct from old.is_active
       or new.pools is distinct from old.pools
       or new.created_at is distinct from old.created_at then
      raise exception 'only an admin can change membership';
    end if;
    return new;
  end if;

  if (to_jsonb(new) - 'avatar_url') is distinct from (to_jsonb(old) - 'avatar_url') then
    raise exception 'you can only edit your own profile';
  end if;

  return new;
end;
$function$;

-- private.guard_contest_members_write()  secdef=True owner=postgres acl=['postgres=X/postgres', 'anon=X/postgres', 'authenticated=X/postgres', 'service_role=X/postgres']
CREATE OR REPLACE FUNCTION private.guard_contest_members_write()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if private.is_trusted_writer() or private.is_admin() then
    return new;
  end if;

  if tg_op = 'INSERT' then
    raise exception 'only an admin can add contest members';
  end if;

  if new.id is distinct from old.id
     or new.id is distinct from private.contest_member_id_for_session() then
    raise exception 'you can only edit your own profile';
  end if;

  if new.is_active is distinct from old.is_active
     or new.pools is distinct from old.pools
     or new.bagger_id is distinct from old.bagger_id
     or new.created_at is distinct from old.created_at then
    raise exception 'only an admin can change membership';
  end if;

  return new;
end;
$function$;

-- private.guard_contest_picks_write()  secdef=True owner=postgres acl=['postgres=X/postgres', 'anon=X/postgres', 'authenticated=X/postgres', 'service_role=X/postgres']
CREATE OR REPLACE FUNCTION private.guard_contest_picks_write()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  member_id uuid := private.contest_member_id_for_session();
begin
  if private.is_trusted_writer() or private.is_admin() then
    if tg_op = 'DELETE' then
      return old;
    end if;
    return new;
  end if;

  if tg_op = 'DELETE' then
    if old.member_id is distinct from member_id
       or not private.picks_are_open(old.tournament_id) then
      raise exception 'you can only delete your own contest picks before the deadline';
    end if;
    return old;
  end if;

  if tg_op = 'INSERT' then
    if new.member_id is distinct from member_id
       or not private.picks_are_open(new.tournament_id) then
      raise exception 'you can only add your own contest picks before the deadline';
    end if;
    return new;
  end if;

  if old.member_id is distinct from member_id
     or new.member_id is distinct from old.member_id
     or new.tournament_id is distinct from old.tournament_id
     or not private.picks_are_open(old.tournament_id) then
    raise exception 'you can only change your own contest picks before the deadline';
  end if;
  return new;
end;
$function$;

-- private.guard_picks_write()  secdef=True owner=postgres acl=['postgres=X/postgres', 'anon=X/postgres', 'authenticated=X/postgres', 'service_role=X/postgres']
CREATE OR REPLACE FUNCTION private.guard_picks_write()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if private.is_trusted_writer() or private.is_admin() then
    return new;
  end if;

  if tg_op = 'INSERT' then
    if new.bagger_id is distinct from private.bagger_id_for_session() then
      raise exception 'you can only create your own pick';
    end if;
    if not private.picks_are_open(new.tournament_id) then
      raise exception 'picks are closed for this tournament';
    end if;
    new.earnings := 0;
    new.finish_position := null;
    return new;
  end if;

  if old.bagger_id is distinct from private.bagger_id_for_session()
     or new.bagger_id is distinct from old.bagger_id
     or new.tournament_id is distinct from old.tournament_id then
    raise exception 'you can only change your own pick';
  end if;
  if not private.picks_are_open(old.tournament_id) then
    raise exception 'picks are closed for this tournament';
  end if;

  new.earnings := old.earnings;
  new.finish_position := old.finish_position;
  new.submitted_at := old.submitted_at;
  return new;
end;
$function$;

-- private.guard_tournaments_update()  secdef=True owner=postgres acl=['postgres=X/postgres', 'anon=X/postgres', 'authenticated=X/postgres', 'service_role=X/postgres']
CREATE OR REPLACE FUNCTION private.guard_tournaments_update()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if private.is_trusted_writer() or private.is_admin() then
    return new;
  end if;

  if (to_jsonb(new) - 'contest_scoring_method')
       is distinct from (to_jsonb(old) - 'contest_scoring_method') then
    raise exception 'only an admin can change tournament details';
  end if;

  if new.contest_scoring_method is not null
     and new.contest_scoring_method not in ('original', 'standard_bet') then
    raise exception 'unknown contest scoring method';
  end if;

  return new;
end;
$function$;

-- private.is_admin()  secdef=False owner=postgres acl=['postgres=X/postgres', 'anon=X/postgres', 'authenticated=X/postgres', 'service_role=X/postgres']
CREATE OR REPLACE FUNCTION private.is_admin()
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select private.jwt_email() = 'kjbialek@gmail.com';
$function$;

-- private.is_trusted_writer()  secdef=False owner=postgres acl=['postgres=X/postgres']
CREATE OR REPLACE FUNCTION private.is_trusted_writer()
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select
    coalesce(auth.jwt() ->> 'role', '') = 'service_role'
    or (
      coalesce(auth.jwt() ->> 'role', '') = ''
      and session_user in ('postgres', 'supabase_admin')
    );
$function$;

-- private.jwt_email()  secdef=False owner=postgres acl=['postgres=X/postgres', 'anon=X/postgres', 'authenticated=X/postgres', 'service_role=X/postgres']
CREATE OR REPLACE FUNCTION private.jwt_email()
 RETURNS text
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select lower(coalesce(auth.jwt() ->> 'email', ''));
$function$;

-- private.picks_are_open(p_tournament_id uuid)  secdef=True owner=postgres acl=['postgres=X/postgres', 'authenticated=X/postgres']
CREATE OR REPLACE FUNCTION private.picks_are_open(p_tournament_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select exists (
    select 1
    from public.tournaments t
    where t.id = p_tournament_id
      and coalesce(t.picks_locked, false) = false
      and (t.pick_deadline is null or t.pick_deadline > now())
  );
$function$;

-- public.rls_auto_enable()  secdef=True owner=postgres acl=['=X/postgres', 'postgres=X/postgres', 'anon=X/postgres', 'authenticated=X/postgres', 'service_role=X/postgres']
CREATE OR REPLACE FUNCTION public.rls_auto_enable()
 RETURNS event_trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
DECLARE
  cmd record;
BEGIN
  FOR cmd IN
    SELECT *
    FROM pg_event_trigger_ddl_commands()
    WHERE command_tag IN ('CREATE TABLE', 'CREATE TABLE AS', 'SELECT INTO')
      AND object_type IN ('table','partitioned table')
  LOOP
     IF cmd.schema_name IS NOT NULL AND cmd.schema_name IN ('public') AND cmd.schema_name NOT IN ('pg_catalog','information_schema') AND cmd.schema_name NOT LIKE 'pg_toast%' AND cmd.schema_name NOT LIKE 'pg_temp%' THEN
      BEGIN
        EXECUTE format('alter table if exists %s enable row level security', cmd.object_identity);
        RAISE LOG 'rls_auto_enable: enabled RLS on %', cmd.object_identity;
      EXCEPTION
        WHEN OTHERS THEN
          RAISE LOG 'rls_auto_enable: failed to enable RLS on %', cmd.object_identity;
      END;
     ELSE
        RAISE LOG 'rls_auto_enable: skip % (either system schema or not in enforced list: %.)', cmd.object_identity, cmd.schema_name;
     END IF;
  END LOOP;
END;
$function$;

-- ===== VIEWS =====
create or replace view public.baggers_safe with (security_barrier=true, security_invoker=false) as
 SELECT id,
    name,
    username,
    avatar_url,
    pools,
    is_active,
    created_at,
        CASE
            WHEN private.can_see_pii(email) THEN email
            ELSE NULL::text
        END AS email,
        CASE
            WHEN private.can_see_pii(email) THEN dob
            ELSE NULL::date
        END AS dob,
        CASE
            WHEN private.can_see_pii(email) THEN ghin_number
            ELSE NULL::text
        END AS ghin_number,
        CASE
            WHEN private.can_see_pii(email) THEN driver
            ELSE NULL::text
        END AS driver,
        CASE
            WHEN private.can_see_pii(email) THEN fairway_wood
            ELSE NULL::text
        END AS fairway_wood,
        CASE
            WHEN private.can_see_pii(email) THEN irons
            ELSE NULL::text
        END AS irons,
        CASE
            WHEN private.can_see_pii(email) THEN putter
            ELSE NULL::text
        END AS putter,
        CASE
            WHEN private.can_see_pii(email) THEN golf_ball
            ELSE NULL::text
        END AS golf_ball,
        CASE
            WHEN private.can_see_pii(email) THEN shirt_brands
            ELSE NULL::text[]
        END AS shirt_brands,
        CASE
            WHEN private.can_see_pii(email) THEN pant_brands
            ELSE NULL::text[]
        END AS pant_brands,
        CASE
            WHEN private.can_see_pii(email) THEN shoe_brands
            ELSE NULL::text[]
        END AS shoe_brands,
        CASE
            WHEN private.can_see_pii(email) THEN weather_gear_brands
            ELSE NULL::text[]
        END AS weather_gear_brands,
        CASE
            WHEN private.can_see_pii(email) THEN custom_shirt
            ELSE NULL::text
        END AS custom_shirt,
        CASE
            WHEN private.can_see_pii(email) THEN custom_pant
            ELSE NULL::text
        END AS custom_pant,
        CASE
            WHEN private.can_see_pii(email) THEN custom_shoe
            ELSE NULL::text
        END AS custom_shoe,
        CASE
            WHEN private.can_see_pii(email) THEN custom_weather
            ELSE NULL::text
        END AS custom_weather
   FROM baggers b;

create or replace view public.contest_members_safe with (security_barrier=true, security_invoker=false) as
 SELECT id,
    name,
    username,
    avatar_url,
    bagger_id,
    pools,
    is_active,
    created_at,
        CASE
            WHEN private.can_see_pii(email) THEN email
            ELSE NULL::text
        END AS email,
        CASE
            WHEN private.can_see_pii(email) THEN dob
            ELSE NULL::date
        END AS dob,
        CASE
            WHEN private.can_see_pii(email) THEN ghin_number
            ELSE NULL::text
        END AS ghin_number,
        CASE
            WHEN private.can_see_pii(email) THEN driver
            ELSE NULL::text
        END AS driver,
        CASE
            WHEN private.can_see_pii(email) THEN fairway_wood
            ELSE NULL::text
        END AS fairway_wood,
        CASE
            WHEN private.can_see_pii(email) THEN irons
            ELSE NULL::text
        END AS irons,
        CASE
            WHEN private.can_see_pii(email) THEN putter
            ELSE NULL::text
        END AS putter,
        CASE
            WHEN private.can_see_pii(email) THEN golf_ball
            ELSE NULL::text
        END AS golf_ball,
        CASE
            WHEN private.can_see_pii(email) THEN shirt_brands
            ELSE NULL::text[]
        END AS shirt_brands,
        CASE
            WHEN private.can_see_pii(email) THEN pant_brands
            ELSE NULL::text[]
        END AS pant_brands,
        CASE
            WHEN private.can_see_pii(email) THEN shoe_brands
            ELSE NULL::text[]
        END AS shoe_brands,
        CASE
            WHEN private.can_see_pii(email) THEN weather_gear_brands
            ELSE NULL::text[]
        END AS weather_gear_brands,
        CASE
            WHEN private.can_see_pii(email) THEN custom_shirt
            ELSE NULL::text
        END AS custom_shirt,
        CASE
            WHEN private.can_see_pii(email) THEN custom_pant
            ELSE NULL::text
        END AS custom_pant,
        CASE
            WHEN private.can_see_pii(email) THEN custom_shoe
            ELSE NULL::text
        END AS custom_shoe,
        CASE
            WHEN private.can_see_pii(email) THEN custom_weather
            ELSE NULL::text
        END AS custom_weather
   FROM contest_members c;

-- ===== TRIGGERS (public tables) =====
CREATE TRIGGER baggers_guard_write BEFORE INSERT OR UPDATE ON public.baggers FOR EACH ROW EXECUTE FUNCTION private.guard_baggers_write();
CREATE TRIGGER contest_members_guard_write BEFORE INSERT OR UPDATE ON public.contest_members FOR EACH ROW EXECUTE FUNCTION private.guard_contest_members_write();
CREATE TRIGGER contest_picks_audit_override AFTER INSERT OR DELETE OR UPDATE ON public.contest_picks FOR EACH ROW EXECUTE FUNCTION private.audit_pick_override();
CREATE TRIGGER contest_picks_guard_write BEFORE INSERT OR DELETE OR UPDATE ON public.contest_picks FOR EACH ROW EXECUTE FUNCTION private.guard_contest_picks_write();
CREATE TRIGGER picks_audit_override AFTER INSERT OR DELETE OR UPDATE ON public.picks FOR EACH ROW EXECUTE FUNCTION private.audit_pick_override();
CREATE TRIGGER picks_guard_write BEFORE INSERT OR UPDATE ON public.picks FOR EACH ROW EXECUTE FUNCTION private.guard_picks_write();
CREATE TRIGGER tournaments_guard_update BEFORE UPDATE ON public.tournaments FOR EACH ROW EXECUTE FUNCTION private.guard_tournaments_update();

-- ===== POLICIES =====
create policy "baggers_admin_all" on public.baggers as permissive for all to authenticated using (( SELECT private.is_admin() AS is_admin)) with check (( SELECT private.is_admin() AS is_admin));
create policy "baggers_select" on public.baggers as permissive for select to anon, authenticated using (true);
create policy "baggers_update_member" on public.baggers as permissive for update to authenticated using (true) with check (true);
create policy "contest_members_admin_all" on public.contest_members as permissive for all to authenticated using (( SELECT private.is_admin() AS is_admin)) with check (( SELECT private.is_admin() AS is_admin));
create policy "contest_members_select" on public.contest_members as permissive for select to anon, authenticated using (true);
create policy "contest_members_update_own" on public.contest_members as permissive for update to authenticated using ((id = ( SELECT private.contest_member_id_for_session() AS contest_member_id_for_session))) with check ((id = ( SELECT private.contest_member_id_for_session() AS contest_member_id_for_session)));
create policy "contest_picks_admin_all" on public.contest_picks as permissive for all to authenticated using (( SELECT private.is_admin() AS is_admin)) with check (( SELECT private.is_admin() AS is_admin));
create policy "contest_picks_delete_own" on public.contest_picks as permissive for delete to authenticated using (((member_id = ( SELECT private.contest_member_id_for_session() AS contest_member_id_for_session)) AND ( SELECT private.picks_are_open(contest_picks.tournament_id) AS picks_are_open)));
create policy "contest_picks_insert_own" on public.contest_picks as permissive for insert to authenticated with check (((member_id = ( SELECT private.contest_member_id_for_session() AS contest_member_id_for_session)) AND ( SELECT private.picks_are_open(contest_picks.tournament_id) AS picks_are_open)));
create policy "contest_picks_select" on public.contest_picks as permissive for select to anon, authenticated using (true);
create policy "contest_picks_update_own" on public.contest_picks as permissive for update to authenticated using (((member_id = ( SELECT private.contest_member_id_for_session() AS contest_member_id_for_session)) AND ( SELECT private.picks_are_open(contest_picks.tournament_id) AS picks_are_open))) with check (((member_id = ( SELECT private.contest_member_id_for_session() AS contest_member_id_for_session)) AND ( SELECT private.picks_are_open(contest_picks.tournament_id) AS picks_are_open)));
create policy "Public read contest_scores" on public.contest_scores as permissive for select to anon, authenticated using (true);
create policy "contest_scores_admin_write" on public.contest_scores as permissive for all to authenticated using (( SELECT private.is_admin() AS is_admin)) with check (( SELECT private.is_admin() AS is_admin));
create policy "Public read contest_tournaments" on public.contest_tournaments as permissive for select to anon, authenticated using (true);
create policy "auth read datagolf_raw" on public.datagolf_raw as permissive for select to authenticated using (true);
create policy "pick_audit_log_admin_select" on public.pick_audit_log as permissive for select to authenticated using (( SELECT private.is_admin() AS is_admin));
create policy "picks_admin_all" on public.picks as permissive for all to authenticated using (( SELECT private.is_admin() AS is_admin)) with check (( SELECT private.is_admin() AS is_admin));
create policy "picks_insert_own" on public.picks as permissive for insert to authenticated with check (((bagger_id = ( SELECT private.bagger_id_for_session() AS bagger_id_for_session)) AND ( SELECT private.picks_are_open(picks.tournament_id) AS picks_are_open) AND (COALESCE(earnings, (0)::numeric) = (0)::numeric) AND (finish_position IS NULL)));
create policy "picks_select" on public.picks as permissive for select to anon, authenticated using (true);
create policy "picks_update_own" on public.picks as permissive for update to authenticated using (((bagger_id = ( SELECT private.bagger_id_for_session() AS bagger_id_for_session)) AND ( SELECT private.picks_are_open(picks.tournament_id) AS picks_are_open))) with check (((bagger_id = ( SELECT private.bagger_id_for_session() AS bagger_id_for_session)) AND ( SELECT private.picks_are_open(picks.tournament_id) AS picks_are_open)));
create policy "authenticated users can delete posts" on public.posts as permissive for delete to authenticated using (true);
create policy "authenticated users can insert posts" on public.posts as permissive for insert to authenticated with check (true);
create policy "authenticated users can read posts" on public.posts as permissive for select to authenticated using (true);
create policy "authenticated users can update posts" on public.posts as permissive for update to authenticated using (true);
create policy "Members can update contest scoring method" on public.tournaments as permissive for update to authenticated using (true) with check (true);
create policy "authenticated users can read tournaments" on public.tournaments as permissive for select to authenticated using (true);
create policy "public read tournaments" on public.tournaments as permissive for select to anon using (true);
create policy "authenticated users can read field" on public.weekly_field as permissive for select to authenticated using (true);
create policy "public read weekly_field" on public.weekly_field as permissive for select to anon using (true);

-- ===== GRANTS (table-level) =====
grant DELETE, INSERT, UPDATE on public.baggers to authenticated;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.baggers to service_role;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.baggers_safe to anon;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.baggers_safe to authenticated;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.baggers_safe to service_role;
grant DELETE, INSERT, UPDATE on public.contest_members to authenticated;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.contest_members to service_role;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.contest_members_safe to anon;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.contest_members_safe to authenticated;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.contest_members_safe to service_role;
grant SELECT on public.contest_picks to anon;
grant DELETE, INSERT, SELECT, UPDATE on public.contest_picks to authenticated;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.contest_picks to service_role;
grant SELECT on public.contest_scores to anon;
grant DELETE, INSERT, SELECT, UPDATE on public.contest_scores to authenticated;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.contest_scores to service_role;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.contest_tournaments to anon;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.contest_tournaments to authenticated;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.contest_tournaments to service_role;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.datagolf_raw to authenticated;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.datagolf_raw to service_role;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.earnings_sync_log to authenticated;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.earnings_sync_log to service_role;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.field_refresh_log to authenticated;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.field_refresh_log to service_role;
grant SELECT on public.pick_audit_log to authenticated;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.pick_audit_log to service_role;
grant SELECT on public.picks to anon;
grant DELETE, INSERT, SELECT, UPDATE on public.picks to authenticated;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.picks to service_role;
grant SELECT on public.posts to anon;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.posts to authenticated;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.posts to service_role;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.tournament_results to authenticated;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.tournament_results to service_role;
grant SELECT on public.tournaments to anon;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE on public.tournaments to authenticated;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.tournaments to service_role;
grant SELECT on public.weekly_field to anon;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.weekly_field to authenticated;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on public.weekly_field to service_role;

-- ===== GRANTS (column-level, only where not covered by table-level) =====
grant SELECT (avatar_url, id, is_active, name, pools, username) on public.baggers to anon;
grant SELECT (avatar_url, created_at, custom_pant, custom_shirt, custom_shoe, custom_weather, driver, fairway_wood, golf_ball, id, irons, is_active, name, pant_brands, pools, putter, shirt_brands, shoe_brands, username, weather_gear_brands) on public.baggers to authenticated;
grant SELECT (avatar_url, bagger_id, id, is_active, name, pools, username) on public.contest_members to anon;
grant SELECT (avatar_url, bagger_id, created_at, custom_pant, custom_shirt, custom_shoe, custom_weather, driver, fairway_wood, golf_ball, id, irons, is_active, name, pant_brands, pools, putter, shirt_brands, shoe_brands, username, weather_gear_brands) on public.contest_members to authenticated;
grant UPDATE (contest_scoring_method) on public.tournaments to authenticated;

-- ===== SCHEMA ACLs =====
-- schema public: ['pg_database_owner=UC/pg_database_owner', '=U/pg_database_owner', 'postgres=U/pg_database_owner', 'anon=U/pg_database_owner', 'authenticated=U/pg_database_owner', 'service_role=U/pg_database_owner']
-- schema private: ['postgres=UC/postgres', 'anon=U/postgres', 'authenticated=U/postgres', 'service_role=U/postgres']

-- pg_cron jobs: see pg_cron_jobs_REDACTED.json (auth headers redacted)
```
