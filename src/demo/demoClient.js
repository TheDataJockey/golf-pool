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
import baggerRows from "./fixtures/baggers.json";
import contestMemberRows from "./fixtures/contest_members.json";
import pickRows from "./fixtures/picks.json";
import contestPickRows from "./fixtures/contest_picks.json";
import postRows from "./fixtures/posts.json";
import { DEMO_ADMIN_EMAIL, DEMO_MEMBER_EMAIL } from "./identity.js";

// Same columns the database views blank out for everyone except the
// signed-in person and the admin.
const PRIVATE_COLUMNS = [
  "email", "dob", "ghin_number",
  "driver", "fairway_wood", "irons", "putter", "golf_ball",
  "shirt_brands", "pant_brands", "shoe_brands", "weather_gear_brands",
  "custom_shirt", "custom_pant", "custom_shoe", "custom_weather",
];

const SAFE_SOURCE = {
  baggers_safe: "baggers",
  contest_members_safe: "contest_members",
};

const RELATIONS = {
  picks: {
    baggers: { fk: "bagger_id", table: "baggers" },
    tournaments: { fk: "tournament_id", table: "tournaments" },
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
  // Drop remote logo URLs so the demo never requests them.
  const tournaments = clone(tournamentRows).map(row => ({
    ...row,
    logo_url: typeof row.logo_url === "string" && /^https?:/i.test(row.logo_url) ? null : row.logo_url,
  }));
  return {
    tournaments,
    weekly_field: clone(fieldRows),
    baggers: clone(baggerRows),
    contest_members: clone(contestMemberRows),
    picks: clone(pickRows),
    contest_picks: clone(contestPickRows),
    posts: clone(postRows),
  };
}

class Query {
  constructor(store, table, authState) {
    this.store = store;
    this.authState = authState;
    this.safe = Object.prototype.hasOwnProperty.call(SAFE_SOURCE, table);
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

  isDemoAdmin() {
    return this.viewerEmail() === DEMO_ADMIN_EMAIL;
  }

  // Mirrors baggers_safe / contest_members_safe: the row is still there,
  // but email, birthday, GHIN, and equipment are null unless this viewer
  // is that person or the sample admin.
  redact(row) {
    if (!this.safe) return row;
    const email = (row.email || "").toLowerCase();
    const viewer = this.viewerEmail();
    if (this.isDemoAdmin() || (email && viewer && email === viewer)) return { ...row };
    const copy = { ...row };
    for (const column of PRIVATE_COLUMNS) copy[column] = null;
    return copy;
  }

  readRows() {
    const rows = this.store[this.table] || [];
    return this.safe ? rows.map(row => this.redact(row)) : rows;
  }

  matching() {
    const rows = this.op === "select" ? this.readRows() : (this.store[this.table] || []);
    return rows.filter(row => this.filters.every(filter => same(row[filter.column], filter.value)));
  }

  picksAreOpen(tournamentId) {
    const tournament = (this.store.tournaments || []).find(row => same(row.id, tournamentId));
    if (!tournament || tournament.picks_locked) return false;
    if (!tournament.pick_deadline) return true;
    return new Date(tournament.pick_deadline).getTime() > Date.now();
  }

  ownBaggerId() {
    const email = this.viewerEmail();
    return (this.store.baggers || []).find(row => (row.email || "").toLowerCase() === email)?.id || null;
  }

  ownContestId() {
    const email = this.viewerEmail();
    return (this.store.contest_members || []).find(row => (row.email || "").toLowerCase() === email)?.id || null;
  }

  // Member pick writes follow the database rules: your own row, and only
  // while the deadline is still open. The sample admin can write any row.
  guardPickWrite(row, existing) {
    if (this.isDemoAdmin()) return null;
    if (!this.viewerEmail()) return "Sign in to save a pick.";
    const baggerId = row.bagger_id ?? existing?.bagger_id;
    if (!same(baggerId, this.ownBaggerId())) return "You can only change your own pick.";
    const tournamentId = row.tournament_id ?? existing?.tournament_id;
    if (!this.picksAreOpen(tournamentId)) return "Picks are closed for this tournament.";
    return null;
  }

  guardContestWrite(row, existing) {
    if (this.isDemoAdmin()) return null;
    if (!this.viewerEmail()) return "Sign in to save a pick.";
    const memberId = row?.member_id ?? existing?.member_id;
    if (!same(memberId, this.ownContestId())) return "You can only change your own contest picks.";
    const tournamentId = row?.tournament_id ?? existing?.tournament_id;
    if (!this.picksAreOpen(tournamentId)) return "Picks are closed for this tournament.";
    return null;
  }

  denyWrite(row, existing) {
    if (this.table === "picks") return this.guardPickWrite(row, existing);
    if (this.table === "contest_picks") return this.guardContestWrite(row, existing);
    if (this.table === "baggers" || this.table === "contest_members") {
      if (this.isDemoAdmin()) return null;
      if (!existing) return "Only an admin can add members.";
      const ownId = this.table === "baggers" ? this.ownBaggerId() : this.ownContestId();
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
    return null;
  }

  // Members may change the scoring method. Every other tournament
  // column stays as stored unless the sample admin is signed in.
  denyUpdate(payload) {
    if (this.table !== "tournaments" || this.isDemoAdmin()) return null;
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
    if (this.table !== "picks" || this.isDemoAdmin()) return row;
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
    if (!this.store[this.table]) {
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
      const allowed = normalized === DEMO_MEMBER_EMAIL || normalized === DEMO_ADMIN_EMAIL;
      const person = store.baggers.find(row => row.email.toLowerCase() === normalized);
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
  };
}
