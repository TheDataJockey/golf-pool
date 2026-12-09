// Turns a season spreadsheet into standings and picks.
// See docs/datagolf-ship.md for the column list.

const REQUIRED = ["season_year", "pool_slug", "member_name"];

export function parseCsv(text) {
  const rows = [];
  let row = [];
  let cell = "";
  let quoted = false;
  const src = String(text || "").replace(/^\uFEFF/, "");
  for (let i = 0; i < src.length; i += 1) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"') {
        if (src[i + 1] === '"') { cell += '"'; i += 1; }
        else quoted = false;
      } else cell += ch;
      continue;
    }
    if (ch === '"') { quoted = true; continue; }
    if (ch === ",") { row.push(cell.trim()); cell = ""; continue; }
    if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && src[i + 1] === "\n") i += 1;
      row.push(cell.trim());
      if (row.some(value => value !== "")) rows.push(row);
      row = [];
      cell = "";
      continue;
    }
    cell += ch;
  }
  row.push(cell.trim());
  if (row.some(value => value !== "")) rows.push(row);
  if (!rows.length) return [];
  const header = rows[0].map(value => value.toLowerCase());
  return rows.slice(1).map(values => {
    const record = {};
    header.forEach((key, index) => { record[key] = values[index] ?? ""; });
    return record;
  });
}

function integer(value) {
  if (value == null || value === "") return null;
  const n = Number(String(value).replace(/[$,]/g, ""));
  return Number.isFinite(n) ? Math.trunc(n) : null;
}

function money(value) {
  if (value == null || value === "") return null;
  const n = Number(String(value).replace(/[$,]/g, ""));
  return Number.isFinite(n) ? n : null;
}

export function buildSeasonImport(records) {
  if (!records.length) throw new Error("The CSV has no data rows.");
  for (const column of REQUIRED) {
    if (!Object.prototype.hasOwnProperty.call(records[0], column)) {
      throw new Error(`Missing column ${column}.`);
    }
  }
  const groups = new Map();
  for (const record of records) {
    const seasonYear = integer(record.season_year);
    const poolSlug = (record.pool_slug || "").trim();
    const memberName = (record.member_name || "").trim();
    if (!seasonYear || !poolSlug || !memberName) {
      throw new Error("Each row needs season_year, pool_slug, and member_name.");
    }
    const key = `${seasonYear}:${poolSlug}`;
    if (!groups.has(key)) {
      groups.set(key, { seasonYear, poolSlug, label: String(seasonYear), members: new Map() });
    }
    const group = groups.get(key);
    if (!group.members.has(memberName)) {
      group.members.set(memberName, { displayName: memberName, picks: [], totalOverride: null, placeOverride: null });
    }
    const member = group.members.get(memberName);
    const golfer = (record.golfer_name || "").trim();
    if (!golfer) {
      if (record.total_earnings != null && record.total_earnings !== "") member.totalOverride = money(record.total_earnings);
      if (record.place != null && record.place !== "") member.placeOverride = integer(record.place);
      continue;
    }
    member.picks.push({
      displayName: memberName,
      weekNumber: integer(record.week_number),
      tournamentName: (record.tournament_name || "").trim() || "Event",
      golferName: golfer,
      finishPosition: integer(record.finish_position),
      earnings: money(record.earnings) ?? 0,
    });
  }

  return [...groups.values()].map(group => {
    const members = [...group.members.values()].map(member => {
      const summed = member.picks.reduce((sum, pick) => sum + Number(pick.earnings || 0), 0);
      return {
        displayName: member.displayName,
        totalEarnings: member.totalOverride != null ? member.totalOverride : summed,
        placeOverride: member.placeOverride,
        picks: member.picks,
      };
    });
    const ranked = [...members].sort((a, b) => b.totalEarnings - a.totalEarnings || a.displayName.localeCompare(b.displayName));
    let place = 0;
    let lastTotal = null;
    let seen = 0;
    for (const member of ranked) {
      seen += 1;
      if (member.placeOverride != null) {
        member.place = member.placeOverride;
      } else if (lastTotal == null || member.totalEarnings !== lastTotal) {
        place = seen;
        member.place = place;
        lastTotal = member.totalEarnings;
      } else {
        member.place = place;
      }
    }
    return {
      seasonYear: group.seasonYear,
      poolSlug: group.poolSlug,
      label: group.label,
      standings: ranked.map(member => ({
        displayName: member.displayName,
        place: member.place,
        totalEarnings: member.totalEarnings,
        eventsPicked: member.picks.length,
      })),
      picks: ranked.flatMap(member => member.picks),
    };
  });
}
