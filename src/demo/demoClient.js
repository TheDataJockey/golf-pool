// ============================================================
// demoClient.js
// ------------------------------------------------------------
// A small in-memory stand-in for the Supabase client. The demo
// build imports this instead of opening a real connection.
//
// Reads come from the JSON fixtures. Writes change only this
// in-memory copy, which is thrown away when the page reloads.
// Nothing in this file calls fetch, Supabase, Datagolf, or Resend.
// ============================================================

import tournamentRows from "./fixtures/tournaments.json";
import fieldRows from "./fixtures/field.json";
import profileRows from "./fixtures/profiles.json";
import poolRows from "./fixtures/pools.json";
import membershipRows from "./fixtures/pool_memberships.json";
import poolTournamentRows from "./fixtures/pool_tournaments.json";
import contestMemberRows from "./fixtures/contest_members.json";
import pickRows from "./fixtures/picks.json";
import contestPickRows from "./fixtures/contest_picks.json";
import postRows from "./fixtures/posts.json";
import golfEventRows from "./fixtures/golf_events.json";
import golfResultRows from "./fixtures/golf_event_results.json";
import golfRoundRows from "./fixtures/golf_round_scores.json";
import golfPredictionRows from "./fixtures/golf_predictions.json";
import golfWeatherRows from "./fixtures/golf_round_weather.json";
import skillRows from "./fixtures/player_skill_ratings.json";
import poolSeasonRows from "./fixtures/pool_seasons.json";
import poolStandingRows from "./fixtures/pool_season_standings.json";
import poolSeasonPickRows from "./fixtures/pool_season_picks.json";
import { DEMO_ADMIN_EMAIL, DEMO_COMMISSIONER_EMAIL, DEMO_MEMBER_EMAIL, DEMO_NEW_EMAIL, DEMO_NEW_NAME } from "./identity.js";
import { tierDemoData } from "./tierFixture.js";
import { copyCatalogEvents, demoAddTierEvent, demoBuildTierField, demoRebuildTierField, demoTierStandings, demoUpdateTierRules } from "./tierRpc.js";
import { tierEventOpen, tierEventStarted } from "../lib/tierPool.js";

// Same columns the database views blank out for everyone except the
// signed-in person and the admin.
const PRIVATE_COLUMNS = [
  "email", "dob", "ghin_number",
  "driver", "fairway_wood", "irons", "putter", "golf_ball",
  "shirt_brands", "pant_brands", "shoe_brands", "weather_gear_brands",
  "custom_shirt", "custom_pant", "custom_shoe", "custom_weather",
];

const SAFE_SOURCE = {
  profiles_safe: "profiles",
  baggers_safe: "profiles",
  contest_members_safe: "contest_members",
};

const VIRTUAL = new Set(["v_my_pools", "my_profile", "v_pool_events"]);

const RELATIONS = {
  picks: {
    profiles: { fk: "bagger_id", table: "profiles" },
    baggers: { fk: "bagger_id", table: "profiles" },
    tournaments: { fk: "tournament_id", table: "tournaments" },
  },
  pool_memberships: {
    profiles: { fk: "profile_id", table: "profiles" },
  },
  contest_picks: {
    contest_members: { fk: "member_id", table: "contest_members" },
    tournaments: { fk: "tournament_id", table: "tournaments" },
  },
};

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function same(a, b) {
  if (Object.is(a, b)) return true;
  if (a == null || b == null) return false;
  return String(a) === String(b);
}

function parseSelect(spec) {
  if (!spec || spec.trim() === "*") return { all: true, columns: [], embeds: [] };
  const parts = [];
  let depth = 0;
  let cur = "";
  for (const ch of spec) {
    if (ch === "(") depth += 1;
    else if (ch === ")") depth -= 1;
    if (ch === "," && depth === 0) {
      parts.push(cur.trim());
      cur = "";
    } else {
      cur += ch;
    }
  }
  if (cur.trim()) parts.push(cur.trim());

  const parsed = { all: false, columns: [], embeds: [] };
  for (const part of parts) {
    const match = part.match(/^([A-Za-z0-9_]+)\((.+)\)$/);
    if (match) {
      parsed.embeds.push({
        relation: match[1],
        columns: match[2].split(",").map(column => column.trim()).filter(Boolean),
      });
    } else if (part === "*") {
      parsed.all = true;
    } else if (part) {
      parsed.columns.push(part);
    }
  }
  return parsed;
}

function initialStore() {
  const tier = tierDemoData();
  // Drop remote logo URLs so the demo never requests them.
  const tournaments = clone(tournamentRows).map(row => ({
    ...row,
    logo_url: typeof row.logo_url === "string" && /^https?:/i.test(row.logo_url) ? null : row.logo_url,
  }));
  return {
    tournaments,
    weekly_field: clone(fieldRows),
    profiles: clone(profileRows).concat([{
      id: "a11ce000-0000-4000-8000-000000000001",
      name: DEMO_NEW_NAME,
      email: DEMO_NEW_EMAIL,
      username: "alexr",
      avatar_url: "⛳",
      is_active: true,
      is_platform_admin: false,
      can_create_pools: false,
      pools: [],
      created_at: "2026-05-19T15:00:00.000Z",
    }]).map(row => ({
      ...row,
      pick_reminders: row.pick_reminders !== false,
      pick_reminder_token: row.pick_reminder_token || row.id,
    })),
    pools: clone(poolRows).concat(tier.pools),
    pool_memberships: clone(membershipRows).concat(tier.pool_memberships),
    pool_tournaments: clone(poolTournamentRows),
    pool_invites: [],
    pool_invite_sends: [],
    contest_members: clone(contestMemberRows),
    picks: clone(pickRows),
    contest_picks: clone(contestPickRows),
    posts: clone(postRows),
    golf_events: clone(golfEventRows).concat(tier.golf_events),
    golf_event_results: clone(golfResultRows).concat(tier.golf_event_results),
    golf_round_scores: clone(golfRoundRows),
    golf_predictions: clone(golfPredictionRows).concat(tier.golf_predictions),
    season_event_sets: tier.season_event_sets,
    tier_pool_events: tier.tier_pool_events,
    tier_field_tiers: tier.tier_field_tiers,
    tier_picks: tier.tier_picks,
    golf_round_weather: clone(golfWeatherRows),
    player_skill_ratings: clone(skillRows),
    pool_seasons: clone(poolSeasonRows),
    pool_season_standings: clone(poolStandingRows),
    pool_season_picks: clone(poolSeasonPickRows),
  };
}

class Query {
  constructor(store, table, authState) {
    this.store = store;
    this.authState = authState;
    this.safe = Object.prototype.hasOwnProperty.call(SAFE_SOURCE, table);
    this.virtual = VIRTUAL.has(table);
    this.table = this.safe ? SAFE_SOURCE[table] : table;
    this.op = "select";
    this.selectSpec = "*";
    this.filters = [];
    this.orders = [];
    this.wantSingle = false;
    this.payload = null;
    this.onConflict = null;
    this.returning = false;
  }

  select(spec = "*") {
    this.selectSpec = spec;
    this.returning = true;
    return this;
  }

  eq(column, value) {
    this.filters.push({ column, value });
    return this;
  }

  in(column, values) {
    this.filters.push({ column, values: values || [], op: "in" });
    return this;
  }

  order(column, options = {}) {
    const ascending = options.ascending !== false;
    this.orders.push({
      column,
      ascending,
      nullsFirst: options.nullsFirst ?? !ascending,
    });
    return this;
  }

  insert(payload) {
    this.op = "insert";
    this.payload = payload;
    return this;
  }

  update(payload) {
    this.op = "update";
    this.payload = payload;
    return this;
  }

  upsert(payload, options = {}) {
    this.op = "upsert";
    this.payload = payload;
    this.onConflict = options.onConflict || "";
    return this;
  }

  delete() {
    this.op = "delete";
    return this;
  }

  single() {
    this.wantSingle = true;
    return this;
  }

  then(resolve, reject) {
    if (!this.cached) this.cached = Promise.resolve().then(() => this.execute());
    return this.cached.then(resolve, reject);
  }

  viewerEmail() {
    return this.authState.session?.user?.email?.toLowerCase() || "";
  }

  isPlatformAdmin() {
    const email = this.viewerEmail();
    const person = (this.store.profiles || []).find(row => (row.email || "").toLowerCase() === email);
    return !!person?.is_platform_admin;
  }

  ownProfileId() {
    const email = this.viewerEmail();
    return (this.store.profiles || []).find(row => (row.email || "").toLowerCase() === email)?.id || null;
  }

  isCommissionerOf(poolId) {
    const me = this.ownProfileId();
    return (this.store.pool_memberships || []).some(row =>
      same(row.pool_id, poolId) && same(row.profile_id, me) && row.role === "commissioner" && row.status === "active"
    );
  }

  isActiveMember(poolId) {
    const me = this.ownProfileId();
    return (this.store.pool_memberships || []).some(row =>
      same(row.pool_id, poolId) && same(row.profile_id, me) && row.status === "active"
    );
  }

  canSeePool(poolId) {
    if (!this.viewerEmail() || this.isPlatformAdmin()) return true;
    const me = this.ownProfileId();
    return (this.store.pool_memberships || []).some(row =>
      same(row.pool_id, poolId) && same(row.profile_id, me) && ["invited", "active", "inactive"].includes(row.status)
    );
  }

  sharesPool(profileId) {
    if (!this.viewerEmail() || this.isPlatformAdmin()) return true;
    const me = this.ownProfileId();
    if (!me || same(me, profileId)) return true;
    const mine = new Set(
      (this.store.pool_memberships || [])
        .filter(row => same(row.profile_id, me) && ["active", "inactive"].includes(row.status))
        .map(row => row.pool_id)
    );
    return (this.store.pool_memberships || []).some(row => mine.has(row.pool_id) && same(row.profile_id, profileId));
  }

  commissionerSeesEmail(profileId) {
    const me = this.ownProfileId();
    const pools = (this.store.pool_memberships || [])
      .filter(row => same(row.profile_id, me) && row.role === "commissioner" && row.status === "active")
      .map(row => row.pool_id);
    return (this.store.pool_memberships || []).some(row => pools.includes(row.pool_id) && same(row.profile_id, profileId));
  }

  // Mirrors profiles_safe / contest_members_safe. Email is also visible
  // to a commissioner of a shared pool. Birthday, GHIN, and gear stay
  // with the person and the platform admin.
  redact(row) {
    if (!this.safe) return row;
    const email = (row.email || "").toLowerCase();
    const viewer = this.viewerEmail();
    if (this.isPlatformAdmin() || (email && viewer && email === viewer)) return { ...row };
    const copy = { ...row };
    const keepEmail = this.table === "profiles" && this.commissionerSeesEmail(row.id);
    for (const column of PRIVATE_COLUMNS) {
      if (column === "email" && keepEmail) continue;
      copy[column] = null;
    }
    return copy;
  }

  virtualRows() {
    if (this.table === "my_profile") {
      const person = (this.store.profiles || []).find(row => (row.email || "").toLowerCase() === this.viewerEmail());
      if (!person) return [];
      return [{
        id: person.id,
        name: person.name,
        username: person.username,
        avatar_url: person.avatar_url,
        email: person.email,
        is_platform_admin: !!person.is_platform_admin,
        can_create_pools: !!person.can_create_pools,
        created_at: person.created_at,
        pick_reminders: person.pick_reminders !== false,
      }];
    }
    if (this.table === "v_my_pools") {
      const me = this.ownProfileId();
      if (!me) return [];
      return (this.store.pool_memberships || [])
        .filter(row => same(row.profile_id, me) && ["invited", "active", "inactive"].includes(row.status))
        .map(row => {
          const pool = (this.store.pools || []).find(item => same(item.id, row.pool_id));
          if (!pool) return null;
          return {
            pool_id: pool.id,
            name: pool.name,
            slug: pool.slug,
            season: pool.season,
            pool_type: pool.pool_type,
            pool_status: pool.status,
            role: row.role,
            membership_status: row.status,
            invite_code: row.role === "commissioner" && row.status === "active" ? pool.invite_code : null,
            invite_enabled: pool.invite_enabled,
            pick_reminders_enabled: pool.pick_reminders_enabled === true,
            settings: pool.settings || {},
          };
        })
        .filter(Boolean);
    }
    if (this.table === "v_pool_events") {
      return (this.store.pool_tournaments || []).map(link => {
        const tournament = (this.store.tournaments || []).find(row => same(row.id, link.tournament_id));
        if (!tournament) return null;
        const deadline = link.pick_deadline || tournament.pick_deadline || null;
        const locked = !!(tournament.picks_locked || link.picks_locked);
        return {
          pool_id: link.pool_id,
          tournament_id: tournament.id,
          week_number: tournament.week_number,
          name: tournament.name,
          course: tournament.course,
          purse: tournament.purse,
          start_date: tournament.start_date,
          end_date: tournament.end_date,
          counts: link.counts !== false,
          pick_deadline: deadline,
          locked,
          is_open: !locked && (!deadline || new Date(deadline).getTime() > Date.now()),
        };
      }).filter(Boolean);
    }
    return [];
  }

  readRows() {
    if (this.virtual) return this.virtualRows();
    let rows = this.store[this.table] || [];
    if (this.safe && this.table === "profiles") {
      rows = rows.filter(row => this.sharesPool(row.id));
    }
    if (this.safe) rows = rows.map(row => this.redact(row));
    if (this.viewerEmail() && (this.table === "picks" || this.table === "posts" || this.table === "pool_seasons")) {
      rows = rows.filter(row => this.canSeePool(row.pool_id));
    }
    if (this.viewerEmail() && (this.table === "pool_season_standings" || this.table === "pool_season_picks")) {
      const visible = new Set(
        (this.store.pool_seasons || []).filter(season => this.canSeePool(season.pool_id)).map(season => season.id),
      );
      rows = rows.filter(row => visible.has(row.pool_season_id));
    }
    if (this.viewerEmail() && (this.table === "pools" || this.table === "tier_pool_events" || this.table === "tier_field_tiers")) {
      rows = rows.filter(row => this.canSeePool(row.pool_id || row.id));
    }
    if (this.table === "tier_picks") {
      if (!this.viewerEmail()) rows = [];
      else if (!this.isPlatformAdmin()) {
        const me = this.ownProfileId();
        rows = rows.filter(row => {
          if (same(row.profile_id, me) || this.isCommissionerOf(row.pool_id)) return true;
          const event = (this.store.tier_pool_events || []).find(item => same(item.id, row.pool_event_id));
          return this.canSeePool(row.pool_id) && tierEventStarted(event);
        });
      }
    }
    if (this.table === "season_event_sets" && !this.viewerEmail()) rows = [];
    if (this.table === "pool_invites" && this.viewerEmail() && !this.isPlatformAdmin()) {
      const email = this.viewerEmail();
      rows = rows.filter(row => this.isCommissionerOf(row.pool_id) || (row.email || "").toLowerCase() === email);
    }
    return rows;
  }

  matching() {
    const rows = this.op === "select" ? this.readRows() : (this.store[this.table] || []);
    return rows.filter(row => this.filters.every(filter => {
      if (filter.op === "in") return (filter.values || []).some(value => same(row[filter.column], value));
      return same(row[filter.column], filter.value);
    }));
  }

  picksAreOpen(tournamentId) {
    const tournament = (this.store.tournaments || []).find(row => same(row.id, tournamentId));
    if (!tournament || tournament.picks_locked) return false;
    if (!tournament.pick_deadline) return true;
    return new Date(tournament.pick_deadline).getTime() > Date.now();
  }

  poolPicksAreOpen(poolId, tournamentId) {
    const link = (this.store.pool_tournaments || []).find(row => same(row.pool_id, poolId) && same(row.tournament_id, tournamentId));
    const tournament = (this.store.tournaments || []).find(row => same(row.id, tournamentId));
    if (!tournament) return false;
    if (tournament.picks_locked || link?.picks_locked) return false;
    const deadline = link?.pick_deadline || tournament.pick_deadline;
    if (!deadline) return true;
    return new Date(deadline).getTime() > Date.now();
  }

  ownBaggerId() {
    return this.ownProfileId();
  }

  ownContestId() {
    const email = this.viewerEmail();
    return (this.store.contest_members || []).find(row => (row.email || "").toLowerCase() === email)?.id || null;
  }

  // Member pick writes follow the database rules: your own row, and only
  // while the deadline is still open. The sample admin can write any row.
  guardPickWrite(row, existing) {
    const poolId = row.pool_id ?? existing?.pool_id;
    if (!poolId) return "pool_id is required";
    if (this.isPlatformAdmin() || this.isCommissionerOf(poolId)) return null;
    if (!this.viewerEmail()) return "Sign in to save a pick.";
    const baggerId = row.bagger_id ?? existing?.bagger_id;
    if (!same(baggerId, this.ownBaggerId())) return "You can only change your own pick.";
    if (!this.isActiveMember(poolId)) return "You are not an active member of this pool.";
    const tournamentId = row.tournament_id ?? existing?.tournament_id;
    if (!this.poolPicksAreOpen(poolId, tournamentId)) return "Picks are closed for this tournament.";
    const name = (row.golfer_name || "").toLowerCase();
    const clash = (this.store.picks || []).some(pick =>
      pick !== existing
      && same(pick.pool_id, poolId)
      && same(pick.bagger_id, baggerId)
      && (pick.golfer_name || "").toLowerCase() === name
      && !same(pick.tournament_id, tournamentId)
    );
    if (name && clash) return "Golfer already used this season";
    return null;
  }

  guardContestWrite(row, existing) {
    if (this.isPlatformAdmin()) return null;
    if (!this.viewerEmail()) return "Sign in to save a pick.";
    const memberId = row?.member_id ?? existing?.member_id;
    if (!same(memberId, this.ownContestId())) return "You can only change your own contest picks.";
    const tournamentId = row?.tournament_id ?? existing?.tournament_id;
    if (!this.picksAreOpen(tournamentId)) return "Picks are closed for this tournament.";
    return null;
  }

  denyWrite(row, existing) {
    if (this.table === "tier_picks") return this.guardTierPick(row, existing);
    if (this.table === "tier_field_tiers") return "tiers are built from DataGolf odds";
    if (this.table === "tier_pool_events") {
      const poolId = row?.pool_id || existing?.pool_id;
      if (this.isPlatformAdmin() || this.isCommissionerOf(poolId)) return null;
      return "commissioners only";
    }
    if (this.table === "season_event_sets") {
      if (this.isPlatformAdmin()) return null;
      return "platform admin only";
    }
    if (this.table === "picks") return this.guardPickWrite(row, existing);
    if (this.table === "contest_picks") return this.guardContestWrite(row, existing);
    if (this.table === "pool_tournaments") {
      const poolId = this.filters.find(filter => filter.column === "pool_id")?.value || row?.pool_id || existing?.pool_id;
      if (this.isPlatformAdmin() || this.isCommissionerOf(poolId)) return null;
      return "commissioners only";
    }
    if (this.table === "profiles" || this.table === "contest_members") {
      if (this.isPlatformAdmin()) return null;
      if (!existing) return "Only an admin can add members.";
      const ownId = this.table === "profiles" ? this.ownBaggerId() : this.ownContestId();
      if (same(existing.id, ownId)) {
        if ("is_active" in row || "pools" in row || "created_at" in row) {
          return "Only an admin can change membership.";
        }
        return null;
      }
      const extra = Object.keys(row).filter(key => key !== "avatar_url");
      if (extra.length > 0) return "You can only edit your own profile.";
      return null;
    }
    return null;
  }

  denyDelete(row) {
    if (this.table === "contest_picks") return this.guardContestWrite(null, row);
    if (this.table === "tier_picks") return this.guardTierPick(null, row);
    if (this.table === "season_event_sets" && !this.isPlatformAdmin()) return "platform admin only";
    return null;
  }

  guardTierPick(row, existing) {
    const poolId = row?.pool_id ?? existing?.pool_id;
    const eventId = row?.pool_event_id ?? existing?.pool_event_id;
    const profileId = row?.profile_id ?? existing?.profile_id;
    const event = (this.store.tier_pool_events || []).find(item => same(item.id, eventId));
    const manages = this.isPlatformAdmin() || this.isCommissionerOf(poolId);
    if (!manages) {
      if (!this.viewerEmail()) return "Sign in to save a pick.";
      if (!same(profileId, this.ownProfileId())) return "you can only change your own picks";
      if (!this.isActiveMember(poolId)) return "you are not an active member of this pool";
      if (!tierEventOpen(event)) return "picks are closed for this event";
    }
    if (!row?.player_name) return null;
    const tier = row.tier ?? existing?.tier;
    const tierRow = (this.store.tier_field_tiers || []).find(item =>
      same(item.pool_event_id, eventId) && Number(item.tier) === Number(tier) && item.player_name === row.player_name
    );
    if (!tierRow) return "that golfer is not in this tier";
    return null;
  }

  // Members may change the scoring method. Every other tournament
  // column stays as stored unless the sample admin is signed in.
  denyUpdate(payload) {
    if (this.table !== "tournaments" || this.isPlatformAdmin()) return null;
    if (!this.viewerEmail()) return "Sign in to change the scoring method.";
    const keys = Object.keys(payload || {});
    if (keys.some(key => key !== "contest_scoring_method")) {
      return "Only an admin can change tournament details.";
    }
    const method = payload.contest_scoring_method;
    if (method != null && method !== "original" && method !== "standard_bet") {
      return "Unknown contest scoring method.";
    }
    return null;
  }

  // A member's new pick does not get to invent earnings or a finish.
  // Changing an existing pick keeps the result columns already stored.
  prepareWrite(row, existing) {
    if (this.table !== "picks" || this.isPlatformAdmin()) return row;
    if (!existing) {
      row.earnings = 0;
      row.finish_position = null;
      return row;
    }
    row.earnings = existing.earnings;
    row.finish_position = existing.finish_position;
    row.submitted_at = existing.submitted_at;
    return row;
  }

  project(row) {
    const parsed = parseSelect(this.selectSpec);
    const out = parsed.all ? { ...row } : {};
    if (!parsed.all) {
      for (const column of parsed.columns) out[column] = row[column];
    }
    for (const embed of parsed.embeds) {
      const relation = RELATIONS[this.table]?.[embed.relation];
      const parent = relation
        ? (this.store[relation.table] || []).find(item => same(item.id, row[relation.fk]))
        : null;
      if (!parent) {
        out[embed.relation] = null;
        continue;
      }
      const nested = {};
      for (const column of embed.columns) nested[column] = parent[column];
      out[embed.relation] = nested;
    }
    return out;
  }

  sort(rows) {
    if (!this.orders.length) return rows.slice();
    return rows.slice().sort((a, b) => {
      for (const order of this.orders) {
        const av = a[order.column];
        const bv = b[order.column];
        const aNull = av === null || av === undefined;
        const bNull = bv === null || bv === undefined;
        if (aNull || bNull) {
          if (aNull && bNull) continue;
          if (order.nullsFirst) return aNull ? -1 : 1;
          return aNull ? 1 : -1;
        }
        if (av < bv) return order.ascending ? -1 : 1;
        if (av > bv) return order.ascending ? 1 : -1;
      }
      const an = a.player_name || a.name || "";
      const bn = b.player_name || b.name || "";
      if (an < bn) return -1;
      if (an > bn) return 1;
      return 0;
    });
  }

  execute() {
    if (!this.virtual && !this.store[this.table]) {
      return { data: null, error: { message: `Unknown table ${this.table}` } };
    }

    if (this.op === "select") {
      const rows = this.sort(this.matching()).map(row => this.project(row));
      if (this.wantSingle) {
        if (rows.length !== 1) {
          return {
            data: null,
            error: { message: "JSON object requested, multiple (or no) rows returned", code: "PGRST116" },
          };
        }
        return { data: rows[0], error: null };
      }
      return { data: rows, error: null };
    }

    if (this.op === "insert") {
      const incoming = Array.isArray(this.payload) ? this.payload : [this.payload];
      const inserted = [];
      for (const row of incoming) {
        const denied = this.denyWrite(row, null);
        if (denied) return { data: null, error: { message: denied } };
        const copy = this.prepareWrite({ ...row }, null);
        if (!copy.id) copy.id = globalThis.crypto.randomUUID();
        if (!copy.created_at) copy.created_at = new Date().toISOString();
        inserted.push(copy);
      }
      this.store[this.table].push(...inserted);
      return { data: this.returning ? inserted.map(row => this.project(row)) : null, error: null };
    }

    if (this.op === "update") {
      const denied = this.denyUpdate(this.payload);
      if (denied) return { data: null, error: { message: denied } };
      const matches = this.matching();
      for (const row of matches) {
        const rowDenied = this.denyWrite(this.payload, row);
        if (rowDenied) return { data: null, error: { message: rowDenied } };
        Object.assign(row, this.prepareWrite({ ...this.payload }, row));
      }
      return { data: this.returning ? matches.map(row => this.project(row)) : null, error: null };
    }

    if (this.op === "upsert") {
      const keys = this.onConflict.split(",").map(key => key.trim()).filter(Boolean);
      const incoming = Array.isArray(this.payload) ? this.payload : [this.payload];
      const written = [];
      for (const row of incoming) {
        const index = keys.length
          ? this.store[this.table].findIndex(existing => keys.every(key => same(existing[key], row[key])))
          : -1;
        const existing = index >= 0 ? this.store[this.table][index] : null;
        const denied = this.denyWrite(row, existing);
        if (denied) return { data: null, error: { message: denied } };
        if (existing) {
          const keptId = existing.id;
          const next = { ...existing, ...this.prepareWrite({ ...row }, existing), id: keptId };
          this.store[this.table][index] = next;
          written.push(next);
        } else {
          const copy = this.prepareWrite({ ...row }, null);
          if (!copy.id) copy.id = globalThis.crypto.randomUUID();
          if (!copy.created_at) copy.created_at = new Date().toISOString();
          this.store[this.table].push(copy);
          written.push(copy);
        }
      }
      return { data: this.returning ? written.map(row => this.project(row)) : null, error: null };
    }

    if (this.op === "delete") {
      const matches = this.matching();
      for (const row of matches) {
        const denied = this.denyDelete(row);
        if (denied) return { data: null, error: { message: denied } };
      }
      const doomed = new Set(matches);
      this.store[this.table] = this.store[this.table].filter(row => !doomed.has(row));
      return { data: null, error: null };
    }

    return { data: null, error: { message: `Unsupported demo operation ${this.op}` } };
  }
}

function createAuth(store, authState) {
  const listeners = new Set();

  function emit(event, next) {
    for (const listener of listeners) listener(event, next);
  }

  return {
    async getSession() {
      return { data: { session: authState.session }, error: null };
    },
    onAuthStateChange(callback) {
      listeners.add(callback);
      return { data: { subscription: { unsubscribe() { listeners.delete(callback); } } } };
    },
    async signInWithPassword({ email }) {
      const normalized = (email || "").toLowerCase();
      const allowed = normalized === DEMO_MEMBER_EMAIL || normalized === DEMO_ADMIN_EMAIL || normalized === DEMO_COMMISSIONER_EMAIL || normalized === DEMO_NEW_EMAIL;
      const person = store.profiles.find(row => row.email.toLowerCase() === normalized);
      if (!allowed || !person) {
        return {
          data: { user: null, session: null },
          error: { message: "Demo mode only signs in as the sample member or the sample admin." },
        };
      }
      authState.session = { user: { id: person.id, email: person.email } };
      emit("SIGNED_IN", authState.session);
      return { data: { user: authState.session.user, session: authState.session }, error: null };
    },
    // Demo accounts are fixed. Nothing is stored and nothing leaves the page.
    async signUp() {
      return {
        data: { user: null, session: null },
        error: { code: "demo_unavailable", message: "Creating an account isn't available in the demo. Pick a sample person on the sign-in screen." },
      };
    },
    async signOut() {
      authState.session = null;
      emit("SIGNED_OUT", null);
      return { error: null };
    },
    async setSession() {
      return { data: { session: null }, error: { message: "Password reset isn't available in the demo." } };
    },
    async updateUser() {
      return { data: { user: authState.session?.user || null }, error: null };
    },
    async resetPasswordForEmail() {
      return { data: {}, error: { message: "Demo mode does not send email." } };
    },
  };
}

function createStorage() {
  const files = new Map();
  return {
    from(bucket) {
      return {
        async upload(path, file) {
          let publicUrl = "";
          if (file && typeof FileReader !== "undefined") {
            publicUrl = await new Promise((resolve, reject) => {
              const reader = new FileReader();
              reader.onload = () => resolve(String(reader.result));
              reader.onerror = () => reject(reader.error);
              reader.readAsDataURL(file);
            });
          }
          files.set(`${bucket}/${path}`, publicUrl);
          return { data: { path }, error: null };
        },
        getPublicUrl(path) {
          return { data: { publicUrl: files.get(`${bucket}/${path}`) || "" } };
        },
      };
    },
  };
}

export function createDemoClient() {
  const store = initialStore();
  const authState = { session: null };
  return {
    from(table) {
      return new Query(store, table, authState);
    },
    auth: createAuth(store, authState),
    storage: createStorage(),
    async rpc(fn, args = {}) {
      const email = authState.session?.user?.email?.toLowerCase() || "";
      const me = store.profiles.find(row => row.email.toLowerCase() === email) || null;
      if (fn === "unsubscribe_pick_reminders") {
        const person = store.profiles.find(row => row.pick_reminder_token === args.p_token || row.id === args.p_token);
        if (!person) return { data: "unknown", error: null };
        if (person.pick_reminders === false) return { data: "already", error: null };
        person.pick_reminders = false;
        return { data: "unsubscribed", error: null };
      }
      if (fn === "set_pick_reminders") {
        if (!me) return { data: null, error: { message: "sign in first" } };
        if (typeof args.p_enabled !== "boolean") return { data: null, error: { message: "choose on or off" } };
        me.pick_reminders = args.p_enabled;
        return { data: null, error: null };
      }
      if (fn === "claim_profile") {
        if (!me) return { data: null, error: { message: "sign in first" } };
        return { data: me.id, error: null };
      }
      if (fn === "create_pool") {
        if (!me) return { data: null, error: { message: "sign in first" } };
        const owned = store.pools.filter(pool => pool.owner_id === me.id && pool.status !== "archived").length;
        if (!me.is_platform_admin && owned >= 20) {
          return { data: null, error: { message: "You can run up to 20 pools." } };
        }
        const id = globalThis.crypto.randomUUID();
        const slugBase = String(args.p_name || "pool").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 24) || "pool";
        const requested = args.p_pool_type || "season";
        if (!["season", "majors", "signature"].includes(requested)) {
          return { data: null, error: { message: "choose a season pool or a tier pool" } };
        }
        const tier = requested !== "season";
        store.pools.push({
          id,
          name: String(args.p_name || "").trim(),
          slug: `${slugBase}-${args.p_season || 2026}`,
          season: Number(args.p_season) || 2026,
          pool_type: tier ? "tier" : "season",
          status: "active",
          owner_id: me.id,
          invite_code: id.replace(/-/g, "").slice(0, 16),
          invite_enabled: true,
          pick_reminders_enabled: false,
          settings: tier ? { event_set: requested, tier_count: 6, picks_per_tier: 1, scores_that_count: 4, tiebreaker: "next_best", score_mode: "finish" } : {},
        });
        store.pool_memberships.push({
          pool_id: id,
          profile_id: me.id,
          role: "commissioner",
          status: "active",
          joined_at: new Date().toISOString(),
        });
        if (tier) copyCatalogEvents(store, id, Number(args.p_season) || 2026, requested);
        return { data: id, error: null };
      }
      const managesPool = (poolId) => !!me?.is_platform_admin || store.pool_memberships.some(row =>
        row.pool_id === poolId && row.profile_id === me?.id && row.role === "commissioner" && row.status === "active"
      );
      const inPool = (poolId) => !!me?.is_platform_admin || store.pool_memberships.some(row =>
        row.pool_id === poolId && row.profile_id === me?.id && ["active", "inactive"].includes(row.status)
      );
      if (fn === "rebuild_tier_field") {
        if (!managesPool(args.p_pool)) return { data: null, error: { message: "commissioners only" } };
        return demoRebuildTierField(store, args.p_pool, args.p_event, args.p_confirm, me.id);
      }
      if (fn === "build_tier_field") {
        if (!me) return { data: null, error: { message: "sign in first" } };
        if (!inPool(args.p_pool)) return { data: null, error: { message: "not in this pool" } };
        return demoBuildTierField(store, args.p_pool, args.p_event);
      }
      if (fn === "tier_standings") {
        if (!me) return { data: null, error: { message: "sign in first" } };
        if (!inPool(args.p_pool)) return { data: null, error: { message: "not in this pool" } };
        return demoTierStandings(store, args.p_pool);
      }
      if (fn === "update_tier_rules") {
        if (!managesPool(args.p_pool)) return { data: null, error: { message: "commissioners only" } };
        return demoUpdateTierRules(store, args.p_pool, args.p_rules);
      }
      if (fn === "add_tier_pool_event") {
        if (!managesPool(args.p_pool)) return { data: null, error: { message: "commissioners only" } };
        return demoAddTierEvent(store, args.p_pool, args.p_catalog);
      }
      if (fn === "prepare_pool_invites") {
        if (!me) return { data: null, error: { message: "sign in first" } };
        const allowed = !!me.is_platform_admin || store.pool_memberships.some(row =>
          row.pool_id === args.p_pool && row.profile_id === me.id && row.role === "commissioner" && row.status === "active"
        );
        if (!allowed) return { data: null, error: { message: "commissioners only" } };
        const results = [];
        const seen = new Set();
        for (const raw of args.p_emails || []) {
          const email = String(raw || "").trim().toLowerCase();
          if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
            results.push({ email, outcome: "invalid" });
            continue;
          }
          if (seen.has(email)) {
            results.push({ email, outcome: "duplicate" });
            continue;
          }
          seen.add(email);
          const person = store.profiles.find(row => (row.email || "").toLowerCase() === email);
          const already = person && store.pool_memberships.some(row =>
            row.pool_id === args.p_pool && row.profile_id === person.id && row.status !== "removed"
          );
          if (already) {
            results.push({ email, outcome: "already_member" });
            continue;
          }
          const existing = store.pool_invites.find(row => row.pool_id === args.p_pool && row.email === email);
          if (existing) existing.status = "pending";
          else store.pool_invites.push({ pool_id: args.p_pool, email, invited_by: me.id, status: "pending" });
          results.push({ email, outcome: "send" });
        }
        return { data: results, error: null };
      }
      if (fn === "join_pool" || fn === "pool_preview") {
        return { data: null, error: { message: "not available in the demo" } };
      }
      const manages = (poolId) => !!me?.is_platform_admin || store.pool_memberships.some(row =>
        row.pool_id === poolId && row.profile_id === me?.id && row.role === "commissioner" && row.status === "active"
      );
      if (fn === "pool_set_member") {
        if (!manages(args.p_pool)) return { data: null, error: { message: "commissioners only" } };
        const row = store.pool_memberships.find(item => item.pool_id === args.p_pool && item.profile_id === args.p_profile);
        if (!row) return { data: null, error: { message: "not a member of this pool" } };
        if (args.p_role) row.role = args.p_role;
        if (args.p_status) row.status = args.p_status;
        return { data: null, error: null };
      }
      if (fn === "update_pool") {
        if (!manages(args.p_pool)) return { data: null, error: { message: "commissioners only" } };
        const pool = store.pools.find(item => item.id === args.p_pool);
        if (!pool) return { data: null, error: { message: "pool not found" } };
        if (args.p_invite_enabled != null) pool.invite_enabled = args.p_invite_enabled;
        if (args.p_pick_reminders != null) pool.pick_reminders_enabled = args.p_pick_reminders;
        if (args.p_rotate_code) pool.invite_code = `demo${Date.now().toString(16)}`;
        if (args.p_name) pool.name = args.p_name;
        return { data: null, error: null };
      }
      if (fn === "pool_add_member") {
        if (!manages(args.p_pool)) return { data: null, error: { message: "commissioners only" } };
        return { data: "demo-profile", error: null };
      }
      return { data: null, error: { message: `Unknown demo rpc ${fn}` } };
    },
  };
}
