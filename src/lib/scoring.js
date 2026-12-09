// ============================================================
// scoring.js
// ------------------------------------------------------------
// All the "math" behind the two pools lives here, separated
// from the screens (components) that display it. None of these
// functions talk to Supabase or React — they just take plain
// data in and return plain data out ("pure functions"). That
// makes each one easy to test on its own (see scoring.test.js)
// and easy to trust: if the tests pass, the math is right,
// no matter how the screens around it change.
// ============================================================

// ------------------------------------------------------------
// tournamentEnd
// ------------------------------------------------------------
// Figures out the exact moment a tournament is "over," so the
// app can tell whether a tournament is currently in progress.
//
// Most tournaments only store a start_date and end_date (just a
// calendar day, no time-of-day). Golf tournaments typically wrap
// up Sunday evening, so we treat "end_date" as meaning "over at
// the start of the NEXT day" — i.e. we add one full day to it.
// If a more precise end_datetime is set (exact end time), we use
// that instead since it's more accurate.
export function tournamentEnd(t) {
  if (t.end_datetime) return new Date(t.end_datetime);
  const d = new Date(t.end_date + 'T00:00:00');
  d.setDate(d.getDate() + 1);
  return d;
}

// ------------------------------------------------------------
// Mookie's Pool scoring methods
// ------------------------------------------------------------
// In Mookie's Pool, every golfer a member picks has a "world
// ranking" (OWGR = Official World Golf Ranking). Picking a
// highly-ranked (famous, likely-to-do-well) golfer is the "easy"
// choice, so their finish position gets a PENALTY added to it.
// Picking a lower-ranked (underdog) golfer is the "risky" choice,
// so their finish position gets a BONUS (a point reduction)
// instead. This keeps the pool fair — you can't just pick all the
// best golfers and win automatically.
//
// "Net Points" = finish_position + weighting
// Lower net points is better (like real golf scoring), so a
// bonus is a NEGATIVE weighting number and a penalty is POSITIVE.
//
// There are two different weighting scales a tournament can use
// (Kyle picks which one applies per tournament/week in Supabase,
// via the tournaments.contest_scoring_method column):

// "original" — the scale the pool has always used.
//   OWGR rank 1-15   -> +5 pts (penalty, easy pick)
//   OWGR rank 16-30  -> +3 pts
//   OWGR rank 31-45  ->  0 pts (neutral)
//   OWGR rank 46-60  -> -3 pts (bonus, riskier pick)
//   OWGR rank 61+    -> -5 pts
//   No rank (amateur/unranked) -> 0 pts
export function getContestWeightingOriginal(owgrRank) {
  if (!owgrRank) return 0;
  if (owgrRank <= 15) return 5;
  if (owgrRank <= 30) return 3;
  if (owgrRank <= 45) return 0;
  if (owgrRank <= 60) return -3;
  return -5;
}

// "standard_bet" — a wider point spread, for weeks Kyle wants
// picks to matter more.
//   OWGR rank 1-10   -> +7 pts
//   OWGR rank 11-20  -> +5 pts
//   OWGR rank 21-30  -> +3 pts
//   OWGR rank 31-40  ->  0 pts (neutral)
//   OWGR rank 41-50  -> -3 pts
//   OWGR rank 51-60  -> -5 pts
//   OWGR rank 61+    -> -7 pts
//   No rank (amateur/unranked) -> 0 pts
export function getContestWeightingStandardBet(owgrRank) {
  if (!owgrRank) return 0;
  if (owgrRank <= 10) return 7;
  if (owgrRank <= 20) return 5;
  if (owgrRank <= 30) return 3;
  if (owgrRank <= 40) return 0;
  if (owgrRank <= 50) return -3;
  if (owgrRank <= 60) return -5;
  return -7;
}

// getContestWeighting: picks the right scale above based on the
// tournament's scoring method, and falls back to "original" if
// the method is missing or unrecognized. This fallback matters:
// it means every tournament that existed before this feature was
// added keeps scoring exactly the way it always has, with zero
// manual cleanup required.
export function getContestWeighting(owgrRank, scoringMethod) {
  if (scoringMethod === "standard_bet") return getContestWeightingStandardBet(owgrRank);
  return getContestWeightingOriginal(owgrRank);
}

// ------------------------------------------------------------
// enrichContestPicks
// ------------------------------------------------------------
// Takes a member's raw picks (just golfer names) and combines
// them with the live tournament leaderboard (the `field` array,
// kept up to date by Supabase Edge Functions) to calculate each
// pick's current score.
//
// Returns the same picks, but each one now also has:
//   owgr      — the golfer's world ranking
//   weighting — the point adjustment from getContestWeighting above
//   position  — current leaderboard position (0 = hasn't posted a score yet)
//   netPoints — position + weighting (0 if they haven't posted yet)
export function enrichContestPicks(picks, field, scoringMethod) {
  return picks.map(pick => {
    // A golfer can appear under two slightly different name formats
    // depending on the data source, so we check both before giving up.
    const livePlayer = field.find(f =>
      f.datagolf_name === pick.datagolf_name ||
      f.player_name   === pick.golfer_name
    );
    const owgr      = livePlayer?.owgr_rank || null;
    const weighting = getContestWeighting(owgr, scoringMethod);
    // current_position is filled by the scheduled get-live-positions job.
    // The screen re-reads the stored row; it does not call DataGolf.
    const position  = livePlayer?.current_position || 0;
    const netPoints = position > 0 ? position + weighting : 0;
    return { ...pick, owgr, weighting, position, netPoints };
  });
}

// ------------------------------------------------------------
// computeMemberStandings
// ------------------------------------------------------------
// For one tournament, works out where every Mookie's Pool member
// currently stands. Each member picks 5 golfers, but only their
// BEST 4 scores count (their worst pick is dropped) — this is
// standard for this kind of pool and rewards having a couple of
// stand-out picks rather than requiring all 5 to do well.
//
// Returns an array, one entry per member who has submitted picks:
//   { member, enrichedPicks, best4, total }
//     enrichedPicks — all 5 picks with live scoring attached
//     best4         — the 4 lowest-net-points picks (their best 4)
//     total         — best4's net points added together (lower = better)
//
// The array is sorted so the member currently in 1st place is
// first. Members who haven't posted any live scores yet (total
// is still 0, meaning nobody's tee time has started) are pushed
// to the bottom rather than sorted as if they were tied for 1st.
export function computeMemberStandings(contestMembers, contestPicks, field, tournamentId, scoringMethod) {
  const standings = contestMembers
    .map(member => {
      const memberPicks = contestPicks.filter(
        p => p.member_id === member.id && p.tournament_id === tournamentId
      );
      const enrichedPicks = enrichContestPicks(memberPicks, field, scoringMethod);

      // Only picks where the golfer has actually posted a live
      // position count toward "best 4" — otherwise a golfer who
      // hasn't teed off yet (netPoints defaults to 0) would look
      // like a hole-in-one every time, which isn't real.
      const best4 = enrichedPicks
        .filter(p => p.position > 0)
        .sort((a, b) => a.netPoints - b.netPoints)
        .slice(0, 4);

      const total = best4.reduce((sum, p) => sum + p.netPoints, 0);
      return { member, enrichedPicks, best4, total };
    })
    // Skip members who haven't submitted any picks for this tournament at all.
    .filter(s => s.enrichedPicks.length > 0);

  standings.sort((a, b) => {
    if (a.total > 0 && b.total > 0) return a.total - b.total; // both scoring: lower total wins
    if (a.total > 0) return -1;                                // a has a score, b doesn't: a ranks higher
    if (b.total > 0) return 1;                                 // b has a score, a doesn't: b ranks higher
    return 0;                                                  // neither has posted yet: leave order as-is
  });

  return standings;
}

// ------------------------------------------------------------
// computeSeasonTotals
// ------------------------------------------------------------
// For the MAIN pool (not Mookie's Pool), adds up how much each
// bagger has won across every week of the season so far.
//
// Returns:
//   totals — a plain object mapping { baggerName: totalEarnings }
//   sorted — the same data as an array of [name, total] pairs,
//            ordered highest total first (ready to render as a
//            leaderboard)
//
// Each pick is shaped like a Supabase row joined to profiles:
//   { profiles: { name }, earnings, tournaments: { counts } }
// A pick whose event has counts === false is left out.
export function computeSeasonTotals(baggers, picks) {
  const totals = {};
  baggers.forEach(b => { totals[b.name] = 0; });
  picks.forEach(p => {
    // An event the commissioner turned off does not add to the season.
    if (p.counts === false || p.tournaments?.counts === false) return;
    const name = p.profiles?.name;
    if (name && Object.prototype.hasOwnProperty.call(totals, name)) {
      totals[name] += Number(p.earnings || 0);
    }
  });

  const sorted = Object.entries(totals).sort((a, b) => b[1] - a[1]);

  return { totals, sorted };
}
