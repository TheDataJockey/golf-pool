// Who still needs a pick reminder. No database and no email.
// The edge function sends; claim_pick_reminders is what stops a second copy.
//
// Timing is America/New_York, because pool deadlines are 8:00 AM Eastern
// (13:00 UTC in winter). A note three hours before that deadline would go
// out around 5:00 AM, so the last call is the evening before instead.
//
// The hourly job sends each kind once. Later runs in the same window see
// the send row and skip. A run outside these hours sends nothing.
//
//   day_before    9:00–11:59 AM Eastern on the calendar day before the deadline
//   hours_before  2–5 hours before the deadline, when that window is between
//                 7:00 AM and 9:00 PM Eastern
//   hours_before  7:00–8:59 PM Eastern on the calendar day before, when the
//                 2–5 hour window would be before 7:00 AM (the usual 8:00 AM deadline)

export const REMINDER_ZONE = "America/New_York";

const DAY_BEFORE_START = 9;
const DAY_BEFORE_END = 12;
const EVENING_START = 19;
const EVENING_END = 21;
const LAST_CALL_MIN_HOURS = 2;
const LAST_CALL_MAX_HOURS = 5;
const QUIET_START = 21;
const QUIET_END = 7;
export const STALE_PENDING_MS = 15 * 60 * 1000;

export function zonedParts(instant, timeZone = REMINDER_ZONE) {
  const date = instant instanceof Date ? instant : new Date(instant);
  if (Number.isNaN(date.getTime())) return null;
  const fmt = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    hourCycle: "h23",
  });
  const bag = {};
  for (const part of fmt.formatToParts(date)) bag[part.type] = part.value;
  let hour = Number(bag.hour);
  if (hour === 24) hour = 0;
  return {
    year: Number(bag.year),
    month: Number(bag.month),
    day: Number(bag.day),
    hour,
  };
}

function addCalendarDays(parts, days) {
  const utc = new Date(Date.UTC(parts.year, parts.month - 1, parts.day));
  utc.setUTCDate(utc.getUTCDate() + days);
  return {
    year: utc.getUTCFullYear(),
    month: utc.getUTCMonth() + 1,
    day: utc.getUTCDate(),
  };
}

function sameDay(a, b) {
  return a.year === b.year && a.month === b.month && a.day === b.day;
}

export function isCalendarDayBefore(now, deadline) {
  const current = zonedParts(now);
  const due = zonedParts(deadline);
  if (!current || !due) return false;
  return sameDay(addCalendarDays(current, 1), due);
}

function hoursUntil(deadline, now) {
  const due = new Date(deadline).getTime();
  const instant = (now instanceof Date ? now : new Date(now)).getTime();
  if (!Number.isFinite(due) || !Number.isFinite(instant)) return null;
  return (due - instant) / 3600000;
}

// True when a 2–5 hour warning would fall before 7:00 AM Eastern.
export function lastCallWouldBeOvernight(deadline) {
  const due = new Date(deadline).getTime();
  if (!Number.isFinite(due)) return false;
  const start = zonedParts(new Date(due - LAST_CALL_MAX_HOURS * 3600000));
  const end = zonedParts(new Date(due - LAST_CALL_MIN_HOURS * 3600000));
  if (!start || !end) return false;
  return start.hour < QUIET_END && end.hour < QUIET_END;
}

export function reminderKind(deadline, now = new Date()) {
  const hour = zonedParts(now)?.hour;
  if (hour == null) return null;
  if (hour >= QUIET_START || hour < QUIET_END) return null;

  const hours = hoursUntil(deadline, now);
  if (hours == null || hours <= 0) return null;

  const overnight = lastCallWouldBeOvernight(deadline);
  if (!overnight && hours >= LAST_CALL_MIN_HOURS && hours < LAST_CALL_MAX_HOURS) {
    return "hours_before";
  }
  if (overnight && isCalendarDayBefore(now, deadline) && hour >= EVENING_START && hour < EVENING_END) {
    return "hours_before";
  }
  if (isCalendarDayBefore(now, deadline) && hour >= DAY_BEFORE_START && hour < DAY_BEFORE_END) {
    return "day_before";
  }
  return null;
}

function sendKey(poolId, profileId, tournamentId, kind) {
  return `${poolId}:${profileId}:${tournamentId}:${kind}`;
}

function pendingIsFresh(send, now) {
  if (!send?.claimed_at) return false;
  const age = new Date(now).getTime() - new Date(send.claimed_at).getTime();
  return Number.isFinite(age) && age >= 0 && age < STALE_PENDING_MS;
}

export function buildPickReminders({
  now = new Date(),
  master = false,
  preview = false,
  pools,
  events,
  members,
  picks,
  sends,
} = {}) {
  if (!preview && master !== true) return [];
  const instant = now instanceof Date ? now : new Date(now);
  const poolById = new Map((pools || []).map(pool => [pool.id, pool]));
  const picked = new Set((picks || []).map(pick =>
    sendKey(pick.pool_id, pick.profile_id || pick.bagger_id, pick.tournament_id, "pick")
  ));
  const blocked = new Set();
  for (const send of sends || []) {
    if (send.status === "sent" || (send.status === "pending" && pendingIsFresh(send, instant))) {
      blocked.add(sendKey(send.pool_id, send.profile_id, send.tournament_id, send.kind));
    }
  }

  const planned = [];
  for (const event of events || []) {
    const pool = poolById.get(event.pool_id);
    if (!pool || pool.status !== "active" || pool.pick_reminders_enabled !== true) continue;
    if (pool.pool_type && pool.pool_type !== "season") continue;
    if (event.counts === false || event.picks_locked === true || event.locked === true) continue;
    const deadline = event.deadline || event.pick_deadline;
    const kind = reminderKind(deadline, instant);
    if (!kind) continue;

    for (const member of members || []) {
      if (member.pool_id !== event.pool_id || member.status !== "active") continue;
      if (member.pick_reminders === false || !member.email) continue;
      const profileId = member.profile_id || member.id;
      if (!profileId) continue;
      if (picked.has(sendKey(event.pool_id, profileId, event.tournament_id, "pick"))) continue;
      if (blocked.has(sendKey(event.pool_id, profileId, event.tournament_id, kind))) continue;
      planned.push({
        poolId: event.pool_id,
        profileId,
        tournamentId: event.tournament_id,
        kind,
        email: member.email,
        name: member.name || "there",
        poolName: pool.name,
        poolSlug: pool.slug,
        week: event.week_number,
        eventName: event.name,
        course: event.course || null,
        deadline,
      });
    }
  }
  return planned;
}
