// ============================================================
// pools.js
// ------------------------------------------------------------
// Pure helpers for the multi-pool app. No React and no
// Supabase — screens and tests both call these.
// ============================================================

import { publicErrorMessage } from "./publicCopy.js";

const ARCHIVED = "archived";

function poolStatus(pool) {
  return pool?.pool_status || pool?.status || "active";
}

export function slugFromUrl(search) {
  if (!search) return null;
  const query = String(search).startsWith("?") ? String(search).slice(1) : String(search);
  const value = new URLSearchParams(query).get("pool");
  return value || null;
}

// URL slug wins, then the last pool this browser used, then the
// only pool, then the first active one. An archived pool is used
// only when the URL names it. An empty list means the person has
// not joined anything yet.
export function pickCurrentPool(pools, storedSlug, urlSlug) {
  const list = Array.isArray(pools) ? pools : [];
  if (list.length === 0) return null;

  const bySlug = (slug) => (slug ? list.find(pool => pool.slug === slug) || null : null);
  const fromUrl = bySlug(urlSlug);
  if (fromUrl) return fromUrl;

  const stored = bySlug(storedSlug);
  if (stored && poolStatus(stored) !== ARCHIVED) return stored;

  const open = list.filter(pool => poolStatus(pool) !== ARCHIVED);
  if (open.length === 1) return open[0];
  return open.find(pool => poolStatus(pool) === "active") || null;
}

export function isCommissioner(poolRow) {
  if (!poolRow) return false;
  const status = poolRow.membership_status || poolRow.status;
  return poolRow.role === "commissioner" && status === "active";
}

export function canManagePool(profile, poolRow) {
  if (profile?.is_platform_admin) return true;
  return isCommissioner(poolRow);
}

export function showPoolSwitcher(pools) {
  return Array.isArray(pools) && pools.length >= 2;
}

export function inviteUrl(origin, code) {
  const base = String(origin || "https://baggersgolf.com").replace(/\/$/, "");
  return `${base}/join/${encodeURIComponent(code ?? "")}`;
}

// Pool override when the commissioner set one. Otherwise the
// event's own deadline. A v_pool_events row already stores the
// effective instant in pick_deadline.
export function effectiveDeadline(poolEvent) {
  if (!poolEvent) return null;
  if (poolEvent.pool_deadline) return poolEvent.pool_deadline;
  return poolEvent.event_deadline ?? poolEvent.pick_deadline ?? null;
}

export function groupByPool(rows) {
  const order = [];
  const groups = new Map();
  for (const row of rows || []) {
    const key = row.pool_id;
    if (!groups.has(key)) {
      groups.set(key, []);
      order.push(key);
    }
    groups.get(key).push(row);
  }
  return order.map(pool_id => ({ pool_id, rows: groups.get(pool_id) }));
}

export function eventCounts(event) {
  if (!event) return true;
  return event.counts !== false;
}

export function mergePoolEvents(tournaments, poolEvents) {
  const byId = new Map((poolEvents || []).map(event => [event.tournament_id, event]));
  return (tournaments || []).map(tournament => {
    const extra = byId.get(tournament.id);
    if (!extra) {
      return { ...tournament, counts: tournament.is_pool_event !== false };
    }
    return {
      ...tournament,
      counts: extra.counts !== false,
      event_deadline: tournament.pick_deadline,
      pick_deadline: extra.pick_deadline ?? tournament.pick_deadline,
      picks_locked: !!extra.locked,
      locked: !!extra.locked,
      is_open: extra.is_open,
    };
  });
}

export function withEventCounts(picks, events) {
  const byWeek = new Map((events || []).map(event => [event.week_number, event.counts !== false]));
  return (picks || []).map(pick => {
    const week = pick.tournaments?.week_number;
    const counts = week == null || !byWeek.has(week) ? pick.counts !== false : byWeek.get(week);
    return {
      ...pick,
      counts,
      tournaments: pick.tournaments ? { ...pick.tournaments, counts } : pick.tournaments,
    };
  });
}

export function membersForPool(profiles, memberships, { includeInactive = false } = {}) {
  const byId = new Map((profiles || []).map(profile => [profile.id, profile]));
  return (memberships || [])
    .filter(membership => {
      if (membership.status === "active") return true;
      return includeInactive && membership.status === "inactive";
    })
    .map(membership => {
      const profile = byId.get(membership.profile_id) || {};
      return {
        ...profile,
        id: membership.profile_id,
        role: membership.role,
        membership_status: membership.status,
        is_active: membership.status === "active",
      };
    })
    .filter(member => member.name || member.id);
}

export function normalizePool(row) {
  if (!row) return null;
  return {
    ...row,
    id: row.pool_id || row.id,
    status: row.pool_status || row.status || "active",
  };
}

const PICK_SELECT = "*, profiles(name, avatar_url), tournaments(week_number, name)";

export function selectPicks(supabase, poolId) {
  return supabase.from("picks").select(PICK_SELECT).eq("pool_id", poolId);
}

export function selectPosts(supabase, poolId) {
  return supabase.from("posts").select("*").eq("pool_id", poolId).order("created_at", { ascending: false });
}

export function insertPost(supabase, poolId, row) {
  return supabase.from("posts").insert({ ...row, pool_id: poolId }).select();
}

export function updatePost(supabase, poolId, postId, row) {
  return supabase.from("posts").update(row).eq("pool_id", poolId).eq("id", postId);
}

export function deletePost(supabase, poolId, postId) {
  return supabase.from("posts").delete().eq("pool_id", poolId).eq("id", postId);
}

export function upsertPick(supabase, poolId, row) {
  return supabase.from("picks").upsert(
    { ...row, pool_id: poolId },
    { onConflict: "pool_id,bagger_id,tournament_id" },
  );
}

export function selectPoolPicks(supabase, poolId, baggerId) {
  let query = supabase.from("picks").select("golfer_name").eq("pool_id", poolId);
  if (baggerId) query = query.eq("bagger_id", baggerId);
  return query;
}

export function selectCurrentPick(supabase, poolId, baggerId, tournamentId) {
  return supabase.from("picks").select("*").eq("pool_id", poolId).eq("bagger_id", baggerId).eq("tournament_id", tournamentId);
}

// Join page copy. pool_preview returns one row (or an array).
export function joinPrompt(preview) {
  const row = Array.isArray(preview) ? preview[0] : preview;
  if (!row?.name) return null;
  const season = row.season ?? "";
  const commissioner = row.commissioner || "the commissioner";
  return `Join ${row.name} (${season}, ${commissioner})?`;
}

export async function loadJoinPreview(supabase, code) {
  const { data, error } = await supabase.rpc("pool_preview", { p_code: code });
  const row = Array.isArray(data) ? data[0] : data;
  if (error || !row?.name) {
    return { ok: false, stayed: true, error: publicErrorMessage(error?.message, "Invite not valid") };
  }
  return { ok: true, stayed: true, preview: row, text: joinPrompt(row) };
}

export async function confirmJoin(supabase, code) {
  return supabase.rpc("join_pool", { p_code: code, p_pool_id: null });
}

// Season pools keep the weekly screens. A tier pool (majors or
// signature events) uses one page plus the shared board and members.
export function navItemsForPool(items, { pool, userPools, isPlatformAdmin, canManage } = {}) {
  const tier = pool?.pool_type === "tier";
  return (items || []).filter(item => {
    const allowed = tier
      ? item.pools.includes("tier")
      : (item.pools || []).some(flag => (userPools || []).includes(flag));
    if (!allowed) return false;
    if (item.platformOnly && !isPlatformAdmin) return false;
    if (item.adminOnly && !canManage) return false;
    return true;
  });
}
