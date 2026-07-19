// ============================================================
// TiebreakerModal.jsx
// ------------------------------------------------------------
// A pop-up shown after a Mookie's Pool member stages their 5
// golfer picks and clicks "Submit All 5." It asks them to
// predict the tournament's winning score (relative to par) —
// this "tiebreaker" is only used to break ties in the final
// standings, it doesn't affect normal scoring.
// ============================================================
import { BORDER, BILLS_RED, BILLS_WHITE } from "../lib/constants.js";

// Props:
//   tournament       — the tournament these picks are for (shown in the header)
//   pendingPicks     — the 5 staged golfer picks being confirmed
//   tiebreakerValue  — the text currently typed in the score field
//   setTiebreakerValue — updates that value as the user types/steps it
//   onCancel         — closes the modal without saving anything
//   onSubmit         — saves all 5 picks (with the tiebreaker attached)
//                      to Supabase; this component doesn't talk to
//                      Supabase directly, it just calls this prop
export default function TiebreakerModal({ tournament, pendingPicks, tiebreakerValue, setTiebreakerValue, onCancel, onSubmit }) {
  return (
    <div
      style={{ position:"fixed", inset:0, background:"rgba(0,0,0,0.85)", zIndex:2000, display:"flex", alignItems:"center", justifyContent:"center", padding:20 }}
      // Clicking the dark overlay (but not the card itself) cancels,
      // same as clicking the Cancel button.
      onClick={e => { if (e.target === e.currentTarget) onCancel(); }}>
      <div style={{ background:"#071128", border:`1px solid ${BORDER}`, borderRadius:20, width:"100%", maxWidth:420, overflow:"hidden" }}>

        {/* Tournament logo / name header */}
        <div style={{ background:"rgba(0,51,141,0.2)", padding:"28px 24px", textAlign:"center", borderBottom:`1px solid ${BORDER}` }}>
          {tournament.logo_url
            ? <img src={tournament.logo_url} alt={tournament.name} style={{ maxHeight:80, maxWidth:200, objectFit:"contain", marginBottom:16 }} />
            : <div style={{ fontSize:40, marginBottom:12 }}>🏆</div>
          }
          <div style={{ fontFamily:"'Playfair Display', serif", fontSize:18, color:BILLS_WHITE, marginBottom:4 }}>{tournament.name}</div>
          <div style={{ fontSize:12, color:"#64748b" }}>Tiebreaker Entry</div>
        </div>

        <div style={{ padding:28 }}>
          {/* Summary of staged picks */}
          <div style={{ marginBottom:20 }}>
            <div style={{ fontSize:11, color:"#64748b", letterSpacing:"0.08em", marginBottom:10 }}>YOUR 5 PICKS</div>
            <div style={{ display:"flex", flexWrap:"wrap", gap:6 }}>
              {pendingPicks.map(pick => (
                <span key={pick.golfer_name} style={{ fontSize:12, background:"rgba(198,12,48,0.1)", border:"1px solid rgba(198,12,48,0.25)", borderRadius:20, padding:"4px 12px", color:BILLS_WHITE }}>
                  {pick.golfer_name}
                </span>
              ))}
            </div>
          </div>

          {/* Tiebreaker score input (stepper + number field) */}
          <div style={{ marginBottom:24 }}>
            <div style={{ fontSize:13, color:BILLS_WHITE, fontWeight:600, marginBottom:6 }}>Winning Score (Relative to Par)</div>
            <div style={{ fontSize:12, color:"#64748b", marginBottom:12 }}>
              Enter your prediction for the winning score (e.g. -18 for 18 under par). Used as tiebreaker only.
            </div>
            <div style={{ display:"flex", alignItems:"center", gap:12 }}>
              <div style={{ display:"flex", gap:8 }}>
                <button onClick={() => setTiebreakerValue(prev => prev === "" ? "-1" : String(Number(prev) - 1))}
                  style={{ width:40, height:40, background:"rgba(255,255,255,0.06)", border:`1px solid ${BORDER}`, borderRadius:8, color:BILLS_WHITE, fontSize:20, cursor:"pointer" }}>−</button>
                <input type="number" value={tiebreakerValue} onChange={e => setTiebreakerValue(e.target.value)} placeholder="e.g. -18"
                  style={{ width:100, background:"rgba(255,255,255,0.06)", border:`1px solid ${BORDER}`, borderRadius:8, padding:"10px 14px", color:BILLS_WHITE, fontSize:18, fontFamily:"'DM Mono', monospace", outline:"none", textAlign:"center" }} />
                <button onClick={() => setTiebreakerValue(prev => prev === "" ? "1" : String(Number(prev) + 1))}
                  style={{ width:40, height:40, background:"rgba(255,255,255,0.06)", border:`1px solid ${BORDER}`, borderRadius:8, color:BILLS_WHITE, fontSize:20, cursor:"pointer" }}>+</button>
              </div>
              <div style={{ fontSize:13, color:"#64748b" }}>
                {tiebreakerValue !== ""
                  ? Number(tiebreakerValue) < 0 ? `${tiebreakerValue} under par`
                    : Number(tiebreakerValue) === 0 ? "Even par"
                    : `+${tiebreakerValue} over par`
                  : ""}
              </div>
            </div>
          </div>

          {/* Cancel / Submit */}
          <div style={{ display:"flex", gap:10 }}>
            <button onClick={onCancel}
              style={{ flex:1, background:"rgba(255,255,255,0.06)", border:`1px solid ${BORDER}`, borderRadius:10, padding:"12px", color:"#64748b", fontFamily:"'DM Sans', sans-serif", fontSize:14, cursor:"pointer" }}>
              Cancel
            </button>
            <button
              disabled={tiebreakerValue === ""}
              onClick={onSubmit}
              style={{ flex:2, background: tiebreakerValue !== "" ? BILLS_RED : "rgba(255,255,255,0.06)", border:"none", borderRadius:10, padding:"12px", color: tiebreakerValue !== "" ? BILLS_WHITE : "#475569", fontFamily:"'DM Sans', sans-serif", fontSize:14, fontWeight:700, cursor: tiebreakerValue !== "" ? "pointer" : "default" }}>
              ⛳ Submit Picks & Tiebreaker →
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
