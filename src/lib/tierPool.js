// Tier pools: majors, or signature (elevated) events.
// One card per event, split into tiers by DataGolf win odds.
// The best N scores count. Finish mode is lower-better. Money mode is
// prize money, higher-better, and a missed cut is $0. No entry fees.

export const TIER_LAYOUT_LOCKED = "Tiers and picks per tier can't change after picks are made. Rebuild tiers to start over.";

export const TIER_DEFAULTS = {
  event_set: "majors",
  tier_count: 6,
  picks_per_tier: 1,
  scores_that_count: 4,
  tiebreaker: "next_best",
  score_mode: "finish",
};

export function tierSetLabel(setKey) {
  return setKey === "signature" ? "Signature events" : "Majors";
}

export function normalizeTierRules(raw) {
  const source = raw && typeof raw === "object" ? raw : {};
  return {
    event_set: source.event_set === "signature" ? "signature" : "majors",
    tier_count: numberOr(source.tier_count, TIER_DEFAULTS.tier_count),
    picks_per_tier: numberOr(source.picks_per_tier, TIER_DEFAULTS.picks_per_tier),
    scores_that_count: numberOr(source.scores_that_count, TIER_DEFAULTS.scores_that_count),
    tiebreaker: source.tiebreaker === "total" ? "total" : "next_best",
    score_mode: source.score_mode === "money" ? "money" : "finish",
  };
}

// Null when the rules are usable. Otherwise a short reason.
export function validateTierRules(raw) {
  const rules = normalizeTierRules(raw);
  if (rules.tier_count < 2 || rules.tier_count > 8) return "Use 2 to 8 tiers.";
  if (rules.picks_per_tier < 1 || rules.picks_per_tier > 3) return "Use 1 to 3 picks per tier.";
  const total = rules.tier_count * rules.picks_per_tier;
  if (total > 12) return "A card can have at most 12 picks.";
  if (rules.scores_that_count < 1 || rules.scores_that_count > total) {
    return "How many scores count has to be between 1 and the number of picks.";
  }
  return null;
}

// Once any card exists, tier count and picks per tier stay. The other
// settings still save. layoutRefused is true when those two were ignored.
export function applyTierRuleUpdate(current, requested, picksExist) {
  const prev = normalizeTierRules(current);
  const asked = normalizeTierRules({ ...prev, ...(requested && typeof requested === "object" ? requested : {}) });
  const next = { ...asked };
  const layoutChanged = asked.tier_count !== prev.tier_count || asked.picks_per_tier !== prev.picks_per_tier;
  const layoutRefused = !!(picksExist && layoutChanged);
  if (layoutRefused) {
    next.tier_count = prev.tier_count;
    next.picks_per_tier = prev.picks_per_tier;
  }
  const problem = validateTierRules(next);
  if (problem) return { settings: prev, layoutRefused: false, error: problem };
  return { settings: next, layoutRefused, error: null };
}

export function cardOwnerLabel(name, isSelf) {
  if (isSelf || !name) return "Your card";
  return `${name}'s card`;
}

export function rulesSummary(raw) {
  const rules = normalizeTierRules(raw);
  const total = rules.tier_count * rules.picks_per_tier;
  const each = rules.picks_per_tier === 1 ? "1 pick from each tier" : `${rules.picks_per_tier} picks from each tier`;
  const money = rules.score_mode === "money";
  const scoring = money
    ? "Higher prize money wins. A missed cut scores $0."
    : "Lower finishes win. A missed cut scores one place worse than the field.";
  const tie = rules.tiebreaker === "total"
    ? "Ties break on the total of every pick."
    : money
      ? "Ties break on the next-best earnings."
      : "Ties break on the next-best finish.";
  return `${tierSetLabel(rules.event_set)}. ${rules.tier_count} tiers, ${each}, best ${rules.scores_that_count} of ${total} count. ${scoring} ${tie}`;
}

// Midnight at the start of the tournament day in New York.
export function defaultTierDeadline(startDate) {
  if (!startDate) return null;
  const day = String(startDate).slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
  const start = Date.parse(`${day}T00:00:00Z`) - 18 * 60 * 60 * 1000;
  for (let step = 0; step < 48; step += 1) {
    const instant = new Date(start + step * 30 * 60 * 1000);
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: "America/New_York",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).formatToParts(instant);
    const grab = (type) => parts.find(part => part.type === type)?.value;
    if (`${grab("year")}-${grab("month")}-${grab("day")}` === day && grab("hour") === "00" && grab("minute") === "00") {
      return instant.toISOString();
    }
  }
  return null;
}

export function formatTierDeadline(iso) {
  if (!iso) return "No deadline";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "No deadline";
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZoneName: "short",
  }).format(date);
}

// Cards open to the whole pool at the start of the first-round day, New York time.
export function tierEventStarted(event, now = new Date()) {
  const start = defaultTierDeadline(event?.start_date);
  if (!start) return false;
  return now.getTime() >= new Date(start).getTime();
}

export function tierEventOpen(event, now = new Date()) {
  if (!event || event.counts === false || event.picks_locked) return false;
  if (!event.pick_deadline) return true;
  return new Date(event.pick_deadline).getTime() > now.getTime();
}

export function formatTierScore(value, scoreMode) {
  if (value == null || value === "") return "—";
  const n = Number(value);
  if (!Number.isFinite(n)) return "—";
  if (scoreMode === "money") {
    return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 }).format(n);
  }
  return String(n);
}

export function formatWinPct(value) {
  if (value == null || value === "") return "";
  const n = Number(value);
  if (!Number.isFinite(n)) return "";
  const pct = n <= 1 ? n * 100 : n;
  return `${pct.toFixed(1)}%`;
}

// Favorites (highest win odds) land in tier 1. Leftover golfers
// go to the earliest tiers, so tier 1 is never the short one.
export function assignTiers(players, tierCount) {
  const tiers = Math.max(1, Number(tierCount) || 1);
  const ranked = (players || [])
    .filter(player => player && player.player_name && player.win_pct != null && Number.isFinite(Number(player.win_pct)))
    .sort((a, b) => {
      const diff = Number(b.win_pct) - Number(a.win_pct);
      if (diff !== 0) return diff;
      return String(a.player_name).localeCompare(String(b.player_name));
    });
  const base = Math.floor(ranked.length / tiers);
  const extra = ranked.length % tiers;
  const out = [];
  let cursor = 0;
  for (let tier = 1; tier <= tiers; tier += 1) {
    const size = base + (tier <= extra ? 1 : 0);
    for (let i = 0; i < size; i += 1) {
      cursor += 1;
      const player = ranked[cursor - 1];
      out.push({ ...player, tier, rank_in_field: cursor });
    }
  }
  return out;
}

export function groupTiers(rows, tierCount) {
  const groups = [];
  for (let tier = 1; tier <= tierCount; tier += 1) {
    groups.push({
      tier,
      players: (rows || [])
        .filter(row => Number(row.tier) === tier)
        .sort((a, b) => Number(a.rank_in_field) - Number(b.rank_in_field)),
    });
  }
  return groups;
}

export function cardScore(scores, count, higher = false) {
  const ordered = (scores || []).map(Number).filter(n => Number.isFinite(n))
    .sort((a, b) => (higher ? b - a : a - b));
  const take = Math.max(0, Math.min(count, ordered.length));
  const counting = ordered.slice(0, take).reduce((sum, n) => sum + n, 0);
  return {
    counting,
    nextBest: ordered.length > count ? ordered[count] : null,
    total: ordered.reduce((sum, n) => sum + n, 0),
  };
}

export function eventIsSettled(event, results) {
  const rows = results || [];
  if (rows.some(row => Number(row.finish_position) === 1)) return true;
  return !!(event?.winner_name && rows.length > 0);
}

function resultForPick(pick, results) {
  const byName = (results || []).find(row => row.player_name === pick.player_name);
  if (byName) return byName;
  if (pick.dg_id == null) return null;
  return (results || []).find(row => row.dg_id != null && Number(row.dg_id) === Number(pick.dg_id)) || null;
}

function pickScore(result, rules, fieldSize) {
  if (rules.score_mode === "money") {
    if (!result || result.made_cut === false) return 0;
    const earned = Number(result.earnings);
    return Number.isFinite(earned) ? earned : 0;
  }
  if (result && result.finish_position != null && result.finish_position !== "") {
    return Number(result.finish_position);
  }
  return fieldSize + 1;
}

// Finish mode: a miss is one worse than the field. Money mode: a miss is $0.
export function scoreSettledCard(picks, results, rules) {
  const normalized = normalizeTierRules(rules);
  const fieldSize = (results || []).length;
  const slots = normalized.tier_count * normalized.picks_per_tier;
  const scores = (picks || []).map(pick => pickScore(resultForPick(pick, results), normalized, fieldSize));
  const missing = Math.max(slots - scores.length, 0);
  const filler = normalized.score_mode === "money" ? 0 : fieldSize + 1;
  for (let i = 0; i < missing; i += 1) scores.push(filler);
  return {
    ...cardScore(scores, normalized.scores_that_count, normalized.score_mode === "money"),
    picksIn: (picks || []).length,
    fieldSize,
  };
}

export function buildTierStandings({ members, events, picks, results, rules }) {
  const normalized = normalizeTierRules(rules);
  const countingEvents = (events || []).filter(event => event.counts !== false);
  const rows = (members || [])
    .filter(member => (member.status || member.membership_status) === "active")
    .map(member => {
      const profileId = member.profile_id || member.id;
      let seasonScore = null;
      let seasonTiebreak = null;
      let settledEvents = 0;
      const eventRows = countingEvents.map(event => {
        const eventResults = (results || []).filter(row => String(row.event_id) === String(event.golf_event_id));
        const mine = (picks || []).filter(pick =>
          String(pick.profile_id) === String(profileId) && String(pick.pool_event_id) === String(event.id)
        );
        const settled = eventIsSettled(event, eventResults);
        const base = {
          pool_event_id: event.id,
          name: event.name,
          settled,
          picks_in: mine.length,
          counting_score: null,
          tiebreak: null,
        };
        if (!settled) return base;
        const card = scoreSettledCard(mine, eventResults, normalized);
        settledEvents += 1;
        seasonScore = (seasonScore || 0) + card.counting;
        const piece = normalized.tiebreaker === "total" ? card.total : (card.nextBest ?? 0);
        seasonTiebreak = (seasonTiebreak || 0) + piece;
        return { ...base, counting_score: card.counting, tiebreak: piece };
      });
      return {
        profile_id: profileId,
        name: member.name || "Member",
        season_score: seasonScore,
        season_tiebreak: seasonTiebreak,
        settled_events: settledEvents,
        events: eventRows,
      };
    });
  return rankTierRows(rows, normalized.score_mode);
}

function compareBetter(a, b, higher) {
  if (a == null && b == null) return 0;
  if (a == null) return 1;
  if (b == null) return -1;
  if (a === b) return 0;
  return higher ? b - a : a - b;
}

export function rankTierRows(rows, scoreMode = "finish") {
  const higher = scoreMode === "money";
  const sorted = [...(rows || [])].sort((a, b) => {
    const byScore = compareBetter(a.season_score, b.season_score, higher);
    if (byScore !== 0) return byScore;
    const byTie = compareBetter(a.season_tiebreak, b.season_tiebreak, higher);
    if (byTie !== 0) return byTie;
    return String(a.name).localeCompare(String(b.name));
  });
  let rank = 0;
  let previous = null;
  return sorted.map((row, index) => {
    const token = row.season_score == null ? "none" : `${row.season_score}:${row.season_tiebreak ?? ""}`;
    if (token !== previous) {
      rank = index + 1;
      previous = token;
    }
    return { ...row, season_rank: rank };
  });
}

// One tap on a golfer. Returns the write the screen should make.
export function nextPickChange(existing, tier, playerName, picksPerTier) {
  const inTier = (existing || []).filter(pick => Number(pick.tier) === Number(tier));
  const same = inTier.find(pick => pick.player_name === playerName);
  if (same) return { action: "delete", id: same.id };
  const elsewhere = (existing || []).find(pick => pick.player_name === playerName);
  if (elsewhere) return { action: "reject", reason: "That golfer is already on your card." };
  const limit = Math.max(1, Number(picksPerTier) || 1);
  if (inTier.length >= limit) {
    const slotRow = [...inTier].sort((a, b) => Number(b.slot) - Number(a.slot))[0];
    return { action: "update", id: slotRow.id, slot: slotRow.slot };
  }
  const used = new Set(inTier.map(pick => Number(pick.slot)));
  let slot = 1;
  while (used.has(slot)) slot += 1;
  return { action: "insert", slot };
}

function numberOr(value, fallback) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}
