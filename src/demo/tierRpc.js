// In-memory stand-in for the tier-pool database functions.
import { applyTierRuleUpdate, assignTiers, buildTierStandings, defaultTierDeadline, normalizeTierRules } from "../lib/tierPool.js";

export function copyCatalogEvents(store, poolId, season, setKey) {
  const rows = (store.season_event_sets || []).filter(row =>
    Number(row.season) === Number(season) && row.set_key === setKey && row.included_by_default !== false
  );
  for (const row of rows) {
    store.tier_pool_events.push({
      id: crypto.randomUUID(),
      pool_id: poolId,
      catalog_id: row.id,
      golf_event_id: null,
      datagolf_event_id: row.datagolf_event_id,
      name: row.name,
      start_date: row.start_date,
      end_date: row.end_date,
      counts: true,
      picks_locked: false,
      pick_deadline: defaultTierDeadline(row.start_date),
      source: "catalog",
    });
  }
}

export function demoBuildTierField(store, poolId, eventId) {
  const event = (store.tier_pool_events || []).find(row => same(row.id, eventId) && same(row.pool_id, poolId));
  if (!event || event.counts === false) return { data: null, error: { message: "that event is not in this pool" } };
  if ((store.tier_picks || []).some(row => same(row.pool_id, poolId) && same(row.pool_event_id, eventId))) {
    return { data: null, error: { message: "picks are in, so the tiers stay as they are" } };
  }
  const pool = store.pools.find(row => same(row.id, poolId));
  const rules = normalizeTierRules(pool?.settings);
  const predictions = (store.golf_predictions || []).filter(row => same(row.event_id, event.golf_event_id));
  const tiers = assignTiers(predictions, rules.tier_count);
  if (!tiers.length) return { data: null, error: { message: "Win odds aren't available for this event yet." } };
  store.tier_field_tiers = (store.tier_field_tiers || []).filter(row => !same(row.pool_event_id, eventId));
  for (const row of tiers) {
    store.tier_field_tiers.push({
      pool_id: poolId,
      pool_event_id: event.id,
      dg_id: row.dg_id,
      player_name: row.player_name,
      tier: row.tier,
      rank_in_field: row.rank_in_field,
      win_pct: row.win_pct,
      metric: "win_pct",
    });
  }
  return { data: tiers.length, error: null };
}

export function demoTierStandings(store, poolId) {
  const pool = (store.pools || []).find(row => same(row.id, poolId));
  if (!pool || pool.pool_type !== "tier") return { data: null, error: { message: "not a tier pool" } };
  const events = (store.tier_pool_events || []).filter(row => same(row.pool_id, poolId)).map(row => ({
    ...row,
    winner_name: (store.golf_events || []).find(event => same(event.id, row.golf_event_id))?.winner_name || null,
  }));
  const members = (store.pool_memberships || []).filter(row => same(row.pool_id, poolId)).map(row => ({
    ...row,
    name: (store.profiles || []).find(person => same(person.id, row.profile_id))?.name,
  }));
  return {
    data: buildTierStandings({
      members,
      events,
      picks: store.tier_picks || [],
      results: store.golf_event_results || [],
      rules: pool.settings,
    }),
    error: null,
  };
}

export function demoRebuildTierField(store, poolId, eventId, confirmName, profileId) {
  const event = (store.tier_pool_events || []).find(row => same(row.id, eventId) && same(row.pool_id, poolId));
  if (!event) return { data: null, error: { message: "that event is not in this pool" } };
  if (String(confirmName || "").trim() !== event.name) {
    return { data: null, error: { message: "type the event name to wipe every card" } };
  }
  const predictions = (store.golf_predictions || []).filter(row => same(row.event_id, event.golf_event_id) && row.win_pct != null && row.player_name);
  if (!predictions.length) return { data: null, error: { message: "Win odds aren't available for this event yet." } };
  const doomed = (store.tier_picks || []).filter(row => same(row.pool_id, poolId) && same(row.pool_event_id, eventId));
  store.tier_picks = (store.tier_picks || []).filter(row => !(same(row.pool_id, poolId) && same(row.pool_event_id, eventId)));
  const built = demoBuildTierField(store, poolId, eventId);
  if (built.error) return built;
  if (!store.tier_field_rebuilds) store.tier_field_rebuilds = [];
  store.tier_field_rebuilds.push({
    pool_id: poolId,
    pool_event_id: eventId,
    event_name: event.name,
    rebuilt_by: profileId,
    rebuilt_at: new Date().toISOString(),
    picks_wiped: doomed.length,
  });
  return built;
}

export function demoUpdateTierRules(store, poolId, rules) {
  const pool = (store.pools || []).find(row => same(row.id, poolId));
  if (!pool || pool.pool_type !== "tier") return { data: null, error: { message: "not a tier pool" } };
  const picksExist = (store.tier_picks || []).some(row => same(row.pool_id, poolId));
  const applied = applyTierRuleUpdate(pool.settings, rules, picksExist);
  if (applied.error) return { data: null, error: { message: applied.error } };
  const prev = normalizeTierRules(pool.settings);
  const layoutChanged = !applied.layoutRefused && (
    applied.settings.tier_count !== prev.tier_count || applied.settings.picks_per_tier !== prev.picks_per_tier
  );
  pool.settings = { ...pool.settings, ...applied.settings };
  if (layoutChanged) {
    const eventIds = new Set((store.tier_pool_events || []).filter(row => same(row.pool_id, poolId)).map(row => String(row.id)));
    store.tier_field_tiers = (store.tier_field_tiers || []).filter(row => !eventIds.has(String(row.pool_event_id)));
  }
  return {
    data: applied.layoutRefused ? { ...pool.settings, layout_refused: true } : pool.settings,
    error: null,
  };
}

export function demoAddTierEvent(store, poolId, catalogId) {
  const pool = (store.pools || []).find(row => same(row.id, poolId));
  const rules = normalizeTierRules(pool?.settings);
  const catalog = (store.season_event_sets || []).find(row => same(row.id, catalogId));
  if (!pool || pool.pool_type !== "tier") return { data: null, error: { message: "not a tier pool" } };
  if (!catalog || Number(catalog.season) !== Number(pool.season) || catalog.set_key !== rules.event_set) {
    return { data: null, error: { message: "that event is not on this pool's list" } };
  }
  if ((store.tier_pool_events || []).some(row => same(row.pool_id, poolId) && same(row.catalog_id, catalog.id))) {
    return { data: null, error: { message: "that event is already in the pool" } };
  }
  const id = crypto.randomUUID();
  store.tier_pool_events.push({
    id,
    pool_id: poolId,
    catalog_id: catalog.id,
    golf_event_id: null,
    datagolf_event_id: catalog.datagolf_event_id,
    name: catalog.name,
    start_date: catalog.start_date,
    end_date: catalog.end_date,
    counts: true,
    picks_locked: false,
    pick_deadline: defaultTierDeadline(catalog.start_date),
    source: "commissioner",
  });
  return { data: id, error: null };
}

function same(a, b) {
  if (Object.is(a, b)) return true;
  if (a == null || b == null) return false;
  return String(a) === String(b);
}
