// Pure helpers for DataGolf payloads, course history, and round weather.
// No network and no Supabase. The edge functions and the screens both use this.
import { scoreVenueMatch } from "./courseNames.js";

export const MAJOR_EVENT_IDS = [14, 26, 33, 100];
export const PREDICTION_MIN_YEAR = 2020;
export const EARNINGS_MIN_YEAR = 2025;
// DataGolf documents get-schedule for 2024–2026. 2022 and 2023 return 400.
export const SCHEDULE_SEASONS = [2024, 2025, 2026];
export const RECENT_FORM_LIMIT = 5;
export const WIND_MPH = 15;
export const RAIN_INCHES = 0.01;
export const MIN_CONDITION_ROUNDS = 4;

const UPDATED_KEYS = ["last_updated", "updated_at", "last_updated_at", "event_completed", "dg_updated"];
const ROW_KEYS = ["scores", "event_stats", "results", "live_stats", "field", "baseline", "baseline_history_fit", "players", "data", "schedule", "events", "rankings"];

export function num(value) {
  if (value == null || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

export function nameKey(value) {
  return String(value || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

export function courseKey(value) {
  return nameKey(String(value || "").split(" - ")[0].replace(/\(.*?\)/g, " "));
}

export function coursesMatch(a, b) {
  const left = courseKey(a);
  const right = courseKey(b);
  if (left && right && (left === right || left.includes(right) || right.includes(left))) return true;
  return scoreVenueMatch(a, b) > 0;
}

export function displayName(datagolfName) {
  const parts = String(datagolfName || "").split(", ");
  if (parts.length === 2) return `${parts[1]} ${parts[0]}`;
  return datagolfName || "";
}

export function finishFromText(fin) {
  if (fin == null || fin === "") return { position: null, madeCut: null, text: null };
  const text = String(fin).toUpperCase();
  if (["CUT", "MDF", "WD", "DQ"].includes(text)) return { position: 80, madeCut: false, text };
  const digits = parseInt(text.replace(/\D/g, ""), 10);
  return { position: Number.isFinite(digits) ? digits : null, madeCut: true, text: String(fin) };
}

// DataGolf's percent format is percent points (12.5 means 12.5%). Store 0–1.
export function percentPointsToProbability(value) {
  if (value == null || value === "") return null;
  const n = Number(String(value).replace("%", ""));
  if (!Number.isFinite(n) || n < 0) return null;
  return n / 100;
}

export function asArray(body, keys = ROW_KEYS) {
  if (Array.isArray(body)) return body;
  if (!body || typeof body !== "object") return [];
  for (const key of keys) {
    if (Array.isArray(body[key])) return body[key];
  }
  return [];
}

export function countRows(body) {
  if (Array.isArray(body)) return body.length;
  if (!body || typeof body !== "object") return 0;
  let max = 0;
  for (const key of ROW_KEYS) {
    if (Array.isArray(body[key])) max = Math.max(max, body[key].length);
  }
  return max;
}

function walkDates(value, found, depth) {
  if (!value || depth > 3) return;
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}/.test(value)) {
    const time = Date.parse(value);
    if (Number.isFinite(time)) found.push(time);
    return;
  }
  if (typeof value !== "object") return;
  if (Array.isArray(value)) {
    for (const item of value.slice(0, 20)) walkDates(item, found, depth + 1);
    return;
  }
  for (const key of UPDATED_KEYS) {
    if (value[key] != null) walkDates(value[key], found, depth + 1);
  }
}

export function maxSourceUpdated(body) {
  const found = [];
  walkDates(body, found, 0);
  if (!found.length) return null;
  return new Date(Math.max(...found)).toISOString();
}

export function pollChanged({ status, rowCount, contentHash, previousHash }) {
  const ok = status >= 200 && status < 300 && rowCount > 0 && contentHash;
  if (!ok) return false;
  if (!previousHash) return true;
  return contentHash !== previousHash;
}

export async function contentHash(text) {
  const data = new TextEncoder().encode(String(text ?? ""));
  const buf = await crypto.subtle.digest("SHA-256", data);
  return [...new Uint8Array(buf)].map(byte => byte.toString(16).padStart(2, "0")).join("");
}

export function redactSecrets(text, key) {
  let out = String(text ?? "");
  if (key) {
    out = out.split(key).join("[redacted]");
    try { out = out.split(encodeURIComponent(key)).join("[redacted]"); } catch { /* key was not encodable */ }
  }
  return out.replace(/([?&]key=)[^&\s]+/gi, "$1[redacted]");
}

function listRow(row) {
  const eventId = num(row.event_id ?? row.eventId);
  const calendarYear = num(row.calendar_year ?? row.year);
  const season = num(row.season ?? calendarYear);
  if (eventId == null || calendarYear == null) return null;
  return {
    tour: row.tour || "pga",
    eventId,
    name: row.event_name || row.name || `Event ${eventId}`,
    calendarYear,
    season,
  };
}

export function parseEventList(body) {
  return asArray(body).map(listRow).filter(Boolean);
}

export function selectBackfillScope(events, earningsEvents = []) {
  const seasons = [...new Set(events.map(event => event.season).filter(year => year != null))]
    .sort((a, b) => b - a)
    .slice(0, 5);
  const seasonSet = new Set(seasons);
  const earningsKeys = new Set(earningsEvents.map(event => `${event.eventId}:${event.calendarYear}`));
  const earningsIds = new Set(earningsEvents.map(event => event.eventId));
  const earningsHaveYears = earningsEvents.some(event => event.calendarYear != null);

  return events.filter(event => seasonSet.has(event.season) || MAJOR_EVENT_IDS.includes(event.eventId))
    .map(event => {
      const listed = earningsHaveYears
        ? earningsKeys.has(`${event.eventId}:${event.calendarYear}`)
        : earningsIds.has(event.eventId);
      return {
        ...event,
        wantPredictions: event.calendarYear >= PREDICTION_MIN_YEAR,
        wantEarnings: event.calendarYear >= EARNINGS_MIN_YEAR && (earningsEvents.length === 0 || listed),
      };
    });
}

export function estimateBackfillCalls(events) {
  const datagolfCalls = 2 + SCHEDULE_SEASONS.length + 1
    + events.length
    + events.filter(event => event.wantEarnings).length
    + events.filter(event => event.wantPredictions).length;
  const openMeteoCallsUpper = events.filter(event => SCHEDULE_SEASONS.includes(event.season) || SCHEDULE_SEASONS.includes(event.calendarYear)).length;
  return {
    datagolfCalls,
    openMeteoCallsUpper,
    datagolfMinutes: Math.ceil(datagolfCalls / 40),
  };
}

function roundFields(raw) {
  if (!raw || typeof raw !== "object") return null;
  const score = num(raw.score ?? raw.round_score ?? raw.strokes);
  if (score == null && raw.sg_total == null && raw.sg_ott == null) return null;
  return {
    score,
    scoreToPar: num(raw.score_to_par ?? raw.sg_total_to_par),
    course: raw.course_name || raw.course || null,
    sgOtt: num(raw.sg_ott),
    sgApp: num(raw.sg_app),
    sgArg: num(raw.sg_arg),
    sgPutt: num(raw.sg_putt),
    sgT2g: num(raw.sg_t2g),
    sgTotal: num(raw.sg_total),
    drivingDist: num(raw.driving_dist),
    drivingAcc: num(raw.driving_acc),
  };
}

export function parseRounds(body) {
  const rows = [];
  const flat = asArray(body, ["scores", "data", "rounds", "results"]);
  for (const player of flat) {
    if (player.round_num != null || player.round_number != null) {
      const stats = roundFields(player) || {
        score: num(player.round_score ?? player.score),
        scoreToPar: num(player.score_to_par),
        course: player.course_name || null,
        sgOtt: num(player.sg_ott),
        sgApp: num(player.sg_app),
        sgArg: num(player.sg_arg),
        sgPutt: num(player.sg_putt),
        sgT2g: num(player.sg_t2g),
        sgTotal: num(player.sg_total),
        drivingDist: num(player.driving_dist),
        drivingAcc: num(player.driving_acc),
      };
      rows.push({
        playerName: player.player_name,
        dgId: num(player.dg_id),
        finText: player.fin_text || null,
        roundNum: num(player.round_num ?? player.round_number),
        ...stats,
      });
      continue;
    }
    for (let roundNum = 1; roundNum <= 4; roundNum += 1) {
      const raw = player[`round_${roundNum}`] || player[`r${roundNum}`];
      const stats = roundFields(raw);
      if (!stats) continue;
      rows.push({
        playerName: player.player_name,
        dgId: num(player.dg_id),
        finText: player.fin_text || null,
        roundNum,
        ...stats,
      });
    }
  }
  const rounds = rows.filter(row => row.roundNum != null && row.playerName);
  return {
    eventName: body?.event_name || null,
    eventCompleted: body?.event_completed || null,
    course: body?.course || body?.course_name || rounds.find(row => row.course)?.course || null,
    rounds,
  };
}

export function parseEventResults(body) {
  const rows = asArray(body, ["event_stats", "results", "scores", "data"]);
  return rows.filter(row => row.player_name).map(row => {
    const finish = finishFromText(row.fin_text);
    return {
      playerName: row.player_name,
      displayName: displayName(row.player_name),
      dgId: num(row.dg_id),
      finText: finish.text,
      finishPosition: finish.position,
      madeCut: finish.madeCut,
      earnings: num(row.earnings),
      fedexPoints: num(row.fedex_points ?? row.fedex_pts ?? row.fedexcup_points ?? row.fex_pts),
      r1: num(row.r1_strokes ?? row.round_1_score),
      r2: num(row.r2_strokes ?? row.round_2_score),
      r3: num(row.r3_strokes ?? row.round_3_score),
      r4: num(row.r4_strokes ?? row.round_4_score),
      totalStrokes: num(row.total_strokes),
    };
  });
}

function predictionRows(body) {
  if (Array.isArray(body?.baseline_history_fit) && body.baseline_history_fit.length) {
    return { model: "baseline_history_fit", rows: body.baseline_history_fit };
  }
  if (Array.isArray(body?.baseline) && body.baseline.length) {
    return { model: "baseline", rows: body.baseline };
  }
  return { model: "baseline", rows: asArray(body, ["players", "data", "predictions"]) };
}

export function parsePredictions(body) {
  const picked = predictionRows(body);
  return {
    model: picked.model,
    players: picked.rows.filter(row => row.player_name || row.dg_id).map(row => ({
      playerName: row.player_name,
      dgId: num(row.dg_id),
      winPct: percentPointsToProbability(row.win),
      top5Pct: percentPointsToProbability(row.top_5 ?? row.top5),
      top10Pct: percentPointsToProbability(row.top_10 ?? row.top10),
      top20Pct: percentPointsToProbability(row.top_20 ?? row.top20),
      makeCutPct: percentPointsToProbability(row.make_cut ?? row.makeCut),
      courseFit: num(row.course_fit ?? row.course_fit_adj),
      courseHistory: num(row.course_history ?? row.course_history_adj),
    })),
  };
}

export function parseSkills(body) {
  return asArray(body, ["players", "decompositions", "data", "baseline"]).filter(row => row.dg_id || row.player_name).map(row => ({
    dgId: num(row.dg_id),
    playerName: row.player_name,
    sgTotal: num(row.sg_total ?? row.total),
    sgOtt: num(row.sg_ott ?? row.ott),
    sgApp: num(row.sg_app ?? row.app),
    sgArg: num(row.sg_arg ?? row.arg),
    sgPutt: num(row.sg_putt ?? row.putting),
    drivingDist: num(row.driving_dist),
    drivingAcc: num(row.driving_acc),
    courseFit: num(row.course_fit ?? row.course_fit_adj),
    courseHistory: num(row.course_history ?? row.course_history_adj),
  }));
}

function yearFromDate(value) {
  const match = String(value || "").match(/^(\d{4})-\d{2}-\d{2}/);
  return match ? num(match[1]) : null;
}

function dateOnly(value) {
  const match = String(value || "").match(/^(\d{4}-\d{2}-\d{2})/);
  return match ? match[1] : null;
}

// Schedule rows often have no year field. Prefer an explicit year, then the
// year in start_date (that is the calendar year the backfill queue uses),
// then the season that was requested.
export function parseSchedule(body, seasonYear = null) {
  const requested = num(seasonYear);
  return asArray(body, ["schedule", "events", "data"]).map(row => {
    const namedYear = num(row.calendar_year ?? row.year);
    const dated = yearFromDate(row.start_date);
    return {
      eventId: num(row.event_id),
      name: row.event_name || row.name || null,
      course: row.course || row.course_name || null,
      season: num(row.season) ?? requested,
      calendarYear: namedYear ?? dated ?? num(row.season) ?? requested,
      latitude: num(row.latitude ?? row.lat),
      longitude: num(row.longitude ?? row.lon ?? row.lng),
      startDate: dateOnly(row.start_date),
      endDate: dateOnly(row.end_date),
      winner: row.winner || row.winner_name || null,
    };
  }).filter(row => row.eventId != null);
}

export function interpretSchedule(season, result) {
  if (result?.status === 429) return { rateLimited: true, events: [], note: null };
  if (result?.status === 400) return { rateLimited: false, events: [], note: `get-schedule ${season} is not offered` };
  if (!result?.ok) return { rateLimited: false, events: [], note: `get-schedule ${season} ${result?.status || "failed"}` };
  return { rateLimited: false, events: parseSchedule(result.body, season), note: null };
}

function filledCount(row) {
  if (!row || typeof row !== "object") return 0;
  return Object.values(row).filter(value => value != null && value !== "").length;
}

// Postgres rejects an upsert when one statement contains the same conflict
// key twice. Keep the fuller row, and the later row when they are equal.
// Rows with a null conflict column stay: NULLs do not conflict in the unique index.
export function dedupeByConflict(rows, onConflict) {
  const keys = String(onConflict || "").split(",").map(key => key.trim()).filter(Boolean);
  const chosen = new Map();
  const passthrough = [];
  (rows || []).forEach((row, index) => {
    if (keys.some(key => row?.[key] == null)) {
      passthrough.push({ row, index });
      return;
    }
    const id = keys.map(key => String(row[key])).join("\0");
    const previous = chosen.get(id);
    if (!previous || filledCount(row) >= filledCount(previous.row)) chosen.set(id, { row, index });
  });
  return [...chosen.values(), ...passthrough].sort((a, b) => a.index - b.index).map(entry => entry.row);
}

// Thursday–Sunday from DataGolf's event_completed date. Used only when the
// schedule did not give this year's start date.
export function datesFromCompleted(eventCompleted) {
  const match = String(eventCompleted || "").match(/^(\d{4}-\d{2}-\d{2})/);
  if (!match) return null;
  const end = new Date(`${match[1]}T00:00:00Z`);
  if (Number.isNaN(end.getTime())) return null;
  const start = new Date(end.getTime() - 3 * 86400000);
  return { startDate: start.toISOString().slice(0, 10), endDate: match[1] };
}

// About 2 km. Two pins inside this box are the same place for a weather call.
const SAME_POINT_DEGREES = 0.02;

function locatedRows(locations) {
  return (locations || []).filter(row => row && row.latitude != null && row.longitude != null);
}

function samePoint(a, b) {
  return Math.abs(Number(a.latitude) - Number(b.latitude)) <= SAME_POINT_DEGREES
    && Math.abs(Number(a.longitude) - Number(b.longitude)) <= SAME_POINT_DEGREES;
}

function listNames(rows) {
  return [...new Set(rows.map(row => row.course).filter(Boolean))].join(", ");
}

function courseMiss(course, reason, candidates) {
  return {
    location: null,
    fallback: false,
    note: reason,
    unmatched: { course: course || null, reason, candidates: candidates || null },
  };
}

function borrowedPoint(course, row, note) {
  const fuzzy = courseKey(course) !== courseKey(row.course);
  return {
    location: {
      latitude: row.latitude,
      longitude: row.longitude,
      course: row.course,
      calendar_year: row.calendar_year ?? null,
    },
    fallback: true,
    note: [note, fuzzy ? `matched "${course}"` : null].filter(Boolean).join("; "),
    unmatched: null,
  };
}

function closestCovered(course, covered, year) {
  const scored = covered
    .map(row => ({ row, score: scoreVenueMatch(course, row.course) }))
    .filter(item => item.score > 0);
  if (!scored.length || !scored.every(item => samePoint(item.row, scored[0].row))) {
    return { scored, picked: null };
  }
  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (year == null) return Number(b.row.calendar_year) - Number(a.row.calendar_year);
    const distance = Math.abs(Number(a.row.calendar_year) - Number(year));
    const other = Math.abs(Number(b.row.calendar_year) - Number(year));
    if (distance !== other) return distance - other;
    return Number(b.row.calendar_year) - Number(a.row.calendar_year);
  });
  return { scored, picked: scored[0].row };
}

// An alias supplies a point, or names a course that already has a 2024–2026 point.
// It never supplies that other year's dates.
function fromAliases(course, covered, aliases) {
  const hits = (aliases || []).filter(alias => alias && scoreVenueMatch(course, alias.alias_name) > 0);
  const points = [];
  for (const alias of hits) {
    if (alias.latitude != null && alias.longitude != null) {
      points.push({
        row: {
          latitude: alias.latitude,
          longitude: alias.longitude,
          course: alias.canonical_name || alias.alias_name,
          calendar_year: null,
        },
        note: `coordinates from alias "${alias.alias_name}"`,
      });
      continue;
    }
    const canonical = String(alias.canonical_name || "").trim();
    if (!canonical) continue;
    const found = closestCovered(canonical, covered, null);
    if (!found.picked) continue;
    points.push({
      row: found.picked,
      note: `coordinates from ${found.picked.calendar_year} (${found.picked.course}) via alias "${alias.alias_name}"`,
    });
  }
  if (!points.length) return null;
  if (!points.every(item => samePoint(item.row, points[0].row))) return { ambiguous: true };
  return { point: borrowedPoint(course, points[0].row, points[0].note) };
}

export function chooseCourseLocation({ year, course, locations, aliases }) {
  const rows = locatedRows(locations);
  const exact = rows.find(row => Number(row.calendar_year) === Number(year));
  if (exact) return { location: exact, fallback: false, note: null, unmatched: null };

  const covered = rows.filter(row => SCHEDULE_SEASONS.includes(Number(row.calendar_year)));
  const known = listNames(covered);
  const named = String(course || "").trim();
  if (!named) {
    return courseMiss(null, `no coordinates for ${year} and no course name to match`, known);
  }

  const automatic = closestCovered(named, covered, year);
  if (automatic.picked) {
    return borrowedPoint(named, automatic.picked, `coordinates from ${automatic.picked.calendar_year} (${automatic.picked.course})`);
  }

  const alias = fromAliases(named, covered, aliases);
  if (alias?.point) return alias.point;

  if (automatic.scored.length || alias?.ambiguous) {
    const which = listNames((automatic.scored.length ? automatic.scored : []).map(item => item.row));
    const shown = which || known || "more than one course";
    return courseMiss(named, `no coordinates for ${year}; ${named} matches more than one course (${shown})`, shown);
  }
  if (!covered.length) return courseMiss(named, `no coordinates for ${year}`, null);
  return courseMiss(named, `no coordinates for ${year}; ${named} does not match ${known || "a different course"}`, known);
}

function yearMatchesDate(value, year) {
  const match = String(value || "").match(/^(\d{4})-\d{2}-\d{2}/);
  return !!match && Number(match[1]) === Number(year);
}

export function resolveWeatherPlace({ year, course, startDate, endDate, latitude, longitude, locations, aliases }) {
  const ownStart = startDate || null;
  const ownEnd = endDate || null;
  if (latitude != null && longitude != null) {
    if (!ownStart) {
      return { latitude, longitude, startDate: null, endDate: ownEnd, course: course || null, note: `no start date for ${year}`, giveUp: true, unmatched: null };
    }
    return { latitude, longitude, startDate: ownStart, endDate: ownEnd, course: course || null, note: null, giveUp: false, unmatched: null };
  }

  const choice = chooseCourseLocation({ year, course, locations, aliases });
  if (!choice.location) {
    return {
      latitude: null,
      longitude: null,
      startDate: ownStart,
      endDate: ownEnd,
      course: course || null,
      note: choice.note,
      giveUp: true,
      unmatched: choice.unmatched,
    };
  }
  // A borrowed pin never brings the year those coordinates were measured.
  const locStart = !choice.fallback && yearMatchesDate(choice.location.start_date, year) ? choice.location.start_date : null;
  const locEnd = !choice.fallback && yearMatchesDate(choice.location.end_date, year) ? choice.location.end_date : null;
  const start = ownStart || locStart;
  const end = ownEnd || locEnd;
  const resolvedCourse = course || choice.location.course || null;
  if (!start) {
    return {
      latitude: choice.location.latitude,
      longitude: choice.location.longitude,
      startDate: null,
      endDate: end,
      course: resolvedCourse,
      note: [choice.note, `no start date for ${year}`].filter(Boolean).join("; "),
      giveUp: true,
      unmatched: null,
    };
  }
  return {
    latitude: choice.location.latitude,
    longitude: choice.location.longitude,
    startDate: start,
    endDate: end,
    course: resolvedCourse,
    note: choice.note,
    giveUp: false,
    unmatched: null,
  };
}

export function eventIsLive(tournament, now = new Date()) {
  if (!tournament?.start_date) return false;
  const start = new Date(`${tournament.start_date}T00:00:00`);
  const end = tournament.end_datetime
    ? new Date(tournament.end_datetime)
    : new Date(new Date(`${tournament.end_date || tournament.start_date}T00:00:00`).getTime() + 86400000);
  return now >= start && now <= end;
}

export function hasUpcomingEvent(tournaments, days, now = new Date()) {
  const horizon = now.getTime() + days * 86400000;
  return (tournaments || []).some(tournament => {
    if (eventIsLive(tournament, now)) return true;
    if (!tournament.start_date) return false;
    const start = new Date(`${tournament.start_date}T00:00:00`).getTime();
    return start >= now.getTime() && start <= horizon;
  });
}

export function previousWinnerName(tournament, events) {
  const year = tournament?.start_date ? Number(String(tournament.start_date).slice(0, 4)) : null;
  const eventId = tournament?.datagolf_event_id == null ? null : Number(tournament.datagolf_event_id);
  const named = nameKey(tournament?.name);
  const matches = (events || []).filter(event => {
    if (!event.winner_name) return false;
    const season = Number(event.season || event.calendar_year);
    if (year != null && !(season < year)) return false;
    const sameId = eventId != null && Number(event.datagolf_event_id) === eventId;
    const sameName = named && nameKey(event.name) === named;
    return sameId || sameName;
  });
  matches.sort((a, b) => Number(b.season || b.calendar_year) - Number(a.season || a.calendar_year));
  return matches[0]?.winner_name || null;
}

function mean(values) {
  const nums = values.filter(value => value != null && Number.isFinite(Number(value))).map(Number);
  if (!nums.length) return null;
  return nums.reduce((sum, value) => sum + value, 0) / nums.length;
}

function circularMean(degrees) {
  const nums = degrees.filter(value => value != null && Number.isFinite(Number(value))).map(Number);
  if (!nums.length) return null;
  const sin = nums.reduce((sum, value) => sum + Math.sin(value * Math.PI / 180), 0);
  const cos = nums.reduce((sum, value) => sum + Math.cos(value * Math.PI / 180), 0);
  const deg = Math.atan2(sin, cos) * 180 / Math.PI;
  return (deg + 360) % 360;
}

export function compass(degrees) {
  if (degrees == null || !Number.isFinite(Number(degrees))) return null;
  const names = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];
  const index = Math.round(((Number(degrees) % 360) + 360) % 360 / 45) % 8;
  return names[index];
}

function hourOf(stamp) {
  const match = String(stamp).match(/T(\d{2})/);
  return match ? Number(match[1]) : null;
}

function dayOf(stamp) {
  return String(stamp).slice(0, 10);
}

const WAVES = [
  { wave: "morning", from: 7, to: 11 },
  { wave: "afternoon", from: 12, to: 17 },
];

export function aggregateRoundWeather(hourly, roundDates) {
  const times = hourly?.time || [];
  const out = [];
  for (const round of roundDates || []) {
    for (const band of WAVES) {
      const indexes = [];
      times.forEach((stamp, index) => {
        const hour = hourOf(stamp);
        if (dayOf(stamp) === round.date && hour != null && hour >= band.from && hour <= band.to) indexes.push(index);
      });
      if (!indexes.length) continue;
      const pick = key => indexes.map(index => num(hourly[key]?.[index]));
      out.push({
        round_num: round.roundNum,
        wave: band.wave,
        observed_on: round.date,
        temp_f: mean(pick("temperature_2m")),
        humidity_pct: mean(pick("relative_humidity_2m")),
        precip_in: pick("precipitation").reduce((sum, value) => sum + (value || 0), 0),
        rain_in: pick("rain").reduce((sum, value) => sum + (value || 0), 0),
        wind_mph: mean(pick("wind_speed_10m")),
        gust_mph: Math.max(...pick("wind_gusts_10m").filter(value => value != null), 0) || null,
        wind_dir_deg: circularMean(pick("wind_direction_10m")),
      });
    }
  }
  return out;
}

export function roundDatesFromStart(startDate, roundCount = 4) {
  if (!startDate) return [];
  const start = new Date(`${startDate}T00:00:00Z`);
  if (Number.isNaN(start.getTime())) return [];
  return Array.from({ length: roundCount }, (_, index) => {
    const day = new Date(start.getTime() + index * 86400000);
    return { roundNum: index + 1, date: day.toISOString().slice(0, 10) };
  });
}

export function formatRoundLine(roundNum, waves) {
  if (!waves?.length) return null;
  const windy = [...waves].sort((a, b) => Number(b.wind_mph || 0) - Number(a.wind_mph || 0))[0];
  const rain = waves.some(wave => Number(wave.rain_in || 0) > RAIN_INCHES || Number(wave.precip_in || 0) > RAIN_INCHES);
  const bits = [
    windy.temp_f != null ? `${Math.round(Number(windy.temp_f))}°F` : null,
    windy.wind_mph != null ? `wind ${Math.round(Number(windy.wind_mph))} mph` : null,
    rain ? "rain" : null,
  ].filter(Boolean);
  if (!bits.length) return null;
  return `Rd ${roundNum}: ${bits.join(", ")}`;
}

export function conditionSummary(rows) {
  const scored = (rows || []).filter(row => row.score_to_par != null && row.wind_mph != null);
  const lines = [];
  const windy = scored.filter(row => row.wind_mph >= WIND_MPH);
  const calm = scored.filter(row => row.wind_mph < WIND_MPH);
  if (windy.length >= MIN_CONDITION_ROUNDS && calm.length >= MIN_CONDITION_ROUNDS) {
    const diff = mean(windy.map(row => row.score_to_par)) - mean(calm.map(row => row.score_to_par));
    if (diff >= 0.4) lines.push(`Wind: about ${diff.toFixed(1)} strokes worse per round at ${WIND_MPH}+ mph (${windy.length} rounds).`);
    else if (diff <= -0.4) lines.push(`Wind: about ${Math.abs(diff).toFixed(1)} strokes better per round at ${WIND_MPH}+ mph (${windy.length} rounds).`);
    else lines.push(`Wind: about the same when it blows ${WIND_MPH}+ mph (${windy.length} rounds).`);
  }
  const wet = scored.filter(row => Number(row.rain_in || 0) > RAIN_INCHES);
  const dry = scored.filter(row => Number(row.rain_in || 0) <= RAIN_INCHES);
  if (wet.length >= MIN_CONDITION_ROUNDS && dry.length >= MIN_CONDITION_ROUNDS) {
    const diff = mean(wet.map(row => row.score_to_par)) - mean(dry.map(row => row.score_to_par));
    if (diff >= 0.4) lines.push(`Rain: about ${diff.toFixed(1)} strokes worse per round in the rain (${wet.length} rounds).`);
    else if (diff <= -0.4) lines.push(`Rain: about ${Math.abs(diff).toFixed(1)} strokes better per round in the rain (${wet.length} rounds).`);
    else lines.push(`Rain: about the same in the rain (${wet.length} rounds).`);
  }
  return lines;
}

export function formatOdds(row) {
  if (!row) return null;
  const bit = (label, value, digits) => (value == null ? null : `${label} ${(Number(value) * 100).toFixed(digits)}%`);
  const parts = [bit("Win", row.win_pct, 1), bit("Top 10", row.top10_pct, 0), bit("Make cut", row.make_cut_pct, 0)].filter(Boolean);
  return parts.length ? parts.join(" · ") : null;
}

export function formatSkill(row) {
  if (!row) return null;
  const bit = (label, value) => (value == null ? null : `${label} ${Number(value) > 0 ? "+" : ""}${Number(value).toFixed(2)}`);
  const parts = [
    bit("Total", row.sg_total),
    bit("Tee", row.sg_ott),
    bit("Approach", row.sg_app),
    bit("Short game", row.sg_arg),
    bit("Putt", row.sg_putt),
  ].filter(Boolean);
  return parts.length ? parts.join(" · ") : null;
}

function eventSortKey(event) {
  return String(event?.start_date || event?.calendar_year || "");
}

export function buildGolferCard({ course, eventId, year, results, rounds, events, predictions, weather, skill }) {
  const byId = new Map((events || []).map(event => [String(event.id), event]));
  const playerRounds = rounds || [];
  const appearances = (results || []).map(result => ({ result, event: byId.get(String(result.event_id)) })).filter(row => row.event);

  const courseHistory = appearances
    .filter(row => coursesMatch(row.event.course, course))
    .sort((a, b) => eventSortKey(b.event).localeCompare(eventSortKey(a.event)))
    .slice(0, 5)
    .map(row => {
      const lines = [];
      for (let roundNum = 1; roundNum <= 4; roundNum += 1) {
        const waves = (weather || []).filter(item => String(item.event_id) === String(row.event.id) && Number(item.round_num) === roundNum);
        const line = formatRoundLine(roundNum, waves);
        if (line) lines.push(line);
      }
      return {
        title: `${row.event.name} ${row.event.calendar_year || row.event.season || ""}`.trim(),
        finish: row.result.fin_text || (row.result.finish_position ? String(row.result.finish_position) : "—"),
        lines,
      };
    });

  const recent = appearances
    .filter(row => {
      if (eventId != null && Number(row.event.datagolf_event_id) === Number(eventId) && Number(row.event.calendar_year) === Number(year)) return false;
      return true;
    })
    .sort((a, b) => eventSortKey(b.event).localeCompare(eventSortKey(a.event)))
    .slice(0, RECENT_FORM_LIMIT)
    .map(row => ({
      title: `${row.event.name} ${row.event.calendar_year || ""}`.trim(),
      finish: row.result.fin_text || (row.result.finish_position ? String(row.result.finish_position) : "—"),
    }));

  const odds = (predictions || []).find(row => {
    const event = byId.get(String(row.event_id));
    if (!event) return false;
    return Number(event.datagolf_event_id) === Number(eventId) && Number(event.calendar_year) === Number(year);
  }) || null;

  const summaryRows = playerRounds.map(round => {
    const waves = (weather || []).filter(item => String(item.event_id) === String(round.event_id) && Number(item.round_num) === Number(round.round_num));
    if (!waves.length) return null;
    const windy = [...waves].sort((a, b) => Number(b.wind_mph || 0) - Number(a.wind_mph || 0))[0];
    const rain = waves.reduce((sum, wave) => sum + Number(wave.rain_in || 0), 0);
    const scoreToPar = round.score_to_par != null ? Number(round.score_to_par) : null;
    return { score_to_par: scoreToPar, wind_mph: num(windy.wind_mph), rain_in: rain };
  }).filter(Boolean);

  return {
    courseHistory,
    recent,
    oddsText: formatOdds(odds),
    skillText: formatSkill(skill),
    conditionLines: conditionSummary(summaryRows),
  };
}
