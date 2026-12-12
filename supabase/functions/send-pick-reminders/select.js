// Who gets a pick email. No database and no sending.
// The edge function sends; claim_pick_reminders stops a second copy.
//
// Times are America/New_York. A standard event starts Thursday.
// Round 1 is tournaments.start_date. For any other start day, "Wednesday"
// means the calendar day before round 1, and "Monday" means the Monday
// of that week (the Monday before round 1).
//
// The hourly job sends each kind once. A later run sees the send row and skips.
// Nothing goes out from 9:00 PM through 6:59 AM Eastern.
//
//   field_set        First daytime run on or after that Monday, once the
//                    upcoming event's field is in weekly_field. Every opted-in
//                    member, including people who already picked. Stops when
//                    round 1's calendar day begins.
//   morning_before   9:00–11:59 AM Eastern the day before round 1.
//                    Only members who have not picked.
//   last_call        6:00–6:59 PM Eastern the day before round 1.
//                    Only members who still have not picked.

export const REMINDER_ZONE = "America/New_York";
export const STALE_PENDING_MS = 15 * 60 * 1000;

const QUIET_START = 21;
const QUIET_END = 7;
const MORNING_START = 9;
const MORNING_END = 12;
const LAST_CALL_HOUR = 18;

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

export function parseCalendarDate(value) {
  const match = String(value ?? "").match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  return { year, month, day };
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

function weekday(parts) {
  return new Date(Date.UTC(parts.year, parts.month - 1, parts.day)).getUTCDay();
}

function dateKey(parts) {
  return parts.year * 10000 + parts.month * 100 + parts.day;
}

// Monday of the golf week. Thursday start → three days earlier.
// A Monday start uses the previous Monday so the note is before round 1.
export function fieldMonday(startDate) {
  const start = parseCalendarDate(startDate);
  if (!start) return null;
  const back = (weekday(start) + 6) % 7;
  return addCalendarDays(start, back === 0 ? -7 : -back);
}

export function dayBeforeRound(startDate) {
  const start = parseCalendarDate(startDate);
  if (!start) return null;
  return addCalendarDays(start, -1);
}

export function fieldSummary(event, fieldRows) {
  const id = event?.datagolf_event_id == null || event.datagolf_event_id === ""
    ? ""
    : String(event.datagolf_event_id);
  const name = String(event?.name || "").trim().toLowerCase();
  const rows = (fieldRows || []).filter(row => {
    const rowId = String(row.event_id ?? "");
    const rowName = String(row.event_name || "").trim().toLowerCase();
    if (id && rowId === id) return true;
    if (name && rowName === name) return true;
    return false;
  });
  const ranked = rows.slice().sort((a, b) => {
    const ar = Number(a.owgr_rank);
    const br = Number(b.owgr_rank);
    const aOk = Number.isFinite(ar) && ar > 0;
    const bOk = Number.isFinite(br) && br > 0;
    if (aOk && bOk && ar !== br) return ar - br;
    if (aOk !== bOk) return aOk ? -1 : 1;
    return String(a.player_name || "").localeCompare(String(b.player_name || ""));
  });
  return {
    ready: rows.length > 0,
    count: rows.length,
    names: ranked.map(row => row.player_name).filter(Boolean).slice(0, 5),
  };
}

function deadlineStillOpen(deadline, now) {
  if (!deadline) return true;
  const due = new Date(deadline).getTime();
  const instant = (now instanceof Date ? now : new Date(now)).getTime();
  if (!Number.isFinite(due) || !Number.isFinite(instant)) return false;
  return instant < due;
}

export function reminderKinds({ startDate, deadline, fieldReady = false } = {}, now = new Date()) {
  const today = zonedParts(now);
  if (!today) return [];
  if (today.hour >= QUIET_START || today.hour < QUIET_END) return [];
  if (!deadlineStillOpen(deadline, now)) return [];
  const start = parseCalendarDate(startDate);
  const monday = fieldMonday(startDate);
  const before = dayBeforeRound(startDate);
  if (!start || !monday || !before) return [];

  const todayKey = dateKey(today);
  const kinds = [];
  if (fieldReady && todayKey >= dateKey(monday) && todayKey < dateKey(start)) {
    kinds.push("field_set");
  }
  if (todayKey === dateKey(before) && today.hour >= MORNING_START && today.hour < MORNING_END) {
    kinds.push("morning_before");
  }
  if (todayKey === dateKey(before) && today.hour === LAST_CALL_HOUR) {
    kinds.push("last_call");
  }
  return kinds;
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
  field,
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
    const summary = fieldSummary(event, field);
    const kinds = reminderKinds({
      startDate: event.start_date,
      deadline,
      fieldReady: summary.ready,
    }, instant);
    if (!kinds.length) continue;

    for (const kind of kinds) {
      for (const member of members || []) {
        if (member.pool_id !== event.pool_id || member.status !== "active") continue;
        if (member.pick_reminders === false || !member.email) continue;
        const profileId = member.profile_id || member.id;
        if (!profileId) continue;
        const hasPick = picked.has(sendKey(event.pool_id, profileId, event.tournament_id, "pick"));
        if (kind !== "field_set" && hasPick) continue;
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
          fieldCount: summary.count,
          fieldNames: summary.names,
        });
      }
    }
  }
  return planned;
}
