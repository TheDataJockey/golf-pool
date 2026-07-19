// ============================================================
// MookiesPool.jsx — the "Mookie's Pool" tab (the contest)
// ------------------------------------------------------------
// The secondary pool: each member picks 5 golfers, and their
// best 4 scores count. Score = finish position + an OWGR-based
// weighting (see lib/scoring.js) — lower total wins, like golf.
//
// Sections on this page:
//   1. Pool header + weighting reference card, with a toggle any
//      member can use to switch which scoring method is active
//      for the current tournament (this is a group decision, so
//      it's not admin-gated — anyone in the pool can change it)
//   2. Current Standings — everyone's live rank, gated until
//      YOU have submitted your own 5 picks
//   3. Detailed Tracker — same data, broken out pick-by-pick
//   4. My Picks — where you actually choose your 5 golfers
//   5. Tiebreaker modal — pops up after staging 5 picks
//
// All three standings-related sections read from the SAME
// computeMemberStandings() helper (lib/scoring.js) so they can
// never disagree with each other.
// ============================================================
import { useState, useEffect } from "react";
import { BORDER, BILLS_RED, BILLS_WHITE } from "../../lib/constants.js";
import { tournamentEnd, getContestWeighting, computeMemberStandings } from "../../lib/scoring.js";
import TiebreakerModal from "../TiebreakerModal.jsx";

// Props:
//   tournaments, contestMembers, contestPicks, field — full data lists
//   session   — the current Supabase auth session (used to find "myMember")
//   supabase  — the shared Supabase client
//   fetchData — re-fetches all app data
//   refreshLivePositions — refreshes weekly_field.current_position from
//                          the live leaderboard (polled every 60s below)
//   m         — true when viewing on a mobile-sized screen
export default function MookiesPool({ tournaments, contestMembers, contestPicks, field, session, supabase, fetchData, refreshLivePositions, m }) {
  // Golfers picked but not yet submitted to Supabase
  const [contestPickStaging, setContestPickStaging] = useState([]);
  // Search box text for the "My Picks" golfer selector — kept separate
  // from My Pick's own search box (a different page) so typing in one
  // never affects the other.
  const [contestSearchPick, setContestSearchPick] = useState("");
  // Tiebreaker modal state
  const [showTiebreakerModal, setShowTiebreakerModal] = useState(false);
  const [tiebreakerValue,     setTiebreakerValue]     = useState("");
  const [pendingContestPicks, setPendingContestPicks] = useState([]);
  const [tiebreakerTournament,setTiebreakerTournament]= useState(null);
  // Whether a scoring-method change is currently being saved
  const [savingScoring, setSavingScoring] = useState(false);

  // While this page is open, refresh live leaderboard positions and
  // pool data immediately, then every 60 seconds. React automatically
  // runs the returned cleanup function (clearing the interval) when
  // this component unmounts — i.e. as soon as the user navigates away
  // from this tab — so there's no risk of it polling forever in the
  // background.
  useEffect(() => {
    refreshLivePositions();
    fetchData();
    const interval = setInterval(() => {
      refreshLivePositions();
      fetchData();
    }, 60000);
    return () => clearInterval(interval);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Find the tournament that's either currently in progress, or whose
  // picking window is currently open. Computed once here and reused
  // by every section below (they all need the exact same answer).
  const activeTournament = tournaments.find(t => {
    const s = new Date(t.start_date + 'T00:00:00');
    const e = tournamentEnd(t);
    return new Date() >= s && new Date() <= e;
  }) || tournaments.find(t => {
    if (!t.start_date || !t.pick_deadline) return false;
    const s        = new Date(t.start_date + 'T00:00:00');
    const deadline = new Date(t.pick_deadline);
    const monday   = new Date(s); monday.setDate(s.getDate() - 3); monday.setHours(11, 0, 0, 0);
    return new Date() >= monday && new Date() < deadline;
  });

  // Which of the two scoring methods applies this week (see lib/scoring.js).
  const scoringMethod = activeTournament?.contest_scoring_method || "original";

  // The contest_members row for whoever is logged in right now, found
  // by matching their auth email — used to gate standings until they've
  // submitted picks, and to know whose picks "My Picks" is managing.
  const myMember = contestMembers.find(cm => cm.email?.toLowerCase() === session?.user?.email?.toLowerCase());

  const myPicksThisWeek = activeTournament
    ? contestPicks.filter(p => p.member_id === myMember?.id && p.tournament_id === activeTournament.id)
    : [];
  const hasSubmittedAllPicks = myPicksThisWeek.length >= 5;

  // The reference card's point tiers change depending on which
  // scoring method is active — this mirrors lib/scoring.js exactly.
  const weightingTiers = scoringMethod === "standard_bet"
    ? [
        { label:"Top 10",     value:"+7 pts", color:"#ef4444" },
        { label:"Rank 11-20", value:"+5 pts", color:"#f97316" },
        { label:"Rank 21-30", value:"+3 pts", color:"#eab308" },
        { label:"Rank 31-40", value:"0 pts",  color:"#64748b" },
        { label:"Rank 41-50", value:"-3 pts", color:"#22c55e" },
        { label:"Rank 51-60", value:"-5 pts", color:"#4a90d9" },
        { label:"Rank 60+",   value:"-7 pts", color:"#4a90d9" },
      ]
    : [
        { label:"Top 15",     value:"+5 pts", color:"#ef4444" },
        { label:"Rank 16-30", value:"+3 pts", color:"#f97316" },
        { label:"Rank 31-45", value:"0 pts",  color:"#64748b" },
        { label:"Rank 46-60", value:"-3 pts", color:"#22c55e" },
        { label:"Rank 60+",   value:"-5 pts", color:"#4a90d9" },
      ];

  // Switches this tournament's scoring method by writing straight to the
  // tournaments row, then re-fetches so every screen (including any admin
  // panel showing this tournament) picks up the new value. Any member can
  // do this — it's a shared pool setting, not an admin-only control.
  async function handleSetScoringMethod(method) {
    if (!activeTournament || method === scoringMethod) return;
    setSavingScoring(true);
    // Chaining .select() makes Supabase hand back the row(s) it actually
    // changed. Without it, Supabase reports "success" even if a security
    // rule silently blocked the write and changed zero rows — chasing
    // .select() is what lets us tell a real save from a silent no-op.
    const { data, error } = await supabase.from("tournaments")
      .update({ contest_scoring_method: method })
      .eq("id", activeTournament.id)
      .select();
    if (error) {
      // Most likely cause: the contest_scoring_method column doesn't exist
      // in Supabase yet — see README.md for the one-time ALTER TABLE to run.
      alert("Couldn't update scoring method: " + error.message);
    } else if (!data || data.length === 0) {
      // The write "succeeded" but changed nothing — almost always a Row
      // Level Security policy silently blocking UPDATE on this table for
      // the logged-in user's role. See README.md for the policy to add.
      alert("The scoring method didn't save — Supabase silently blocked the update (likely a Row Level Security policy). See README.md for the fix.");
    } else {
      await fetchData();
    }
    setSavingScoring(false);
  }

  // Downloads a CSV of the full standings — one row per golfer pick per
  // contestant — for record-keeping outside the app.
  function handleExportStandings() {
    if (!activeTournament) return;
    const standings = computeMemberStandings(contestMembers, contestPicks, field, activeTournament.id, scoringMethod);
    const headers = ["Rank", "Contestant", "Tiebreaker", "Golfer", "OWGR Rank", "Weighting", "Position", "Net Points", "Counts Toward Best 4"];
    const rows = [];
    standings.forEach((s, i) => {
      const sortedPicks = [...s.enrichedPicks].sort((a, b) => {
        if (a.netPoints && b.netPoints) return a.netPoints - b.netPoints;
        return (a.owgr || 999) - (b.owgr || 999);
      });
      sortedPicks.forEach(g => {
        const counts   = s.best4.some(b => b.golfer_name === g.golfer_name);
        const position = g.position === 80 ? "CUT" : g.position > 0 ? g.position : "—";
        const tiebreaker = s.enrichedPicks[0]?.tiebreaker !== undefined && s.enrichedPicks[0]?.tiebreaker !== null
          ? (s.enrichedPicks[0].tiebreaker > 0 ? `+${s.enrichedPicks[0].tiebreaker}` : String(s.enrichedPicks[0].tiebreaker))
          : "";
        rows.push([
          i + 1, s.member.name, tiebreaker, g.golfer_name,
          g.owgr ? `#${g.owgr}` : "—",
          g.weighting > 0 ? `+${g.weighting}` : g.weighting,
          position,
          g.position > 0 ? g.netPoints : "—",
          counts ? "Yes" : "No",
        ].map(v => `"${String(v).replace(/"/g, '""')}"`).join(","));
      });
      rows.push(""); // blank separator row between contestants, for readability in Excel
    });
    const csv      = [headers.join(","), ...rows].join("\n");
    const blob     = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url      = URL.createObjectURL(blob);
    const link     = document.createElement("a");
    const filename = `${activeTournament.name}_contest_standings_${new Date().toISOString().split("T")[0]}.csv`;
    link.setAttribute("href", url);
    link.setAttribute("download", filename);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }

  // Saves all 5 staged picks (with the tiebreaker attached to each row)
  // once the user confirms the tiebreaker modal.
  async function handleTiebreakerSubmit() {
    if (!myMember) return;
    for (const pick of pendingContestPicks) {
      await supabase.from("contest_picks").insert({
        member_id:     myMember.id,
        tournament_id: tiebreakerTournament.id,
        golfer_name:   pick.golfer_name,
        datagolf_name: pick.datagolf_name,
        tiebreaker:    Number(tiebreakerValue),
      });
    }
    setContestPickStaging([]);
    setShowTiebreakerModal(false);
    setTiebreakerValue("");
    setPendingContestPicks([]);
    await fetchData();
  }

  const memberStandings = activeTournament
    ? computeMemberStandings(contestMembers, contestPicks, field, activeTournament.id, scoringMethod)
    : [];

  return (
    <div style={{ display:"flex", flexDirection:"column", gap:16 }}>

      {/* Pool header */}
      <div style={{ background:"rgba(198,12,48,0.08)", border:"1px solid rgba(198,12,48,0.25)", borderRadius:16, padding: m ? "16px" : "20px 28px" }}>
        <div style={{ fontFamily:"'Playfair Display', serif", fontSize: m ? 18 : 24, color:BILLS_WHITE, marginBottom:4 }}>🏆 Mookie's Pool</div>
        <div style={{ fontSize:13, color:"#64748b" }}>Pick 5 golfers — best 4 scores count. Lowest net points wins.</div>
      </div>

      {/* Weighting reference — reflects whichever scoring method is
          active for the current tournament. The toggle here is how
          anyone in the pool switches it — not admin-only, since it's
          a shared decision for the group, not a moderation action. */}
      <div style={{ background:"rgba(0,51,141,0.08)", border:`1px solid ${BORDER}`, borderRadius:14, padding:"14px 20px" }}>
        <div style={{ display:"flex", alignItems:"center", justifyContent:"space-between", flexWrap:"wrap", gap:10, marginBottom:10 }}>
          <div style={{ fontSize:11, color:BILLS_RED, letterSpacing:"0.1em", fontWeight:600 }}>
            WEIGHTING SYSTEM
          </div>
          {activeTournament && (
            <div style={{ display:"flex", alignItems:"center", gap:8 }}>
              <div style={{ display:"flex", background:"rgba(255,255,255,0.04)", border:`1px solid ${BORDER}`, borderRadius:20, padding:2 }}>
                {[
                  { id:"original",     label:"Original" },
                  { id:"standard_bet", label:"Standard Bet" },
                ].map(opt => (
                  <button key={opt.id}
                    disabled={savingScoring}
                    onClick={() => handleSetScoringMethod(opt.id)}
                    style={{ background: scoringMethod === opt.id ? BILLS_RED : "transparent", border:"none", borderRadius:18, padding:"4px 12px", color: scoringMethod === opt.id ? BILLS_WHITE : "#64748b", fontSize:11, fontWeight: scoringMethod === opt.id ? 700 : 400, cursor: savingScoring ? "default" : "pointer", fontFamily:"'DM Sans', sans-serif" }}>
                    {opt.label}
                  </button>
                ))}
              </div>
              {savingScoring && <span style={{ fontSize:11, color:"#f59e0b" }}>Saving...</span>}
            </div>
          )}
        </div>
        <div style={{ display:"flex", gap:12, flexWrap:"wrap" }}>
          {[...weightingTiers, { label:"Missed Cut", value:"80 + weight", color:BILLS_RED }].map(w => (
            <div key={w.label} style={{ background:"rgba(255,255,255,0.04)", border:`1px solid ${BORDER}`, borderRadius:8, padding:"6px 12px", display:"flex", gap:8, alignItems:"center" }}>
              <span style={{ fontSize:11, color:"#94a3b8" }}>{w.label}</span>
              <span style={{ fontSize:12, color:w.color, fontWeight:700, fontFamily:"'DM Mono', monospace" }}>{w.value}</span>
            </div>
          ))}
        </div>
      </div>

      {/* ── CURRENT STANDINGS ── */}
      <div style={{ background:"rgba(0,51,141,0.08)", border:`1px solid ${BORDER}`, borderRadius:16, overflow:"hidden" }}>
        <div style={{ padding:"14px 20px", borderBottom:`1px solid ${BORDER}`, display:"flex", alignItems:"center", justifyContent:"space-between" }}>
          <div style={{ display:"flex", alignItems:"center", gap:10 }}>
            <div style={{ width:4, height:18, background:BILLS_RED, borderRadius:2 }} />
            <span style={{ fontFamily:"'Playfair Display', serif", fontSize:15, color:BILLS_WHITE }}>Current Standings</span>
          </div>
          <button onClick={handleExportStandings}
            style={{ background:"rgba(0,51,141,0.2)", border:`1px solid ${BORDER}`, borderRadius:8, padding:"5px 12px", color:"#94a3b8", fontSize:11, cursor:"pointer", fontFamily:"'DM Sans', sans-serif", fontWeight:600, display:"flex", alignItems:"center", gap:5 }}>
            📥 Export
          </button>
        </div>
        {!activeTournament ? (
          <div style={{ padding:32, textAlign:"center", color:"#475569", fontSize:14 }}>No active tournament</div>
        ) : !hasSubmittedAllPicks ? (
          <div style={{ padding:32, textAlign:"center" }}>
            <div style={{ fontSize:24, marginBottom:12 }}>🔒</div>
            <div style={{ fontFamily:"'Playfair Display', serif", fontSize:16, color:BILLS_WHITE, marginBottom:8 }}>Submit your 5 picks to see standings</div>
            <div style={{ fontSize:13, color:"#475569" }}>Standings are hidden until you lock in your picks</div>
          </div>
        ) : memberStandings.length === 0 ? (
          <div style={{ padding:32, textAlign:"center", color:"#475569", fontSize:14 }}>No picks submitted yet</div>
        ) : memberStandings.map((s, i) => (
          <div key={s.member.id} style={{ borderBottom:`1px solid rgba(0,51,141,0.08)` }}>
            <div style={{ display:"flex", alignItems:"center", padding: m ? "10px 16px" : "12px 24px", background: i === 0 && s.total > 0 ? "rgba(198,12,48,0.06)" : "transparent", gap:12 }}>
              <div style={{ width:24, fontFamily:"'DM Mono', monospace", fontSize:12, color: i === 0 ? BILLS_RED : "#475569" }}>#{i+1}</div>
              <div style={{ flex:1 }}>
                <div style={{ display:"flex", alignItems:"center", gap:8 }}>
                  <div style={{ fontSize:14, color:BILLS_WHITE, fontWeight: i === 0 ? 600 : 400 }}>{s.member.name}</div>
                  {s.enrichedPicks[0]?.tiebreaker !== undefined && s.enrichedPicks[0]?.tiebreaker !== null && (
                    <span style={{ fontSize:10, background:"rgba(0,51,141,0.3)", border:`1px solid ${BORDER}`, borderRadius:20, padding:"2px 8px", color:"#64748b" }}>
                      TB: {s.enrichedPicks[0].tiebreaker > 0 ? `+${s.enrichedPicks[0].tiebreaker}` : s.enrichedPicks[0].tiebreaker}
                    </span>
                  )}
                </div>
                <div style={{ display:"flex", flexWrap:"wrap", gap:6, marginTop:6 }}>
                  {s.enrichedPicks.map(g => (
                    <span key={g.golfer_name} style={{ fontSize:10, background:"rgba(0,51,141,0.2)", border:`1px solid ${BORDER}`, borderRadius:20, padding:"2px 8px", color:"#94a3b8" }}>
                      {g.golfer_name}
                      <span style={{ color: g.weighting > 0 ? "#ef4444" : g.weighting < 0 ? "#22c55e" : "#64748b", marginLeft:4 }}>
                        ({g.weighting > 0 ? `+${g.weighting}` : g.weighting})
                      </span>
                    </span>
                  ))}
                </div>
              </div>
              <div style={{ fontFamily:"'DM Mono', monospace", fontSize:15, color: i === 0 && s.total > 0 ? BILLS_RED : "#64748b", fontWeight:700 }}>
                {s.total > 0 ? s.total : "—"}
              </div>
            </div>
          </div>
        ))}
      </div>

      {/* ── DETAILED TRACKER ── */}
      <div style={{ background:"rgba(0,51,141,0.08)", border:`1px solid ${BORDER}`, borderRadius:16, overflow:"hidden" }}>
        <div style={{ padding:"14px 20px", borderBottom:`1px solid ${BORDER}`, display:"flex", alignItems:"center", gap:10 }}>
          <div style={{ width:4, height:18, background:BILLS_RED, borderRadius:2 }} />
          <span style={{ fontFamily:"'Playfair Display', serif", fontSize:15, color:BILLS_WHITE }}>Detailed Tracker</span>
        </div>
        {!activeTournament ? (
          <div style={{ padding:32, textAlign:"center", color:"#475569", fontSize:14 }}>No active tournament</div>
        ) : !hasSubmittedAllPicks ? (
          <div style={{ padding:32, textAlign:"center" }}>
            <div style={{ fontSize:24, marginBottom:12 }}>🔒</div>
            <div style={{ fontFamily:"'Playfair Display', serif", fontSize:16, color:BILLS_WHITE, marginBottom:8 }}>Submit your 5 picks to see standings</div>
            <div style={{ fontSize:13, color:"#475569" }}>Standings are hidden until you lock in your picks</div>
          </div>
        ) : memberStandings.map((s) => {
          if (s.enrichedPicks.length === 0) return null;
          const sortedPicks = [...s.enrichedPicks].sort((a, b) => {
            if (a.netPoints && b.netPoints) return a.netPoints - b.netPoints;
            return (a.owgr || 999) - (b.owgr || 999);
          });
          return (
            <div key={s.member.id} style={{ borderBottom:`1px solid ${BORDER}` }}>
              <div style={{ padding:"12px 20px", background:"rgba(0,51,141,0.1)", display:"flex", justifyContent:"space-between", alignItems:"center" }}>
                <div style={{ fontFamily:"'Playfair Display', serif", fontSize:14, color:BILLS_WHITE }}>{s.member.name}</div>
                <div style={{ fontFamily:"'DM Mono', monospace", fontSize:13, color:BILLS_RED, fontWeight:700 }}>
                  {s.total > 0 ? `Total: ${s.total} pts` : "Pending"}
                </div>
              </div>
              <div style={{ overflowX:"auto" }}>
                <table style={{ width:"100%", borderCollapse:"collapse", fontSize:12 }}>
                  <thead>
                    <tr style={{ borderBottom:`1px solid ${BORDER}` }}>
                      {["GOLFER","OWGR","POSITION","WEIGHTING","NET PTS","COUNTS"].map(h => (
                        <th key={h} style={{ padding:"8px 16px", textAlign: h === "GOLFER" ? "left" : "center", color:"#475569", fontWeight:600, fontSize:10, letterSpacing:"0.08em", whiteSpace:"nowrap" }}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {sortedPicks.map(g => {
                      const counts = s.best4.some(b => b.golfer_name === g.golfer_name);
                      return (
                        <tr key={g.id || g.golfer_name} style={{ borderBottom:`1px solid rgba(0,51,141,0.06)`, background: counts ? "rgba(34,197,94,0.04)" : "transparent" }}>
                          <td style={{ padding:"10px 16px", color: counts ? BILLS_WHITE : "#64748b", fontWeight: counts ? 600 : 400 }}>{g.golfer_name}</td>
                          <td style={{ padding:"10px 16px", textAlign:"center", color: !g.owgr ? "#334155" : g.owgr <= 15 ? BILLS_RED : g.owgr <= 30 ? "#f97316" : "#64748b", fontFamily:"'DM Mono', monospace" }}>
                            {g.owgr ? `#${g.owgr}` : "—"}
                          </td>
                          <td style={{ padding:"10px 16px", textAlign:"center", fontFamily:"'DM Mono', monospace", color:BILLS_WHITE }}>
                            {g.position === 80
                              ? <span style={{ fontSize:10, background:"rgba(198,12,48,0.15)", color:BILLS_RED, borderRadius:20, padding:"2px 8px", fontWeight:700 }}>CUT</span>
                              : g.position > 0 ? g.position : "—"}
                          </td>
                          <td style={{ padding:"10px 16px", textAlign:"center", fontFamily:"'DM Mono', monospace", color: g.weighting > 0 ? "#ef4444" : g.weighting < 0 ? "#22c55e" : "#64748b" }}>
                            {g.weighting > 0 ? `+${g.weighting}` : g.weighting}
                          </td>
                          <td style={{ padding:"10px 16px", textAlign:"center", fontFamily:"'DM Mono', monospace", color: g.position === 80 ? BILLS_RED : BILLS_WHITE, fontWeight:700 }}>
                            {g.position > 0 ? g.netPoints : "—"}
                          </td>
                          <td style={{ padding:"10px 16px", textAlign:"center" }}>
                            {counts
                              ? <span style={{ fontSize:10, background:"rgba(34,197,94,0.15)", color:"#22c55e", borderRadius:20, padding:"2px 8px" }}>✓</span>
                              : <span style={{ fontSize:10, color:"#334155" }}>—</span>}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          );
        })}
      </div>

      {/* ── MY PICKS ── */}
      {activeTournament && myMember && (() => {
        const deadline    = activeTournament.pick_deadline ? new Date(activeTournament.pick_deadline) : null;
        const isLocked    = deadline && new Date() > deadline;
        const totalStaged = myPicksThisWeek.length + contestPickStaging.length;

        return (
          <div style={{ background:"rgba(0,51,141,0.08)", border:`1px solid ${BORDER}`, borderRadius:16, overflow:"hidden" }}>
            <div style={{ padding:"14px 20px", borderBottom:`1px solid ${BORDER}`, display:"flex", justifyContent:"space-between", alignItems:"center" }}>
              <div style={{ display:"flex", alignItems:"center", gap:10 }}>
                <div style={{ width:4, height:18, background:BILLS_RED, borderRadius:2 }} />
                <span style={{ fontFamily:"'Playfair Display', serif", fontSize:15, color:BILLS_WHITE }}>My Picks — {activeTournament.name}</span>
              </div>
              <div style={{ fontSize:11, color: totalStaged >= 5 ? "#22c55e" : BILLS_RED }}>{totalStaged}/5 picks</div>
            </div>

            {/* Already-submitted picks */}
            {myPicksThisWeek.length > 0 && (
              <div style={{ padding:"12px 20px", borderBottom:`1px solid ${BORDER}` }}>
                <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", marginBottom:8 }}>
                  <div style={{ fontSize:11, color:"#64748b" }}>✅ SUBMITTED</div>
                  {myPicksThisWeek[0]?.tiebreaker !== undefined && myPicksThisWeek[0]?.tiebreaker !== null && (
                    <div style={{ fontSize:11, color:"#64748b" }}>
                      Tiebreaker: <span style={{ color:BILLS_WHITE, fontFamily:"'DM Mono', monospace", fontWeight:600 }}>
                        {myPicksThisWeek[0].tiebreaker > 0 ? `+${myPicksThisWeek[0].tiebreaker}` : myPicksThisWeek[0].tiebreaker}
                      </span>
                    </div>
                  )}
                </div>
                <div style={{ display:"flex", flexWrap:"wrap", gap:8 }}>
                  {myPicksThisWeek.map(pick => (
                    <div key={pick.id} style={{ display:"flex", alignItems:"center", gap:6, background:"rgba(34,197,94,0.1)", border:"1px solid rgba(34,197,94,0.25)", borderRadius:20, padding:"4px 12px" }}>
                      <span style={{ fontSize:13, color:BILLS_WHITE }}>{pick.golfer_name}</span>
                      {!isLocked && (
                        <button onClick={async () => {
                          const { error } = await supabase.from("contest_picks").delete().eq("id", pick.id);
                          if (!error) await fetchData();
                        }} style={{ background:"transparent", border:"none", color:"#475569", cursor:"pointer", fontSize:14, padding:0 }}>✕</button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Staged (not yet submitted) picks */}
            {contestPickStaging.length > 0 && (
              <div style={{ padding:"12px 20px", borderBottom:`1px solid ${BORDER}` }}>
                <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", marginBottom:8 }}>
                  <div style={{ fontSize:11, color:"#f59e0b" }}>⏳ STAGED — NOT YET SUBMITTED</div>
                  <button onClick={() => setContestPickStaging([])} style={{ background:"transparent", border:"none", color:"#475569", cursor:"pointer", fontSize:11, textDecoration:"underline" }}>Clear All</button>
                </div>
                <div style={{ display:"flex", flexWrap:"wrap", gap:8 }}>
                  {contestPickStaging.map(pick => (
                    <div key={pick.golfer_name} style={{ display:"flex", alignItems:"center", gap:6, background:"rgba(245,158,11,0.1)", border:"1px solid rgba(245,158,11,0.3)", borderRadius:20, padding:"4px 12px" }}>
                      <span style={{ fontSize:13, color:BILLS_WHITE }}>{pick.golfer_name}</span>
                      <button onClick={() => setContestPickStaging(prev => prev.filter(p => p.golfer_name !== pick.golfer_name))} style={{ background:"transparent", border:"none", color:"#475569", cursor:"pointer", fontSize:14, padding:0 }}>✕</button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Golfer search / pick selector */}
            {!isLocked && totalStaged < 5 && (
              <div style={{ padding:"12px 20px", borderBottom:`1px solid ${BORDER}` }}>
                <div style={{ fontSize:11, color:"#64748b", marginBottom:8 }}>SELECT {5 - totalStaged} MORE GOLFER{5 - totalStaged !== 1 ? "S" : ""}</div>
                <input placeholder="Search golfers..." onChange={e => setContestSearchPick(e.target.value)} value={contestSearchPick}
                  style={{ width:"100%", background:"rgba(255,255,255,0.06)", border:`1px solid ${BORDER}`, borderRadius:8, padding:"8px 12px", color:BILLS_WHITE, fontSize:13, fontFamily:"'DM Sans', sans-serif", outline:"none", marginBottom:10, boxSizing:"border-box" }} />
                <div style={{ maxHeight:280, overflowY:"auto", border:`1px solid ${BORDER}`, borderRadius:10 }}>
                  {field
                    .filter(p => p.player_name.toLowerCase().includes(contestSearchPick.toLowerCase()))
                    .filter(p => !myPicksThisWeek.some(cp  => cp.golfer_name === p.player_name))
                    .filter(p => !contestPickStaging.some(sp => sp.golfer_name === p.player_name))
                    .map((player, i) => {
                      // Point weighting shown next to each golfer follows
                      // whichever scoring method is active this week.
                      const weighting = getContestWeighting(player.owgr_rank, scoringMethod);
                      const tierColor = !player.owgr_rank ? "#334155"
                        : weighting >= 5 ? BILLS_RED
                        : weighting > 0  ? "#f97316"
                        : weighting === 0 ? "#64748b"
                        : weighting > -5 ? "#22c55e"
                        : "#4a90d9";
                      return (
                        <div key={player.id}
                          onClick={() => {
                            if (totalStaged >= 5) return;
                            setContestPickStaging(prev => [...prev, { golfer_name: player.player_name, datagolf_name: player.datagolf_name }]);
                            setContestSearchPick("");
                          }}
                          style={{ display:"flex", alignItems:"center", padding:"10px 14px", borderBottom:`1px solid rgba(0,51,141,0.06)`, cursor:"pointer", background: i % 2 === 0 ? "rgba(255,255,255,0.01)" : "transparent" }}
                          onMouseEnter={e => e.currentTarget.style.background = "rgba(198,12,48,0.08)"}
                          onMouseLeave={e => e.currentTarget.style.background = i % 2 === 0 ? "rgba(255,255,255,0.01)" : "transparent"}>
                          <div style={{ width:44, fontFamily:"'DM Mono', monospace", fontSize:11, color:tierColor }}>
                            {player.owgr_rank ? `#${player.owgr_rank}` : "—"}
                          </div>
                          <div style={{ flex:1, fontSize:13, color:"#94a3b8" }}>{player.player_name}</div>
                          <div style={{ fontSize:11, fontFamily:"'DM Mono', monospace", color:tierColor }}>
                            {!player.owgr_rank ? "—" : weighting > 0 ? `+${weighting}` : weighting}
                          </div>
                        </div>
                      );
                    })
                  }
                </div>
              </div>
            )}

            {/* Submit all 5 picks button */}
            {!isLocked && myPicksThisWeek.length < 5 && (
              <div style={{ padding:16 }}>
                <button
                  disabled={totalStaged < 5}
                  onClick={() => {
                    if (totalStaged < 5) return;
                    const golferList = contestPickStaging.map(p => p.golfer_name).join(", ");
                    const confirmed  = window.confirm(`Confirm your 5 picks:\n\n${golferList}\n\nClick OK to enter your tiebreaker score.`);
                    if (!confirmed) return;
                    setPendingContestPicks(contestPickStaging);
                    setTiebreakerTournament(activeTournament);
                    setTiebreakerValue("");
                    setShowTiebreakerModal(true);
                  }}
                  style={{ width:"100%", background: totalStaged >= 5 ? BILLS_RED : "rgba(255,255,255,0.06)", border:"none", borderRadius:12, padding:"14px", color: totalStaged >= 5 ? BILLS_WHITE : "#475569", fontFamily:"'DM Sans', sans-serif", fontSize:15, fontWeight:700, cursor: totalStaged >= 5 ? "pointer" : "default", letterSpacing:"0.04em" }}>
                  {totalStaged < 5 ? `Select ${5 - totalStaged} more to submit` : "⛳ Submit All 5 Picks →"}
                </button>
              </div>
            )}

            {isLocked && (
              <div style={{ padding:24, textAlign:"center", color:"#475569", fontSize:13 }}>🔒 Picks are locked for this tournament</div>
            )}

            {!isLocked && myPicksThisWeek.length >= 5 && contestPickStaging.length === 0 && (
              <div style={{ padding:16, textAlign:"center", background:"rgba(34,197,94,0.06)", borderTop:`1px solid rgba(34,197,94,0.2)` }}>
                <span style={{ fontSize:13, color:"#22c55e" }}>✅ All 5 picks submitted!</span>
              </div>
            )}
          </div>
        );
      })()}

      {/* Tiebreaker modal — shown after staging 5 picks and clicking Submit */}
      {showTiebreakerModal && tiebreakerTournament && (
        <TiebreakerModal
          tournament={tiebreakerTournament}
          pendingPicks={pendingContestPicks}
          tiebreakerValue={tiebreakerValue}
          setTiebreakerValue={setTiebreakerValue}
          onCancel={() => setShowTiebreakerModal(false)}
          onSubmit={handleTiebreakerSubmit}
        />
      )}
    </div>
  );
}
