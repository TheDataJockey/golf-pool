// ============================================================
// Schedule.jsx — the "Schedule" tab
// ------------------------------------------------------------
// Lists every tournament in the season, showing whether each
// one is LIVE, DONE (picks were made), SKIPPED (no picks made,
// even though it's over), or UPCOMING.
//
// This is a READ-ONLY view — tournament rows (dates, purse,
// etc.) are managed directly in Supabase, not through this app.
// ============================================================
import { BORDER, BILLS_RED, BILLS_WHITE } from "../../lib/constants.js";
import { fmt } from "../../lib/format.js";
import { previousWinnerName } from "../../lib/golfHistory.js";
import { tournamentEnd } from "../../lib/scoring.js";

// Props:
//   tournaments — full tournament schedule
//   picks       — every pick made all season (used to tell DONE from SKIPPED)
//   m           — true when viewing on a mobile-sized screen
export default function Schedule({ tournaments, picks, golfEvents, m }) {
  const today = new Date();

  return (
    <div style={{ display:"flex", flexDirection:"column", gap:8 }}>
      {/* Column headers — desktop only, mobile uses cards instead */}
      {!m && (
        <div style={{ display:"grid", gridTemplateColumns:"48px 1fr 120px 90px 150px 100px", gap:16, padding:"8px 20px", marginBottom:4 }}>
          {["WK","TOURNAMENT / COURSE","DATES","PURSE","PREV. WINNER","STATUS"].map(h => (
            <div key={h} style={{ fontSize:10, color:"#475569", letterSpacing:"0.1em", fontWeight:600 }}>{h}</div>
          ))}
        </div>
      )}
      {tournaments.map(t => {
        const startDate  = t.start_date ? new Date(t.start_date + 'T00:00:00') : null;
        const endDate    = t.end_date   ? tournamentEnd(t) : null;
        const isCompleted= endDate && endDate < today;
        const isCurrent  = startDate && endDate && startDate <= today && endDate >= today;
        const isUpcoming = startDate && startDate > today;
        const hasPicks   = picks.some(p => p.tournaments?.week_number === t.week_number);
        const prevWinner = previousWinnerName(t, golfEvents) || "—";
        const skippedPool = t.counts === false;

        return m ? (
          // Mobile: compact card
          <div key={t.id} style={{ background: isCurrent ? "rgba(198,12,48,0.06)" : "rgba(0,51,141,0.05)", border:`1px solid ${isCurrent ? "rgba(198,12,48,0.25)" : BORDER}`, borderRadius:12, padding:"12px 16px", opacity: skippedPool ? 0.45 : 1 }}>
            <div style={{ display:"flex", justifyContent:"space-between", alignItems:"flex-start", marginBottom:6 }}>
              <div style={{ flex:1 }}>
                <div style={{ display:"flex", alignItems:"center", gap:8, marginBottom:3 }}>
                  <span style={{ fontFamily:"'DM Mono', monospace", fontSize:11, color: isCurrent ? BILLS_RED : "#475569", background:"rgba(0,51,141,0.15)", padding:"2px 6px", borderRadius:4 }}>W{t.week_number}</span>
                  {isCurrent  && <span style={{ fontSize:10, background:"rgba(198,12,48,0.15)", color:BILLS_RED,   borderRadius:20, padding:"2px 8px", fontWeight:700 }}>🔴 LIVE</span>}
                  {isCompleted && hasPicks  && <span style={{ fontSize:10, background:"rgba(0,51,141,0.2)", color:"#4a90d9", borderRadius:20, padding:"2px 8px" }}>✓ Done</span>}
                  {isCompleted && !hasPicks && <span style={{ fontSize:10, color:"#334155" }}>Skipped</span>}
                  {isUpcoming  && <span style={{ fontSize:10, color:"#475569" }}>Upcoming</span>}
                </div>
                <div style={{ fontSize:13, color:BILLS_WHITE, fontWeight:500 }}>{t.name}</div>
                {skippedPool && <div style={{ fontSize:11, color:"#64748b", marginTop:2 }}>doesn't count in this pool</div>}
                <div style={{ fontSize:11, color:"#475569", marginTop:2 }}>
                  {startDate ? startDate.toLocaleDateString("en-US", { month:"short", day:"numeric" }) : "TBD"} – {endDate ? endDate.toLocaleDateString("en-US", { month:"short", day:"numeric" }) : "TBD"}
                </div>
              </div>
              <div style={{ textAlign:"right", flexShrink:0 }}>
                <div style={{ fontFamily:"'DM Mono', monospace", fontSize:12, color:"#4a90d9", fontWeight:600 }}>{fmt(t.purse || 0)}</div>
                <div style={{ fontSize:11, color:"#64748b", marginTop:2 }}>{prevWinner}</div>
              </div>
            </div>
          </div>
        ) : (
          // Desktop: full grid row
          <div key={t.id} style={{ display:"grid", gridTemplateColumns:"48px 1fr 120px 90px 150px 100px", gap:16, padding:"14px 20px", background: isCurrent ? "rgba(198,12,48,0.06)" : "rgba(0,51,141,0.05)", border:`1px solid ${isCurrent ? "rgba(198,12,48,0.25)" : BORDER}`, borderRadius:12, alignItems:"center", opacity: skippedPool ? 0.45 : 1 }}>
            <div style={{ width:36, height:36, borderRadius:8, background: isCompleted && hasPicks ? "rgba(198,12,48,0.15)" : isCurrent ? "rgba(198,12,48,0.2)" : "rgba(0,51,141,0.15)", border:`1px solid ${(isCompleted && hasPicks) || isCurrent ? "rgba(198,12,48,0.3)" : BORDER}`, display:"flex", alignItems:"center", justifyContent:"center", fontFamily:"'DM Mono', monospace", fontSize:13, fontWeight:600, color:(isCompleted && hasPicks) || isCurrent ? BILLS_RED : "#475569" }}>{t.week_number}</div>
            <div>
              <div style={{ fontSize:13, color:BILLS_WHITE, fontWeight:500, marginBottom:2 }}>{t.name}</div>
              <div style={{ fontSize:11, color:"#475569" }}>{skippedPool ? "doesn't count in this pool" : t.course}</div>
            </div>
            <div style={{ fontFamily:"'DM Mono', monospace", fontSize:11, color:"#64748b" }}>
              {startDate ? startDate.toLocaleDateString("en-US", { month:"short", day:"numeric" }) : "TBD"} – {endDate ? endDate.toLocaleDateString("en-US", { month:"short", day:"numeric" }) : "TBD"}
            </div>
            <div style={{ fontFamily:"'DM Mono', monospace", fontSize:12, color:"#4a90d9", fontWeight:600 }}>{fmt(t.purse || 0)}</div>
            <div style={{ fontSize:12, color:"#64748b" }}>{prevWinner}</div>
            <div>
              {isCurrent   && <span style={{ fontSize:10, background:"rgba(198,12,48,0.15)", color:BILLS_RED,   borderRadius:20, padding:"3px 10px", fontWeight:700 }}>🔴 LIVE</span>}
              {isCompleted && hasPicks  && <span style={{ fontSize:10, background:"rgba(0,51,141,0.2)", color:"#4a90d9", borderRadius:20, padding:"3px 10px", fontWeight:600 }}>✓ DONE</span>}
              {isCompleted && !hasPicks && <span style={{ fontSize:10, background:"rgba(255,255,255,0.04)", color:"#334155", borderRadius:20, padding:"3px 10px" }}>SKIPPED</span>}
              {isUpcoming  && <span style={{ fontSize:10, background:"rgba(255,255,255,0.04)", color:"#475569", borderRadius:20, padding:"3px 10px" }}>UPCOMING</span>}
            </div>
          </div>
        );
      })}
    </div>
  );
}
