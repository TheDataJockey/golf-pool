// ============================================================
// format.js
// ------------------------------------------------------------
// Small helper functions for turning plain numbers into
// nicely-formatted dollar strings for display in the UI.
//
// Nothing in this file talks to Supabase or React — these are
// "pure functions": given the same input, they always return
// the same output, and they don't change anything outside
// themselves. That makes them easy to test (see format.test.js)
// and safe to reuse anywhere in the app.
// ============================================================

// fmt: compact dollar display, used for things like leaderboard
// totals where space is tight.
//   1500000  -> "$1.50M"
//   2500     -> "$3K"      (rounded to the nearest thousand)
//   750      -> "$750"
//
// This function uses a "ternary chain" (a series of
// `condition ? valueIfTrue : valueIfFalse` checks strung
// together). Read it top to bottom like an if/else-if/else:
// the first condition that matches wins.
export const fmt = (n) =>
  n >= 1000000 ? `$${(n / 1000000).toFixed(2)}M`
  : n >= 1000  ? `$${(n / 1000).toFixed(0)}K`
  : `$${n.toLocaleString()}`;

// fmtFull: full, uncompressed dollar display with cents.
//   1234567.5 -> "$1,234,567.50"
// Used where precision matters more than compactness (e.g. a
// single tournament's purse, or an admin panel showing exact
// numbers instead of rounded ones).
export const fmtFull = (n) =>
  `$${Number(n).toLocaleString("en-US", { minimumFractionDigits: 2 })}`;
