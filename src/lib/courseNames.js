// Course-name comparison for weather coordinates.
//
// A historical round often uses a shorter or older spelling than the
// 2024–2026 schedule ("Augusta National GC" vs "Augusta National Golf Club",
// "Bay Hill Club & Lodge" vs "Arnold Palmer's Bay Hill Club & Lodge").
// This treats those as the same venue. It does not treat a different course
// at the same event as a match: Oakmont is not Pinehurst, the South course
// is not the North course, and Royal Birkdale is not Royal Troon.

const STOP = new Set([
  "the", "a", "an", "and", "at", "of", "by", "presented",
  "golf", "club", "course", "country", "resort", "spa", "lodge", "links", "park", "state",
  "no", "number", "gc", "cc", "gl",
]);

// A single one of these words is not a venue. "Champion" must not attach
// itself to every club that has a champion course.
const GENERIC = new Set([
  "north", "south", "east", "west", "champion", "stadium", "plantation", "seaside",
  "ocean", "oak", "old", "new", "blue", "red", "black", "hill", "national", "royal",
  "valley", "mountain", "trace",
]);

function stripMarks(value) {
  return String(value || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "");
}

function normalizeText(value) {
  let text = stripMarks(value).toLowerCase();
  text = text.replace(/\bg\s*&\s*cc\b/g, " golf and country club ");
  text = text.replace(/&/g, " and ");
  text = text.replace(/['’]s\b/g, "");
  text = text.replace(/['’]/g, "");
  text = text.replace(/\bg\.?\s*c\.?\b/g, " golf club ");
  text = text.replace(/\bc\.?\s*c\.?\b/g, " country club ");
  text = text.replace(/\bg\.?\s*l\.?\b/g, " golf links ");
  text = text.replace(/\bmt\b/g, " mountain ");
  text = text.replace(/\s*-\s*(?:(?:pga|lpga|us)\s+)?(?:championship|open|classic|invitational|cup)\b.*$/g, " ");
  text = text.replace(/[^a-z0-9]+/g, " ");
  return text.replace(/\s+/g, " ").trim();
}

function tokenOf(word) {
  if (!word || STOP.has(word)) return null;
  const one = word.length > 4 && word.endsWith("s") && !word.endsWith("ss") ? word.slice(0, -1) : word;
  if (!one || STOP.has(one)) return null;
  return one;
}

function tokensOf(value) {
  return normalizeText(value).split(" ").map(tokenOf).filter(Boolean);
}

// "Augusta National - Augusta, GA" drops the city. "Innisbrook - Copperhead Course" keeps both.
function withoutCity(component) {
  const bits = String(component || "").split(/\s+-\s+/);
  if (bits.length < 2) return component;
  const rest = bits.slice(1).join(" - ");
  if (rest.includes(",")) return bits[0];
  return component;
}

function componentsOf(value) {
  return String(value || "")
    .split(";")
    .map(part => withoutCity(part).trim())
    .filter(Boolean)
    .map(part => ({
      key: normalizeText(part.replace(/\(.*?\)/g, " ")),
      tokens: tokensOf(part),
    }));
}

function componentScore(left, right) {
  const A = left.tokens;
  const B = right.tokens;
  if (A.length && B.length) {
    const aInB = A.every(token => B.includes(token));
    const bInA = B.every(token => A.includes(token));
    if (aInB || bInA) {
      const smaller = A.length <= B.length ? A : B;
      const distinctive = smaller.filter(token => !GENERIC.has(token) && !/^\d+$/.test(token));
      const enough = smaller.length >= 2 ? distinctive.length > 0 : distinctive.length === 1 && distinctive[0].length >= 6;
      if (enough) return A.length === B.length && aInB ? 80 : 60;
    }
  }
  // "The Country Club" has no distinctive words. Match that spelling only
  // to itself. Do not ignore a parenthetical that separates No. 2 from No. 4.
  if (!A.length && !B.length && left.key && left.key === right.key) return 50;
  return 0;
}

// Higher means a closer spelling. 0 means these are not the same venue.
export function scoreVenueMatch(a, b) {
  const left = componentsOf(a);
  const right = componentsOf(b);
  if (!left.length || !right.length) return 0;
  let best = 0;
  for (const part of left) {
    for (const other of right) best = Math.max(best, componentScore(part, other));
  }
  return best;
}

export function venuesMatch(a, b) {
  return scoreVenueMatch(a, b) > 0;
}
