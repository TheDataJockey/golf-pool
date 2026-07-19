// ============================================================
// AdminContestPanel.jsx
// ------------------------------------------------------------
// The "Admin Contest" tab — only Kyle can see this. It lets him
// enter Mookie's Pool picks (5 golfers + a tiebreaker score) on
// behalf of any contest member, the same way AdminPicksPanel
// does for the main pool.
//
// Flow:
//   Step 1 — pick which contest member you're entering for
//   Step 2 — see their existing picks (if any), add more up to
//            5 total, then enter a tiebreaker and submit
// Plus a summary at the bottom showing every member's pick
// status for the week.
// ============================================================
import { useState } from "react";
import { BORDER, BILLS_RED, BILLS_WHITE } from "../lib/constants.js";
import { getContestWeighting } from "../lib/scoring.js";

// Props (all passed down from App.jsx):
//   tournament    — the tournament row being entered for. Its
//                   `contest_scoring_method` field (defaults to
//                   "original" if not set) decides which point
//                   scale is shown in the golfer list below. It's
//                   changed from the Mookie's Pool tab, not here —
//                   see MookiesPool.jsx.
//   contestMembers, contestPicks, field, supabase, onSaved — same
//   meaning as elsewhere: full data lists, the Supabase client,
//   and a callback to refresh data after a save.
export default function AdminContestPanel({ tournament, contestMembers, contestPicks, field, supabase, onSaved }) {
  const [selectedMember,  setSelectedMember]  = useState(null);
  const [search,          setSearch]          = useState("");
  const [staged,          setStaged]          = useState([]);
  const [tiebreaker,      setTiebreaker]      = useState("");
  const [saving,          setSaving]          = useState(false);
  const [savedMsg,        setSavedMsg]        = useState("");
  const [deletingId,      setDeletingId]      = useState(null);

  const scoringMethod = tournament.contest_scoring_method || "original";

  // Already submitted picks for the selected member this tournament
  const existingPicks = selectedMember
    ? contestPicks.filter(p => p.member_id === selectedMember.id && p.tournament_id === tournament.id)
    : [];

  const totalStaged = existingPicks.length + staged.length;

  // Extract tiebreaker from existing picks (stored on each row)
  const existingTiebreaker = existingPicks[0]?.tiebreaker;

  function resetForm() {
    setStaged([]);
    setTiebreaker("");
    setSearch("");
    setSavedMsg("");
  }

  async function handleDeletePick(pickId) {
    setDeletingId(pickId);
    const { error } = await supabase.from("contest_picks").delete().eq("id", pickId);
    if (!error) await onSaved();
    setDeletingId(null);
  }

  async function handleSubmit() {
    if (staged.length === 0 || tiebreaker === "" || !selectedMember) return;
    setSaving(true);
    setSavedMsg("");
    for (const pick of staged) {
      await supabase.from("contest_picks").insert({
        member_id:     selectedMember.id,
        tournament_id: tournament.id,
        golfer_name:   pick.golfer_name,
        datagolf_name: pick.datagolf_name,
        tiebreaker:    Number(tiebreaker),
      });
    }
    await onSaved();
    setSavedMsg(`✅ ${staged.length} picks saved for ${selectedMember.name} with TB: ${tiebreaker}`);
    setStaged([]);
    setTiebreaker("");
    setSaving(false);
  }

  async function handleUpdateTiebreaker() {
    if (tiebreaker === "" || existingPicks.length === 0) return;
    setSaving(true);
    for (const pick of existingPicks) {
      await supabase.from("contest_picks")
        .update({ tiebreaker: Number(tiebreaker) })
        .eq("id", pick.id);
    }
    await onSaved();
    setSavedMsg(`✅ Tiebreaker updated to ${tiebreaker} for ${selectedMember.name}`);
    setSaving(false);
  }

  return (
    <div style={{ display:"flex", flexDirection:"column", gap:16 }}>

      {/* Tournament banner — includes a badge showing which of the two
          scoring methods (see lib/scoring.js) applies to this week */}
      <div style={{ background:"rgba(0,51,141,0.08)", border:`1px solid ${BORDER}`, borderRadius:14, padding:"14px 20px", display:"flex", justifyContent:"space-between", alignItems:"center", flexWrap:"wrap", gap:12 }}>
        <div>
          <div style={{ fontSize:11, color:BILLS_RED, fontWeight:700, letterSpacing:"0.08em", marginBottom:4 }}>WEEK {tournament.week_number}</div>
          <div style={{ fontFamily:"'Playfair Display', serif", fontSize:16, color:BILLS_WHITE }}>{tournament.name}</div>
        </div>
        <div style={{ display:"flex", alignItems:"center", gap:10 }}>
          <span style={{ fontSize:11, background:"rgba(0,51,141,0.2)", border:`1px solid ${BORDER}`, borderRadius:20, padding:"3px 10px", color:"#94a3b8" }}>
            Scoring: {scoringMethod === "standard_bet" ? "Standard Bet" : "Original"}
          </span>
          <div style={{ fontFamily:"'DM Mono', monospace", fontSize:14, color:"#4a90d9", fontWeight:700 }}>
            ${(tournament.purse / 1000000).toFixed(1)}M purse
          </div>
        </div>
      </div>

      {/* Step 1: Select a contest member */}
      <div style={{ background:"rgba(0,51,141,0.08)", border:`1px solid ${BORDER}`, borderRadius:14, overflow:"hidden" }}>
        <div style={{ padding:"12px 18px", borderBottom:`1px solid ${BORDER}`, display:"flex", alignItems:"center", gap:10 }}>
          <div style={{ width:4, height:16, background:BILLS_RED, borderRadius:2 }} />
          <span style={{ fontFamily:"'Playfair Display', serif", fontSize:14, color:BILLS_WHITE }}>Step 1 — Select a Member</span>
        </div>
        <div style={{ padding:12, display:"flex", flexWrap:"wrap", gap:8 }}>
          {contestMembers.map(member => {
            const memberPicks  = contestPicks.filter(p => p.member_id === member.id && p.tournament_id === tournament.id);
            const isSelected   = selectedMember?.id === member.id;
            const hasAllPicks  = memberPicks.length >= 5;
            return (
              <button key={member.id}
                onClick={() => { setSelectedMember(member); resetForm(); }}
                style={{ background: isSelected ? "rgba(198,12,48,0.15)" : "rgba(255,255,255,0.04)", border:`1px solid ${isSelected ? "rgba(198,12,48,0.5)" : BORDER}`, borderRadius:10, padding:"8px 14px", cursor:"pointer", display:"flex", flexDirection:"column", alignItems:"flex-start", gap:3 }}>
                <div style={{ fontSize:13, color: isSelected ? BILLS_WHITE : "#94a3b8", fontWeight: isSelected ? 600 : 400 }}>{member.name}</div>
                {hasAllPicks
                  ? <div style={{ fontSize:10, color:"#22c55e" }}>✓ {memberPicks.length}/5 picks</div>
                  : memberPicks.length > 0
                    ? <div style={{ fontSize:10, color:"#f59e0b" }}>{memberPicks.length}/5 picks</div>
                    : <div style={{ fontSize:10, color:"#475569" }}>No picks yet</div>
                }
              </button>
            );
          })}
        </div>
      </div>

      {/* Step 2: Manage picks for selected member */}
      {selectedMember && (
        <>
          {/* Already submitted picks */}
          {existingPicks.length > 0 && (
            <div style={{ background:"rgba(0,51,141,0.08)", border:`1px solid ${BORDER}`, borderRadius:14, overflow:"hidden" }}>
              <div style={{ padding:"12px 18px", borderBottom:`1px solid ${BORDER}`, display:"flex", alignItems:"center", justifyContent:"space-between" }}>
                <div style={{ display:"flex", alignItems:"center", gap:10 }}>
                  <div style={{ width:4, height:16, background:"#22c55e", borderRadius:2 }} />
                  <span style={{ fontFamily:"'Playfair Display', serif", fontSize:14, color:BILLS_WHITE }}>
                    {selectedMember.name}'s Submitted Picks ({existingPicks.length}/5)
                  </span>
                </div>
                {existingTiebreaker !== undefined && existingTiebreaker !== null && (
                  <div style={{ fontSize:11, color:"#64748b" }}>
                    TB: <span style={{ color:BILLS_WHITE, fontFamily:"'DM Mono', monospace", fontWeight:600 }}>
                      {existingTiebreaker > 0 ? `+${existingTiebreaker}` : existingTiebreaker}
                    </span>
                  </div>
                )}
              </div>
              <div style={{ padding:"10px 18px", display:"flex", flexWrap:"wrap", gap:8 }}>
                {existingPicks.map(pick => (
                  <div key={pick.id} style={{ display:"flex", alignItems:"center", gap:6, background:"rgba(34,197,94,0.1)", border:"1px solid rgba(34,197,94,0.25)", borderRadius:20, padding:"4px 12px" }}>
                    <span style={{ fontSize:13, color:BILLS_WHITE }}>{pick.golfer_name}</span>
                    <button
                      onClick={() => handleDeletePick(pick.id)}
                      disabled={deletingId === pick.id}
                      style={{ background:"transparent", border:"none", color:"#475569", cursor:"pointer", fontSize:14, padding:0 }}>
                      {deletingId === pick.id ? "..." : "✕"}
                    </button>
                  </div>
                ))}
              </div>
              {/* Update tiebreaker on existing picks */}
              <div style={{ padding:"10px 18px", borderTop:`1px solid ${BORDER}`, display:"flex", alignItems:"center", gap:10, flexWrap:"wrap" }}>
                <div style={{ fontSize:12, color:"#64748b" }}>Update tiebreaker:</div>
                <input
                  type="number"
                  value={tiebreaker}
                  onChange={e => setTiebreaker(e.target.value)}
                  placeholder={existingTiebreaker !== null ? String(existingTiebreaker) : "e.g. -18"}
                  style={{ width:80, background:"rgba(255,255,255,0.06)", border:`1px solid ${BORDER}`, borderRadius:8, padding:"6px 10px", color:BILLS_WHITE, fontSize:13, fontFamily:"'DM Mono', monospace", outline:"none", textAlign:"center" }} />
                <button
                  onClick={handleUpdateTiebreaker}
                  disabled={tiebreaker === "" || saving}
                  style={{ background: tiebreaker !== "" ? "rgba(0,51,141,0.3)" : "rgba(255,255,255,0.04)", border:`1px solid ${tiebreaker !== "" ? "rgba(0,51,141,0.5)" : BORDER}`, borderRadius:8, padding:"6px 14px", color: tiebreaker !== "" ? BILLS_WHITE : "#475569", fontSize:12, cursor: tiebreaker !== "" ? "pointer" : "default", fontFamily:"'DM Sans', sans-serif", fontWeight:600 }}>
                  Update TB
                </button>
              </div>
            </div>
          )}

          {/* Add more picks if under 5 */}
          {existingPicks.length < 5 && (
            <div style={{ background:"rgba(0,51,141,0.08)", border:`1px solid ${BORDER}`, borderRadius:14, overflow:"hidden" }}>
              <div style={{ padding:"12px 18px", borderBottom:`1px solid ${BORDER}`, display:"flex", alignItems:"center", justifyContent:"space-between" }}>
                <div style={{ display:"flex", alignItems:"center", gap:10 }}>
                  <div style={{ width:4, height:16, background:BILLS_RED, borderRadius:2 }} />
                  <span style={{ fontFamily:"'Playfair Display', serif", fontSize:14, color:BILLS_WHITE }}>
                    Step 2 — Add Picks for {selectedMember.name}
                  </span>
                </div>
                <div style={{ fontSize:11, color: totalStaged >= 5 ? "#22c55e" : BILLS_RED }}>{totalStaged}/5 picks</div>
              </div>

              {/* Staged picks — chosen but not yet saved to Supabase */}
              {staged.length > 0 && (
                <div style={{ padding:"10px 18px", borderBottom:`1px solid ${BORDER}` }}>
                  <div style={{ fontSize:11, color:"#f59e0b", marginBottom:8 }}>⏳ STAGED — NOT YET SUBMITTED</div>
                  <div style={{ display:"flex", flexWrap:"wrap", gap:8 }}>
                    {staged.map(p => (
                      <div key={p.golfer_name} style={{ display:"flex", alignItems:"center", gap:6, background:"rgba(245,158,11,0.1)", border:"1px solid rgba(245,158,11,0.3)", borderRadius:20, padding:"4px 12px" }}>
                        <span style={{ fontSize:13, color:BILLS_WHITE }}>{p.golfer_name}</span>
                        <button onClick={() => setStaged(prev => prev.filter(s => s.golfer_name !== p.golfer_name))} style={{ background:"transparent", border:"none", color:"#475569", cursor:"pointer", fontSize:14, padding:0 }}>✕</button>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Field search */}
              {totalStaged < 5 && (
                <div style={{ padding:"10px 18px", borderBottom:`1px solid ${BORDER}` }}>
                  <div style={{ fontSize:11, color:"#64748b", marginBottom:8 }}>SELECT {5 - totalStaged} MORE GOLFER{5 - totalStaged !== 1 ? "S" : ""}</div>
                  <input
                    value={search}
                    onChange={e => setSearch(e.target.value)}
                    placeholder="Search golfers..."
                    style={{ width:"100%", background:"rgba(255,255,255,0.06)", border:`1px solid ${BORDER}`, borderRadius:8, padding:"8px 12px", color:BILLS_WHITE, fontSize:13, fontFamily:"'DM Sans', sans-serif", outline:"none", marginBottom:10, boxSizing:"border-box" }} />
                  <div style={{ maxHeight:280, overflowY:"auto", border:`1px solid ${BORDER}`, borderRadius:10 }}>
                    {field
                      .filter(p => p.player_name.toLowerCase().includes(search.toLowerCase()))
                      .filter(p => !existingPicks.some(ep => ep.golfer_name === p.player_name))
                      .filter(p => !staged.some(s => s.golfer_name === p.player_name))
                      .map((player, i) => {
                        // The point weighting shown next to each golfer depends on
                        // which scoring method is active for this tournament (see
                        // lib/scoring.js). A bigger penalty (harder pick) shows red,
                        // a bigger bonus (riskier pick) shows blue.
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
                              setStaged(prev => [...prev, { golfer_name: player.player_name, datagolf_name: player.datagolf_name }]);
                              setSearch("");
                            }}
                            style={{ display:"flex", alignItems:"center", padding:"9px 14px", borderBottom:`1px solid rgba(0,51,141,0.06)`, cursor:"pointer", background: i % 2 === 0 ? "rgba(255,255,255,0.01)" : "transparent" }}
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

              {/* Tiebreaker + submit */}
              {totalStaged >= 5 && (
                <div style={{ padding:"16px 18px", display:"flex", flexDirection:"column", gap:12 }}>
                  <div>
                    <div style={{ fontSize:12, color:BILLS_WHITE, fontWeight:600, marginBottom:6 }}>Tiebreaker — Winning Score (Relative to Par)</div>
                    <div style={{ display:"flex", alignItems:"center", gap:10 }}>
                      <button onClick={() => setTiebreaker(prev => prev === "" ? "-1" : String(Number(prev) - 1))}
                        style={{ width:36, height:36, background:"rgba(255,255,255,0.06)", border:`1px solid ${BORDER}`, borderRadius:8, color:BILLS_WHITE, fontSize:18, cursor:"pointer" }}>−</button>
                      <input type="number" value={tiebreaker} onChange={e => setTiebreaker(e.target.value)} placeholder="e.g. -18"
                        style={{ width:90, background:"rgba(255,255,255,0.06)", border:`1px solid ${BORDER}`, borderRadius:8, padding:"8px 12px", color:BILLS_WHITE, fontSize:16, fontFamily:"'DM Mono', monospace", outline:"none", textAlign:"center" }} />
                      <button onClick={() => setTiebreaker(prev => prev === "" ? "1" : String(Number(prev) + 1))}
                        style={{ width:36, height:36, background:"rgba(255,255,255,0.06)", border:`1px solid ${BORDER}`, borderRadius:8, color:BILLS_WHITE, fontSize:18, cursor:"pointer" }}>+</button>
                      <div style={{ fontSize:12, color:"#64748b" }}>
                        {tiebreaker !== "" ? (Number(tiebreaker) < 0 ? `${tiebreaker} under par` : Number(tiebreaker) === 0 ? "Even par" : `+${tiebreaker} over par`) : ""}
                      </div>
                    </div>
                  </div>
                  <button
                    disabled={tiebreaker === "" || saving}
                    onClick={handleSubmit}
                    style={{ background: tiebreaker !== "" && !saving ? BILLS_RED : "rgba(255,255,255,0.06)", border:"none", borderRadius:12, padding:"13px", color: tiebreaker !== "" && !saving ? BILLS_WHITE : "#475569", fontFamily:"'DM Sans', sans-serif", fontSize:14, fontWeight:700, cursor: tiebreaker !== "" && !saving ? "pointer" : "default", letterSpacing:"0.04em" }}>
                    {saving ? "Saving..." : `⛳ Submit ${staged.length} Picks for ${selectedMember.name} →`}
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Success / error message */}
          {savedMsg && (
            <div style={{ background: savedMsg.startsWith("✅") ? "rgba(34,197,94,0.1)" : "rgba(198,12,48,0.1)", border:`1px solid ${savedMsg.startsWith("✅") ? "rgba(34,197,94,0.3)" : "rgba(198,12,48,0.3)"}`, borderRadius:10, padding:"10px 16px", fontSize:13, color: savedMsg.startsWith("✅") ? "#22c55e" : "#f87171" }}>
              {savedMsg}
            </div>
          )}
        </>
      )}

      {/* All members pick status summary */}
      <div style={{ background:"rgba(0,51,141,0.08)", border:`1px solid ${BORDER}`, borderRadius:14, overflow:"hidden" }}>
        <div style={{ padding:"12px 18px", borderBottom:`1px solid ${BORDER}`, display:"flex", alignItems:"center", gap:10 }}>
          <div style={{ width:4, height:16, background:BILLS_RED, borderRadius:2 }} />
          <span style={{ fontFamily:"'Playfair Display', serif", fontSize:14, color:BILLS_WHITE }}>Week {tournament.week_number} — All Contest Picks</span>
          <span style={{ fontSize:11, color:"#475569", marginLeft:"auto" }}>
            {contestMembers.filter(m => contestPicks.filter(p => p.member_id === m.id && p.tournament_id === tournament.id).length >= 5).length}/{contestMembers.length} complete
          </span>
        </div>
        {contestMembers.map((member, i) => {
          const memberPicks = contestPicks.filter(p => p.member_id === member.id && p.tournament_id === tournament.id);
          const tb          = memberPicks[0]?.tiebreaker;
          const hasAll      = memberPicks.length >= 5;
          return (
            <div key={member.id} style={{ display:"flex", alignItems:"flex-start", padding:"10px 18px", borderBottom:`1px solid rgba(0,51,141,0.06)`, background: i % 2 === 0 ? "rgba(255,255,255,0.01)" : "transparent", gap:10 }}>
              <div style={{ width:90, fontSize:13, color:BILLS_WHITE, fontWeight:500, flexShrink:0 }}>{member.name}</div>
              <div style={{ flex:1 }}>
                {memberPicks.length > 0 ? (
                  <div style={{ display:"flex", flexWrap:"wrap", gap:4 }}>
                    {memberPicks.map(p => (
                      <span key={p.id} style={{ fontSize:11, background:"rgba(0,51,141,0.2)", border:`1px solid ${BORDER}`, borderRadius:20, padding:"2px 8px", color:"#94a3b8" }}>{p.golfer_name}</span>
                    ))}
                  </div>
                ) : (
                  <span style={{ fontSize:12, color:"#334155" }}>—</span>
                )}
              </div>
              <div style={{ display:"flex", flexDirection:"column", alignItems:"flex-end", gap:4, flexShrink:0 }}>
                {tb !== undefined && tb !== null && (
                  <div style={{ fontSize:10, color:"#64748b", fontFamily:"'DM Mono', monospace" }}>TB: {tb > 0 ? `+${tb}` : tb}</div>
                )}
                {hasAll
                  ? <div style={{ fontSize:11, color:"#22c55e" }}>✓ Complete</div>
                  : <button onClick={() => { setSelectedMember(member); resetForm(); window.scrollTo({ top:0, behavior:"smooth" }); }}
                      style={{ background:"rgba(198,12,48,0.1)", border:"1px solid rgba(198,12,48,0.3)", borderRadius:8, padding:"3px 10px", color:BILLS_RED, fontSize:11, cursor:"pointer", fontFamily:"'DM Sans', sans-serif" }}>
                      {memberPicks.length > 0 ? `Add ${5 - memberPicks.length} more` : "Enter Picks"}
                    </button>
                }
              </div>
            </div>
          );
        })}
      </div>

    </div>
  );
}
