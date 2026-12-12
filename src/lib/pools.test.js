import { describe, expect, it, vi } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import {
  canManagePool,
  confirmJoin,
  effectiveDeadline,
  groupByPool,
  inviteUrl,
  isCommissioner,
  joinPrompt,
  loadJoinPreview,
  pickCurrentPool,
  selectCurrentPick,
  selectPicks,
  selectPoolPicks,
  selectPosts,
  navItemsForPool,
  showPoolSwitcher,
  upsertPick,
  insertPost,
  deletePost,
  updatePost,
} from "./pools.js";
import { resolveRoute } from "./route.js";
import { NAV } from "./constants.js";

const baggers = { id: "p1", slug: "baggers", name: "Baggers", pool_status: "active", role: "member", membership_status: "active" };
const warriors = { id: "p2", slug: "weekend-warriors", name: "Weekend Warriors", pool_status: "active", role: "commissioner", membership_status: "active" };
const archived = { id: "p3", slug: "old", name: "Old", pool_status: "archived", role: "member", membership_status: "active" };

describe("pickCurrentPool", () => {
  const pools = [baggers, warriors, archived];

  it("lets the URL slug win over the stored slug", () => {
    expect(pickCurrentPool(pools, "baggers", "weekend-warriors").slug).toBe("weekend-warriors");
  });

  it("uses the stored slug when the URL does not name a pool", () => {
    expect(pickCurrentPool(pools, "weekend-warriors", null).slug).toBe("weekend-warriors");
  });

  it("chooses the only pool", () => {
    expect(pickCurrentPool([warriors], null, null).slug).toBe("weekend-warriors");
  });

  it("falls back to the first active pool when the slug is unknown", () => {
    expect(pickCurrentPool(pools, "missing", "also-missing").slug).toBe("baggers");
  });

  it("does not choose an archived pool by default", () => {
    expect(pickCurrentPool([archived, warriors], "old", null).slug).toBe("weekend-warriors");
    expect(pickCurrentPool([archived], null, null)).toBeNull();
  });

  it("returns null for an empty list", () => {
    expect(pickCurrentPool([], "baggers", "baggers")).toBeNull();
  });
});

describe("canManagePool / isCommissioner", () => {
  const commissioner = { ...warriors, role: "commissioner", membership_status: "active" };
  const member = { ...baggers, role: "member", membership_status: "active" };
  const inactive = { ...warriors, role: "commissioner", membership_status: "inactive" };

  it("lets a platform admin manage any pool", () => {
    expect(canManagePool({ is_platform_admin: true }, member)).toBe(true);
    expect(canManagePool({ is_platform_admin: true }, inactive)).toBe(true);
  });

  it("lets a commissioner manage only their own pool", () => {
    expect(isCommissioner(commissioner)).toBe(true);
    expect(canManagePool({ is_platform_admin: false }, commissioner)).toBe(true);
    expect(canManagePool({ is_platform_admin: false }, member)).toBe(false);
  });

  it("treats a plain member and an inactive commissioner as not in charge", () => {
    expect(isCommissioner(member)).toBe(false);
    expect(isCommissioner(inactive)).toBe(false);
    expect(canManagePool({}, inactive)).toBe(false);
  });
});

describe("inviteUrl", () => {
  it("builds the public join link and encodes odd codes", () => {
    expect(inviteUrl("https://baggersgolf.com", "abc123")).toBe("https://baggersgolf.com/join/abc123");
    expect(inviteUrl("https://baggersgolf.com/", "a b/c")).toBe("https://baggersgolf.com/join/a%20b%2Fc");
  });
});

describe("effectiveDeadline", () => {
  it("uses the pool override when present, otherwise the event deadline", () => {
    expect(effectiveDeadline({ pool_deadline: "2026-05-20T12:00:00Z", event_deadline: "2026-05-21T12:00:00Z" }))
      .toBe("2026-05-20T12:00:00Z");
    expect(effectiveDeadline({ event_deadline: "2026-05-21T12:00:00Z" })).toBe("2026-05-21T12:00:00Z");
    expect(effectiveDeadline({ pick_deadline: "2026-05-21T12:00:00Z" })).toBe("2026-05-21T12:00:00Z");
  });
});

describe("groupByPool", () => {
  it("keeps first-seen order and does not mix pools", () => {
    const grouped = groupByPool([
      { pool_id: "b", n: 1 },
      { pool_id: "a", n: 2 },
      { pool_id: "b", n: 3 },
    ]);
    expect(grouped.map(group => group.pool_id)).toEqual(["b", "a"]);
    expect(grouped[0].rows.map(row => row.n)).toEqual([1, 3]);
    expect(grouped[1].rows.map(row => row.n)).toEqual([2]);
  });
});

describe("pool switcher", () => {
  it("renders only when a person is in two or more pools", () => {
    expect(showPoolSwitcher([baggers])).toBe(false);
    expect(showPoolSwitcher([baggers, warriors])).toBe(true);
    expect(showPoolSwitcher([])).toBe(false);
  });
});

describe("join flow", () => {
  it("shows the preview text and calls join_pool once", async () => {
    const rpc = vi.fn(async (name) => {
      if (name === "pool_preview") {
        return { data: [{ name: "Weekend Warriors", season: 2026, commissioner: "Riley Park" }], error: null };
      }
      return { data: "pool-id", error: null };
    });
    const supabase = { rpc };
    const preview = await loadJoinPreview(supabase, "abc");
    expect(preview.text).toBe(joinPrompt(preview.preview));
    expect(preview.text).toBe("Join Weekend Warriors (2026, Riley Park)?");
    await confirmJoin(supabase, "abc");
    const joins = rpc.mock.calls.filter(call => call[0] === "join_pool");
    expect(joins).toHaveLength(1);
    expect(joins[0][1]).toEqual({ p_code: "abc", p_pool_id: null });
  });

  it("keeps a bad code on the page and does not pretend it joined", async () => {
    const rpc = vi.fn(async () => ({ data: [], error: { message: "invite not valid" } }));
    const preview = await loadJoinPreview({ rpc }, "nope");
    expect(preview.ok).toBe(false);
    expect(preview.stayed).toBe(true);
    expect(preview.error).toMatch(/invite not valid/);
  });
});

describe("routing", () => {
  it("sends /pick and /pick/ to the pick page and leaves other pick-like paths in the app", () => {
    expect(resolveRoute("/pick").kind).toBe("pick");
    expect(resolveRoute("/pick/").kind).toBe("pick");
    expect(resolveRoute("/reminders/off").kind).toBe("reminders");
    expect(resolveRoute("/reminders/off/").kind).toBe("reminders");
    expect(resolveRoute("/reminders/office").kind).toBe("app");
    expect(resolveRoute("/my-pickle").kind).toBe("app");
    expect(resolveRoute("/join/pickens", "#access_token=x&type=signup").fromSignup).toBe(true);
    expect(resolveRoute("/join/pickens", "#access_token=x&type=recovery").fromSignup).toBe(false);
    expect(resolveRoute("/join/pickens")).toEqual({ kind: "join", code: "pickens", fromSignup: false });
  });
});

function recordingClient() {
  const calls = [];
  function chain(table) {
    const rec = { table, ops: [] };
    calls.push(rec);
    const api = {
      select(spec) { rec.ops.push(["select", spec]); return api; },
      eq(column, value) { rec.ops.push(["eq", column, value]); return api; },
      order() { return api; },
      insert(row) { rec.ops.push(["insert", row]); return api; },
      update(row) { rec.ops.push(["update", row]); return api; },
      upsert(row, options) { rec.ops.push(["upsert", row, options]); return api; },
      delete() { rec.ops.push(["delete"]); return api; },
    };
    return api;
  }
  return { calls, from: chain };
}

describe("pool-scoped queries", () => {
  it("always filters picks and posts by pool_id", () => {
    const supabase = recordingClient();
    selectPicks(supabase, "pool-1");
    selectPosts(supabase, "pool-1");
    selectPoolPicks(supabase, "pool-1", "bagger-1");
    selectCurrentPick(supabase, "pool-1", "bagger-1", "t-1");
    upsertPick(supabase, "pool-1", { bagger_id: "bagger-1", tournament_id: "t-1", golfer_name: "A" });
    insertPost(supabase, "pool-1", { content: "hi" });
    updatePost(supabase, "pool-1", "post-1", { reactions: {} });
    deletePost(supabase, "pool-1", "post-1");

    for (const call of supabase.calls) {
      if (call.table !== "picks" && call.table !== "posts") continue;
      const filtered = call.ops.some(op => op[0] === "eq" && op[1] === "pool_id" && op[2] === "pool-1");
      const inserted = call.ops.some(op => op[0] === "insert" && op[1]?.pool_id === "pool-1");
      const upserted = call.ops.some(op => op[0] === "upsert" && op[1]?.pool_id === "pool-1");
      expect(filtered || inserted || upserted).toBe(true);
    }
    const pickSelects = supabase.calls.filter(call =>
      call.table === "picks" && call.ops.some(op => op[0] === "select")
    );
    expect(pickSelects.length).toBeGreaterThan(0);
    for (const call of pickSelects) {
      expect(call.ops.some(op => op[0] === "eq" && op[1] === "pool_id")).toBe(true);
    }
  });

  it("shows the tier page for a majors or signature pool and hides it on a season pool", () => {
    const season = navItemsForPool(NAV, { pool: { pool_type: "season" }, userPools: ["main"], canManage: false });
    expect(season.map(item => item.id)).not.toContain("tier");
    expect(season.map(item => item.id)).toContain("mypick");
    const majors = navItemsForPool(NAV, { pool: { pool_type: "tier" }, userPools: ["main"], canManage: true });
    expect(majors.map(item => item.id)).toEqual(["tier", "board", "members", "adminmembers"]);
  });

  it("keeps picks and posts queries in the pool helpers", () => {
    const root = join(import.meta.dirname, "..");
    const files = [];
    function walk(dir) {
      for (const name of readdirSync(dir)) {
        const path = join(dir, name);
        if (statSync(path).isDirectory()) {
          if (name === "demo" || name === "node_modules") continue;
          walk(path);
        } else if (/\.(js|jsx)$/.test(name) && !name.endsWith(".test.js")) {
          files.push(path);
        }
      }
    }
    walk(root);
    const allowed = new Set([join(root, "lib/pools.js")]);
    const baggersView = ["baggers", "safe"].join("_");
    const adminConst = ["ADMIN", "EMAIL"].join("_");
    const pattern = new RegExp(
      `${baggersView}|from\\(["']baggers["']\\)|from\\(["']picks["']\\)|from\\(["']posts["']\\)|${adminConst}`,
    );
    const offenders = [];
    for (const file of files) {
      if (allowed.has(file)) continue;
      const text = readFileSync(file, "utf8");
      if (pattern.test(text)) offenders.push(file.replace(root + "/", ""));
    }
    expect(offenders).toEqual([]);
  });
});
