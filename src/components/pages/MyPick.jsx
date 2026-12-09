// ============================================================
// MyPick.jsx — the "My Pick" tab
// ------------------------------------------------------------
// Lets the logged-in bagger choose their golfer for the current
// (or next upcoming) tournament, and shows their pick history.
//
// Pick availability rules:
//   - Picks open Monday 6am ET (3 days before the tournament starts)
//   - Deadline is the tournament's pick_deadline (usually Thu 8am ET)
//   - A golfer already picked in a prior week can't be picked again
//     this season (this is the "one golfer per bagger per season" rule)
// ============================================================
import { useState } from "react";
import { BORDER, BILLS_RED, BILLS_WHITE } from "../../lib/constants.js";
import { upsertPick } from "../../lib/pools.js";
import { tournamentEnd } from "../../lib/scoring.js";
import Avatar from "../Avatar.jsx";
import GolferDetail from "../GolferDetail.jsx";

// Props:
//   tournaments    — full tournament schedule
//   field          — this week's golfer field
//   picks          — every pick made all season
//   baggers        — full bagger list (used to pick this bagger's avatar color)
//   loggedInBagger — the currently logged-in bagger's own record
//   supabase       — the shared Supabase client, used to save the pick
//   fetchData      — re-fetches all app data after a successful save
//   m              — true when viewing on a mobile-sized screen
export default function MyPick({ tournaments, field, picks, baggers, loggedInBagger, currentPool, supabase, fetchData, m }) {
  // Search box text and which golfer is currently highlighted/staged
  // (not yet submitted). Local to this page — nothing else needs them.
  const [searchPick,  setSearchPick]  = useState("");
  const [selectedPick, setSelectedPick] = useState("");
  const [detailPlayer, setDetailPlayer] = useState(null);

  const now = new Date();

  // Find the tournament currently in progress...
  const activeTournament = tournaments.find(t => {
    if (!t.start_date || !t.end_date) return false;
    const s = new Date(t.start_date + 'T00:00:00');
    const e = tournamentEnd(t);
    return now >= s && now <= e;
  });

  // ...or, if nothing's in progress, the next one whose picking
  // window is currently open (Monday 11am UTC through the deadline).
  const nextPickableTournament = tournaments.find(t => {
    if (!t.start_date || !t.pick_deadline) return false;
    const s        = new Date(t.start_date + 'T00:00:00');
    const deadline = new Date(t.pick_deadline);
    const monday   = new Date(s);
    monday.setDate(s.getDate() - 3);
    monday.setHours(11, 0, 0, 0);
    monday.setMinutes(0, 0, 0);
    return now >= monday && now < deadline;
  });

  const currentTournament = activeTournament || nextPickableTournament;

  if (!currentTournament) {
    return (
      <div style={{ background:"rgba(0,51,141,0.08)", border:`1px solid ${BORDER}`, borderRadius:16, padding:40, textAlign:"center" }}>
        <div style={{ fontSize:32, marginBottom:12 }}>⛳</div>
        <div style={{ fontFamily:"'Playfair Display', serif", fontSize:18, color:BILLS_WHITE }}>No upcoming tournament</div>
        <div style={{ fontSize:13, color:"#64748b", marginTop:8 }}>Check back soon!</div>
      </div>
    );
  }

  const deadline       = currentTournament.pick_deadline ? new Date(currentTournament.pick_deadline) : null;
  const isOpen         = typeof currentTournament.is_open === "boolean"
    ? currentTournament.is_open
    : !(currentTournament.picks_locked || (deadline && new Date() > deadline));
  const isLocked       = !isOpen;
  const myPicks        = picks.filter(p => p.bagger_id === loggedInBagger?.id || p.profiles?.name === loggedInBagger?.name);
  const myCurrentPick  = myPicks.find(p => p.tournaments?.week_number === currentTournament.week_number);

  // We normalize special characters (e.g. "é" -> "e") before comparing
  // golfer names, so small spelling differences between our picks
  // table and the live field data don't let someone re-pick a golfer
  // they've already used.
  const normalizeForCompare = (str) =>
    (str || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
  const myPriorUsed = myPicks
    .filter(p => p.tournaments?.week_number !== currentTournament.week_number)
    .map(p => normalizeForCompare(p.golfer_name));
  const myPriorPicks = myPicks
    .filter(p => p.tournaments?.week_number !== currentTournament.week_number)
    .sort((a,b) => b.tournaments?.week_number - a.tournaments?.week_number);

  async function submitPick() {
    if (!selectedPick || !loggedInBagger || !currentTournament || !currentPool?.id || !isOpen) return;
    const fieldPlayer = field.find(p => p.player_name === selectedPick);
    const { error } = await upsertPick(supabase, currentPool.id, {
      bagger_id:     loggedInBagger.id,
      tournament_id: currentTournament.id,
      golfer_name:   selectedPick,
      // datagolf_name stored for reliable API matching during live scoring
      datagolf_name: fieldPlayer?.datagolf_name || null,
      earnings:      0,
    });
    if (!error) { await fetchData(); setSelectedPick(""); }
    else { alert("Something went wrong. Please try again."); }
  }

  return (
    <div style={{ display:"flex", flexDirection:"column", gap:16 }}>
      {/* Tournament banner */}
      <div style={{ background: isLocked ? "rgba(255,255,255,0.04)" : "rgba(198,12,48,0.08)", border:`1px solid ${isLocked ? BORDER : "rgba(198,12,48,0.25)"}`, borderRadius:14, padding:"16px 24px", display:"flex", justifyContent:"space-between", alignItems:"center", flexWrap:"wrap", gap:12 }}>
        <div style={{ display:"flex", alignItems:"center", gap:12 }}>
          {loggedInBagger && <Avatar bagger={loggedInBagger} size={36} i={baggers.findIndex(b => b.name === loggedInBagger.name)} />}
          <div>
            <div style={{ fontSize:11, color: isLocked ? "#475569" : BILLS_RED, letterSpacing:"0.1em", fontWeight:700 }}>{isLocked ? "🔒 PICKS LOCKED" : `🎯 WEEK ${currentTournament.week_number} — MAKE YOUR PICK`}</div>
            <div style={{ fontFamily:"'Playfair Display', serif", fontSize:16, color:BILLS_WHITE }}>{currentTournament.name}</div>
          </div>
        </div>
        <div style={{ display:"flex", gap:20, alignItems:"center" }}>
          {deadline && (
            <div style={{ textAlign:"right" }}>
              <div style={{ fontSize:10, color:"#475569", marginBottom:2 }}>DEADLINE</div>
              <div style={{ fontFamily:"'DM Mono', monospace", fontSize:12, color: isLocked ? "#475569" : BILLS_RED }}>
                {deadline.toLocaleDateString("en-US", { month:"short", day:"numeric", hour:"2-digit", minute:"2-digit" })}
              </div>
            </div>
          )}
          <div style={{ textAlign:"right" }}>
            <div style={{ fontSize:10, color:"#475569", marginBottom:2 }}>PURSE</div>
            <div style={{ fontFamily:"'DM Mono', monospace", fontSize:13, color:"#4a90d9", fontWeight:700 }}>${(currentTournament.purse/1000000).toFixed(1)}M</div>
          </div>
        </div>
      </div>

      {currentTournament.counts === false && (
        <div style={{ fontSize:13, color:"#64748b" }}>This event doesn't count in this pool.</div>
      )}

      {/* Two-column layout: available golfers | current pick + prior picks */}
      <div style={{ display:"flex", gap:16, alignItems:"flex-start", flexWrap: m ? "wrap" : "nowrap" }}>

        {/* Left: the pick form. Hidden once this pool's window is closed. */}
        {isOpen && <div style={{ flex: m ? "1 1 100%" : "1 1 0", background:"rgba(0,51,141,0.08)", border:`1px solid ${BORDER}`, borderRadius:16, overflow:"hidden", minWidth:0 }}>
          <div style={{ padding:"14px 16px", borderBottom:`1px solid ${BORDER}` }}>
            <div style={{ display:"flex", alignItems:"center", gap:10, marginBottom:10 }}>
              <div style={{ width:4, height:16, background:BILLS_RED, borderRadius:2 }} />
              <span style={{ fontFamily:"'Playfair Display', serif", fontSize:14, color:BILLS_WHITE }}>Week {currentTournament.week_number} — {currentTournament.name}</span>
              <span style={{ fontSize:11, color:"#475569", marginLeft:"auto" }}>{field.filter(p => !myPriorUsed.includes(normalizeForCompare(p.player_name))).length} available</span>
            </div>
            <input value={searchPick} onChange={e => setSearchPick(e.target.value)} placeholder="Search golfers..."
              style={{ width:"100%", background:"rgba(255,255,255,0.06)", border:`1px solid ${BORDER}`, borderRadius:8, padding:"8px 12px", color:BILLS_WHITE, fontSize:13, fontFamily:"'DM Sans', sans-serif", outline:"none", boxSizing:"border-box" }} />
            {/* Legend explaining the row colors below */}
            <div style={{ display:"flex", gap:12, marginTop:10, flexWrap:"wrap" }}>
              <div style={{ display:"flex", alignItems:"center", gap:5, fontSize:11, color:"#94a3b8" }}>
                <div style={{ width:10, height:10, borderRadius:2, background:"rgba(255,255,255,0.06)", border:"1px solid rgba(255,255,255,0.15)" }} />
                Available
              </div>
              <div style={{ display:"flex", alignItems:"center", gap:5, fontSize:11, color:"#94a3b8" }}>
                <div style={{ width:10, height:10, borderRadius:2, background:"rgba(198,12,48,0.2)", border:"1px solid rgba(198,12,48,0.5)" }} />
                Selected
              </div>
              <div style={{ display:"flex", alignItems:"center", gap:5, fontSize:11, color:"#94a3b8" }}>
                <div style={{ width:10, height:10, borderRadius:2, background:"rgba(100,116,139,0.15)", border:"1px solid rgba(100,116,139,0.3)" }} />
                Already used this season — cannot re-pick
              </div>
            </div>
          </div>
          <div style={{ maxHeight: m ? 300 : 480, overflowY:"auto" }}>
            {field.filter(p => p.player_name.toLowerCase().includes(searchPick.toLowerCase())).length === 0
              ? <div style={{ padding:20, textAlign:"center", color:"#475569", fontSize:13 }}>No golfers found</div>
              : field
                  .filter(p => p.player_name.toLowerCase().includes(searchPick.toLowerCase()))
                  .map((player, i) => {
                    const isSelected  = selectedPick === player.player_name;
                    const alreadyUsed = myPriorUsed.includes(normalizeForCompare(player.player_name));
                    const isCurrentPick = normalizeForCompare(player.player_name) === normalizeForCompare(myCurrentPick?.golfer_name);
                    const rowBg = isSelected
                      ? "rgba(198,12,48,0.12)"
                      : alreadyUsed && !isCurrentPick
                        ? "rgba(100,116,139,0.08)"
                        : i % 2 === 0 ? "rgba(255,255,255,0.01)" : "transparent";
                    const nameColor = isSelected
                      ? BILLS_WHITE
                      : alreadyUsed && !isCurrentPick
                        ? "#334155"
                        : "#94a3b8";
                    return (
                      <div key={player.id}
                        style={{ display:"flex", alignItems:"center", padding:"10px 16px", borderBottom:`1px solid rgba(0,51,141,0.08)`, background: rowBg, borderLeft: isSelected ? `3px solid ${BILLS_RED}` : alreadyUsed && !isCurrentPick ? "3px solid rgba(100,116,139,0.3)" : "3px solid transparent", cursor: isLocked || (alreadyUsed && !isCurrentPick) ? "default" : "pointer", opacity: alreadyUsed && !isCurrentPick ? 0.45 : 1 }}
                        onClick={() => {
                          setDetailPlayer(player);
                          if (isLocked) return;
                          if (alreadyUsed && !isCurrentPick) return; // block re-pick
                          setSelectedPick(isSelected ? "" : player.player_name);
                        }}>
                        <div style={{ width:44, fontFamily:"'DM Mono', monospace", fontSize:11, color: !player.owgr_rank ? "#334155" : player.owgr_rank <= 10 ? BILLS_RED : player.owgr_rank <= 50 ? "#4a90d9" : "#475569" }}>{player.owgr_rank ? `#${player.owgr_rank}` : "—"}</div>
                        <div style={{ flex:1, fontSize:13, color: nameColor, fontWeight: isSelected ? 600 : 400 }}>
                          {player.player_name}
                          {alreadyUsed && !isCurrentPick && <span style={{ fontSize:10, color:"#334155", marginLeft:6 }}>already used</span>}
                        </div>
                        {isSelected && <div style={{ fontSize:13, color:BILLS_RED, fontWeight:700 }}>✓</div>}
                      </div>
                    );
                  })
            }
          </div>
        </div>}

        {/* Arrow divider (desktop only) */}
        {isOpen && !m && (
          <div style={{ display:"flex", alignItems:"center", justifyContent:"center", paddingTop:180, flexShrink:0 }}>
            <div style={{ width:0, height:0, borderTop:"16px solid transparent", borderBottom:"16px solid transparent", borderLeft:`24px solid ${selectedPick ? BILLS_RED : BORDER}`, transition:"border-left-color 0.2s" }} />
          </div>
        )}

        {/* Right: golfer detail, current pick, prior picks */}
        <div style={{ flex: m ? "1 1 100%" : "1 1 0", display:"flex", flexDirection:"column", gap:12, minWidth:0 }}>
          {detailPlayer && <GolferDetail key={detailPlayer.dg_id || detailPlayer.player_name} player={detailPlayer} tournament={currentTournament} supabase={supabase} />}

          {/* This week's pick card */}
          <div style={{ background:"rgba(0,51,141,0.08)", border:`1px solid ${BORDER}`, borderRadius:16, overflow:"hidden" }}>
            <div style={{ padding:"14px 16px", borderBottom:`1px solid ${BORDER}`, display:"flex", alignItems:"center", gap:10 }}>
              <div style={{ width:4, height:16, background:BILLS_RED, borderRadius:2 }} />
              <span style={{ fontFamily:"'Playfair Display', serif", fontSize:14, color:BILLS_WHITE }}>This Week's Pick</span>
            </div>
            <div style={{ padding:16 }}>
              {selectedPick ? (
                <div style={{ display:"flex", alignItems:"center", gap:12, padding:"12px 16px", background:"rgba(198,12,48,0.1)", border:"1px solid rgba(198,12,48,0.25)", borderRadius:12 }}>
                  <div style={{ flex:1 }}>
                    <div style={{ fontSize:11, color:BILLS_RED, marginBottom:2 }}>SELECTED</div>
                    <div style={{ fontSize:18, color:BILLS_WHITE, fontWeight:700 }}>{selectedPick}</div>
                  </div>
                  {!isLocked && <button onClick={() => setSelectedPick("")} style={{ background:"transparent", border:"none", color:"#475569", cursor:"pointer", fontSize:18 }}>✕</button>}
                </div>
              ) : myCurrentPick ? (
                <div style={{ display:"flex", alignItems:"center", gap:12, padding:"12px 16px", background:"rgba(34,197,94,0.08)", border:"1px solid rgba(34,197,94,0.2)", borderRadius:12 }}>
                  <div style={{ flex:1 }}>
                    <div style={{ fontSize:11, color:"#22c55e", marginBottom:2 }}>CURRENT PICK</div>
                    <div style={{ fontSize:18, color:BILLS_WHITE, fontWeight:700 }}>{myCurrentPick.golfer_name}</div>
                    {!isLocked && <div style={{ fontSize:11, color:"#64748b", marginTop:2 }}>Click a golfer to change</div>}
                  </div>
                  <div style={{ fontSize:22 }}>✅</div>
                </div>
              ) : (
                <div style={{ padding:"20px 0", textAlign:"center", color:"#475569", fontSize:13 }}>
                  {isLocked ? "No pick submitted" : "← Click a golfer to select"}
                </div>
              )}
            </div>
          </div>

          {/* Prior picks list */}
          <div style={{ background:"rgba(0,51,141,0.08)", border:`1px solid ${BORDER}`, borderRadius:16, overflow:"hidden" }}>
            <div style={{ padding:"14px 16px", borderBottom:`1px solid ${BORDER}`, display:"flex", alignItems:"center", gap:10 }}>
              <div style={{ width:4, height:16, background:"#334155", borderRadius:2 }} />
              <span style={{ fontFamily:"'Playfair Display', serif", fontSize:14, color:"#64748b" }}>Prior Picks</span>
            </div>
            <div style={{ maxHeight:280, overflowY:"auto" }}>
              {myPriorPicks.length === 0
                ? <div style={{ padding:20, textAlign:"center", color:"#334155", fontSize:13 }}>No prior picks yet</div>
                : myPriorPicks.map(pick => {
                    const t = tournaments.find(t => t.week_number === pick.tournaments?.week_number);
                    return (
                      <div key={pick.id} style={{ display:"flex", alignItems:"center", padding:"10px 16px", borderBottom:`1px solid rgba(0,51,141,0.06)`, opacity:0.5 }}>
                        <div style={{ width:40, fontFamily:"'DM Mono', monospace", fontSize:11, color:"#475569" }}>W{pick.tournaments?.week_number}</div>
                        <div style={{ flex:1 }}>
                          <div style={{ fontSize:13, color:"#64748b", fontWeight:500 }}>{pick.golfer_name}</div>
                          <div style={{ fontSize:11, color:"#334155" }}>{t?.name || pick.tournaments?.name}</div>
                        </div>
                        <div style={{ fontFamily:"'DM Mono', monospace", fontSize:12, color: Number(pick.earnings || 0) > 0 ? "#22c55e" : "#334155" }}>
                          {Number(pick.earnings || 0) > 0 ? `$${(Number(pick.earnings)/1000).toFixed(0)}K` : "—"}
                        </div>
                      </div>
                    );
                  })
              }
            </div>
          </div>
        </div>
      </div>

      {/* Submit pick button */}
      {isOpen && (
        <button onClick={submitPick}
          disabled={!selectedPick}
          style={{ width:"100%", background: selectedPick ? BILLS_RED : "rgba(255,255,255,0.06)", border:"none", borderRadius:12, padding:"16px", color: selectedPick ? BILLS_WHITE : "#475569", fontFamily:"'DM Sans', sans-serif", fontSize:15, fontWeight:700, cursor: selectedPick ? "pointer" : "default", letterSpacing:"0.04em", transition:"background 0.2s" }}>
          {selectedPick ? `⛳ Submit ${selectedPick} as My Week ${currentTournament.week_number} Pick →` : "Select a golfer from the list"}
        </button>
      )}
    </div>
  );
}
