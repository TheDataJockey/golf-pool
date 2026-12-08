// ============================================================
// ThisWeek.jsx — the "This Week" tab
// ------------------------------------------------------------
// Shows a banner for the current (or next upcoming) tournament,
// plus the full golfer field for that tournament with live
// leaderboard data, searchable and sortable. Also lets Kyle (or
// anyone) export the field to a CSV file for use in Excel.
// ============================================================
import { useState } from "react";
import { BORDER, BILLS_RED, BILLS_WHITE } from "../../lib/constants.js";
import { tournamentEnd } from "../../lib/scoring.js";

// Props:
//   tournaments — full tournament schedule
//   field       — this week's golfer field (weekly_field table)
//   picks       — every pick made all season (used to show "picked by")
//   m           — true when viewing on a mobile-sized screen
export default function ThisWeek({ tournaments, field, picks, m }) {
  // Search box text and which column the field table is sorted by.
  // These live here (not in App.jsx) because nothing outside this
  // page ever needs to know about them.
  const [fieldSearch, setFieldSearch] = useState("");
  const [fieldSort,   setFieldSort]   = useState("position");
  // On mobile, tapping a golfer's row expands it to reveal the columns
  // that don't fit on a phone screen (thru/round scores/picked by).
  // Only one row can be expanded at a time — holds that player's id,
  // or null if none is expanded.
  const [expandedPlayerId, setExpandedPlayerId] = useState(null);

  const today = new Date();

  // Finds the tournament to show in the banner: prefer a currently
  // in-progress "pool event" tournament, then any in-progress
  // tournament (in case is_pool_event hasn't been set for it yet),
  // then fall back to the next upcoming pool event if nothing is
  // live right now.
  const current =
    tournaments.find(t => {
      const s = new Date(t.start_date + 'T00:00:00'), e = tournamentEnd(t);
      return s <= today && e >= today && t.is_pool_event !== false;
    }) ||
    tournaments.find(t => {
      const s = new Date(t.start_date + 'T00:00:00'), e = tournamentEnd(t);
      return s <= today && e >= today;
    });
  const upcoming = !current && tournaments.find(t => {
    if (!t.start_date) return false;
    const s = new Date(t.start_date + 'T00:00:00');
    return s > today && t.is_pool_event !== false;
  });
  const display = current || upcoming;
  const isLive = !!current;
  const doesNotCount = display?.counts === false;

  // This same "which tournament is the current pool event" lookup
  // is needed again below for the field table (to know who picked
  // whom) and for the CSV export — each spot repeats the search
  // rather than sharing one variable, since they run in slightly
  // different places in this component. Behavior stays identical
  // to how the app already worked; nothing here changes results.
  function findCurrentWeek() {
    return tournaments.find(t => {
      const s = new Date(t.start_date + 'T00:00:00'), e = tournamentEnd(t);
      return s <= today && e >= today && t.is_pool_event !== false;
    }) || tournaments.find(t => {
      const s = new Date(t.start_date + 'T00:00:00'), e = tournamentEnd(t);
      return s <= today && e >= today;
    });
  }

  // Builds a CSV (comma-separated values) file from the current
  // field data and triggers a browser download — this is how
  // "Export" gets the data into Excel/Google Sheets.
  function handleExport() {
    const headers = [
      "Player Name", "Datagolf Name", "OWGR Rank", "Amateur",
      "Position", "Total To Par", "Thru", "R1", "R2", "R3", "R4",
      "Event Name", "Picked By"
    ];
    const currentWeek = findCurrentWeek();
    const rows = field.map(player => {
      const pickedBy = currentWeek
        ? picks
            .filter(p => p.tournaments?.week_number === currentWeek.week_number && p.golfer_name?.toLowerCase() === player.player_name?.toLowerCase())
            .map(p => p.profiles?.name)
            .join(", ")
        : "";
      const fmtScore = (v) => v === null || v === undefined ? "" : v === 0 ? "E" : v > 0 ? `+${v}` : String(v);
      const fmtPos   = (v) => v === null || v === undefined || v === 0 ? "" : v === 80 ? "CUT" : `T${v}`;
      return [
        player.player_name,
        player.datagolf_name,
        player.owgr_rank || "",
        player.amateur ? "Yes" : "No",
        fmtPos(player.current_position),
        fmtScore(player.total_to_par),
        player.thru === 18 ? "F" : player.thru || "",
        fmtScore(player.r1),
        fmtScore(player.r2),
        fmtScore(player.r3),
        fmtScore(player.r4),
        player.event_name || "",
        pickedBy,
      // Wrap every field in quotes and escape any quote characters
      // inside it, so commas/quotes in a name don't break the CSV.
      ].map(v => `"${String(v).replace(/"/g, '""')}"`).join(",");
    });
    const csv      = [headers.join(","), ...rows].join("\n");
    const blob     = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url      = URL.createObjectURL(blob);
    const link     = document.createElement("a");
    const filename = `${currentWeek?.name || "field"}_field_${new Date().toISOString().split("T")[0]}.csv`;
    link.setAttribute("href", url);
    link.setAttribute("download", filename);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }

  return (
    <div style={{ display:"flex", flexDirection:"column", gap:16 }}>

      {/* Tournament banner — shows for active OR upcoming tournament, pool events only */}
      {!display ? (
        <div style={{ background:"rgba(0,51,141,0.08)", border:`1px solid ${BORDER}`, borderRadius:16, padding:"20px" }}>
          <div style={{ fontSize:13, color:"#64748b" }}>No tournament currently in progress.</div>
        </div>
      ) : (() => {
        const startDate = display.start_date ? new Date(display.start_date).toLocaleDateString("en-US", { month:"short", day:"numeric" }) : null;
        const endDate   = display.end_date   ? new Date(display.end_date).toLocaleDateString("en-US",   { month:"short", day:"numeric" }) : null;
        return (
          <div style={{ background: isLive ? "rgba(198,12,48,0.08)" : "rgba(0,51,141,0.08)", border: isLive ? "1px solid rgba(198,12,48,0.25)" : `1px solid ${BORDER}`, borderRadius:16, padding: m ? "16px" : "20px 28px" }}>
            <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", flexWrap:"wrap", gap:12 }}>
              <div>
                <div style={{ fontSize:11, color: isLive ? BILLS_RED : "#4a90d9", letterSpacing:"0.1em", fontWeight:700, marginBottom:6 }}>
                  {isLive ? "🔴 LIVE THIS WEEK" : `📅 COMING UP — WEEK ${display.week_number}`}
                </div>
                <div style={{ fontFamily:"'Playfair Display', serif", fontSize: m ? 18 : 22, color:BILLS_WHITE, marginBottom:4 }}>{display.name}</div>
                {doesNotCount && <div style={{ fontSize:12, color:"#64748b", marginBottom:4 }}>doesn't count in this pool</div>}
                <div style={{ fontSize:12, color:"#64748b" }}>
                  {display.course}{startDate && endDate ? ` · ${startDate} – ${endDate}` : ""}
                </div>
              </div>
              <div style={{ display:"flex", gap:20 }}>
                <div style={{ textAlign:"center" }}>
                  <div style={{ fontSize:11, color:"#475569", marginBottom:4 }}>PURSE</div>
                  <div style={{ fontFamily:"'DM Mono', monospace", fontSize:15, color:"#4a90d9", fontWeight:700 }}>${(display.purse/1000000).toFixed(1)}M</div>
                </div>
                <div style={{ textAlign:"center" }}>
                  <div style={{ fontSize:11, color:"#475569", marginBottom:4 }}>FIELD</div>
                  <div style={{ fontFamily:"'DM Mono', monospace", fontSize:15, color:BILLS_WHITE, fontWeight:700 }}>{field.length}</div>
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Field table with search + sort */}
      <div style={{ background:"rgba(0,51,141,0.08)", border:`1px solid ${BORDER}`, borderRadius:16, overflow:"hidden" }}>
        <div style={{ padding:"14px 16px", borderBottom:`1px solid ${BORDER}` }}>
          <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", marginBottom:12 }}>
            <div style={{ display:"flex", alignItems:"center", gap:10 }}>
              <div style={{ width:4, height:18, background:BILLS_RED, borderRadius:2 }} />
              <span style={{ fontFamily:"'Playfair Display', serif", fontSize:15, color:BILLS_WHITE }}>This Week's Field</span>
            </div>
            <div style={{ display:"flex", alignItems:"center", gap:10 }}>
              <div style={{ fontSize:11, color:"#475569" }}>{field.length} players</div>
              <button onClick={handleExport}
                style={{ background:"rgba(0,51,141,0.2)", border:`1px solid ${BORDER}`, borderRadius:8, padding:"5px 12px", color:"#94a3b8", fontSize:11, cursor:"pointer", fontFamily:"'DM Sans', sans-serif", fontWeight:600, display:"flex", alignItems:"center", gap:5 }}>
                📥 Export
              </button>
            </div>
          </div>
          <input value={fieldSearch} onChange={e => setFieldSearch(e.target.value)} placeholder="Search golfers..."
            style={{ width:"100%", background:"rgba(255,255,255,0.06)", border:`1px solid ${BORDER}`, borderRadius:8, padding:"8px 12px", color:BILLS_WHITE, fontSize:13, fontFamily:"'DM Sans', sans-serif", outline:"none", marginBottom:10, boxSizing:"border-box" }} />
          <div style={{ display:"flex", gap:6, flexWrap:"wrap" }}>
            {[
              { id:"position", label:"Leaderboard" },
              { id:"owgr",     label:"World Ranking" },
              { id:"name",     label:"Name" },
              { id:"picked",   label:"Picked By" },
            ].map(s => (
              <button key={s.id} onClick={() => setFieldSort(s.id)}
                style={{ background: fieldSort === s.id ? "rgba(198,12,48,0.15)" : "rgba(255,255,255,0.04)", border:`1px solid ${fieldSort === s.id ? "rgba(198,12,48,0.4)" : BORDER}`, borderRadius:8, padding:"5px 12px", color: fieldSort === s.id ? BILLS_RED : "#64748b", fontSize:11, cursor:"pointer", fontFamily:"'DM Sans', sans-serif", fontWeight: fieldSort === s.id ? 600 : 400 }}>
                {s.label}
              </button>
            ))}
          </div>
        </div>

        {/* Column headers. Mobile gets one extra narrow column at the end
            for the expand/collapse chevron. */}
        <div style={{ display:"grid", gridTemplateColumns: m ? "50px 1fr 55px 45px 16px" : "60px 1fr 60px 55px 55px 55px 55px 55px 55px 120px", gap: m ? 6 : 10, padding:"10px 24px", borderBottom:`1px solid rgba(0,51,141,0.15)`, alignItems:"center" }}>
          {(m ? ["OWGR","PLAYER","POS","TOT",""] : ["OWGR","PLAYER","POS","TOT","THRU","R1","R2","R3","R4","PICKED BY"]).map((h, i) => (
            <div key={h || `col-${i}`} style={{ fontSize:10, color:"#475569", letterSpacing:"0.08em", fontWeight:600, textAlign: h === "OWGR" || h === "PLAYER" ? "left" : "center" }}>{h}</div>
          ))}
        </div>

        {/* Field rows */}
        <div style={{ maxHeight: m ? 500 : 600, overflowY:"auto" }}>
          {(() => {
            const currentWeek = findCurrentWeek();
            // Annotate each field player with who (if anyone) picked them this week
            let displayField = field
              .filter(p => p.player_name.toLowerCase().includes(fieldSearch.toLowerCase()))
              .map(player => {
                const pickedBy = currentWeek
                  ? picks
                      .filter(p => p.tournaments?.week_number === currentWeek.week_number && p.golfer_name?.toLowerCase() === player.player_name?.toLowerCase())
                      .map(p => p.profiles?.name)
                      .join(", ")
                  : "";
                return { ...player, pickedBy };
              });

            if (fieldSort === "name")     displayField.sort((a,b) => a.player_name.localeCompare(b.player_name));
            else if (fieldSort === "position") displayField.sort((a,b) => {
              // Sort by current leaderboard position ascending.
              // Players with no position yet (0 or null) go to the bottom.
              // If neither player has a position yet, fall back to OWGR rank
              // so the list isn't random during pre-tournament or between rounds.
              const posA = a.current_position && a.current_position > 0 ? a.current_position : null;
              const posB = b.current_position && b.current_position > 0 ? b.current_position : null;
              if (posA !== null && posB !== null) return posA - posB;
              if (posA !== null) return -1;
              if (posB !== null) return 1;
              return (a.owgr_rank || 9999) - (b.owgr_rank || 9999);
            });
            else if (fieldSort === "picked") displayField.sort((a,b) => {
              if (a.pickedBy && !b.pickedBy) return -1;
              if (!a.pickedBy && b.pickedBy) return 1;
              return 0;
            });

            if (displayField.length === 0)
              return <div style={{ padding:40, textAlign:"center", color:"#475569", fontSize:14 }}>No golfers found</div>;

            // Shared row-color logic (used by both the round-score cells
            // in the desktop columns and the expanded mobile detail panel).
            const roundColor = (r) => r !== null && r < 0 ? "#22c55e" : r > 0 ? "#ef4444" : "#64748b";
            const roundText  = (r) => r !== null && r !== undefined ? (r > 0 ? `+${r}` : r === 0 ? "E" : r) : "—";

            return displayField.map((player, i) => {
              const isExpanded = expandedPlayerId === player.id;
              return (
              <div key={player.id}>
                <div
                  onClick={m ? () => setExpandedPlayerId(isExpanded ? null : player.id) : undefined}
                  style={{ display:"grid", gridTemplateColumns: m ? "50px 1fr 55px 45px 16px" : "60px 1fr 60px 55px 55px 55px 55px 55px 55px 100px", gap: m ? 6 : 10, padding: m ? "8px 16px" : "10px 24px", borderBottom: m && isExpanded ? "none" : "1px solid rgba(0,51,141,0.06)", background: isExpanded ? "rgba(198,12,48,0.06)" : player.pickedBy ? "rgba(198,12,48,0.05)" : i % 2 === 0 ? "rgba(255,255,255,0.01)" : "transparent", alignItems:"center", cursor: m ? "pointer" : "default" }}>
                  <div style={{ fontFamily:"'DM Mono', monospace", fontSize: m ? 11 : 12, color: !player.owgr_rank ? "#334155" : player.owgr_rank <= 10 ? BILLS_RED : player.owgr_rank <= 50 ? "#4a90d9" : "#475569" }}>{player.owgr_rank ? `#${player.owgr_rank}` : "—"}</div>
                  <div style={{ fontSize: m ? 12 : 13, color: player.pickedBy ? BILLS_WHITE : "#94a3b8", fontWeight: player.pickedBy ? 600 : 400 }}>
                    {player.player_name}
                    {player.amateur && <span style={{ fontSize:10, color:"#475569", marginLeft:4 }}>(A)</span>}
                  </div>
                  <div style={{ fontFamily:"'DM Mono', monospace", fontSize:11, color: player.current_position && player.current_position <= 10 ? BILLS_RED : "#64748b", textAlign:"center" }}>
                    {player.current_position ? `T${player.current_position}` : "—"}
                  </div>
                  <div style={{ fontFamily:"'DM Mono', monospace", fontSize:11, color: player.total_to_par < 0 ? "#22c55e" : player.total_to_par > 0 ? "#ef4444" : player.total_to_par === 0 ? "#64748b" : "#475569", textAlign:"center" }}>
                    {player.total_to_par !== null && player.total_to_par !== undefined
                      ? player.total_to_par > 0 ? `+${player.total_to_par}` : player.total_to_par === 0 ? "E" : player.total_to_par
                      : "—"}
                  </div>
                  {m && (
                    <div style={{ fontSize:10, color: isExpanded ? BILLS_RED : "#475569", textAlign:"center" }}>{isExpanded ? "▴" : "▾"}</div>
                  )}
                  {!m && <>
                    <div style={{ fontFamily:"'DM Mono', monospace", fontSize:11, color:"#64748b", textAlign:"center" }}>
                      {player.thru !== null && player.thru !== undefined ? (player.thru === 18 ? "F" : `${player.thru}`) : "—"}
                    </div>
                    {[player.r1, player.r2, player.r3, player.r4].map((r, ri) => (
                      <div key={ri} style={{ fontFamily:"'DM Mono', monospace", fontSize:11, color: roundColor(r), textAlign:"center" }}>
                        {roundText(r)}
                      </div>
                    ))}
                    <div style={{ fontSize:12, color:BILLS_RED, fontWeight:600, textAlign:"center" }}>{player.pickedBy || ""}</div>
                  </>}
                </div>

                {/* Expanded detail panel — mobile only, one row at a time */}
                {m && isExpanded && (
                  <div style={{ display:"flex", flexWrap:"wrap", gap:14, padding:"8px 16px 10px 62px", background:"rgba(198,12,48,0.03)", borderBottom:"1px solid rgba(0,51,141,0.06)", fontFamily:"'DM Mono', monospace", fontSize:11 }}>
                    <span style={{ color:"#64748b" }}>THRU {player.thru !== null && player.thru !== undefined ? (player.thru === 18 ? "F" : player.thru) : "—"}</span>
                    {[player.r1, player.r2, player.r3, player.r4].map((r, ri) => (
                      <span key={ri} style={{ color: roundColor(r) }}>R{ri + 1} {roundText(r)}</span>
                    ))}
                    {player.pickedBy && <span style={{ color:BILLS_RED, fontFamily:"'DM Sans', sans-serif", fontWeight:600 }}>Picked by {player.pickedBy}</span>}
                  </div>
                )}
              </div>
              );
            });
          })()}
        </div>
      </div>
    </div>
  );
}
