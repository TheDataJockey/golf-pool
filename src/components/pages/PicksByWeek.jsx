// ============================================================
// PicksByWeek.jsx — the "Picks by Week" tab
// ------------------------------------------------------------
// Shows one card per tournament that's had picks submitted,
// newest week first, with everyone's pick and earnings for that
// week sorted best-to-worst.
// ============================================================
import { BORDER, BILLS_RED, BILLS_WHITE } from "../../lib/constants.js";
import { fmt, fmtFull } from "../../lib/format.js";
import Avatar from "../Avatar.jsx";

// Props:
//   tournaments — full tournament schedule
//   picks       — every pick made all season
//   baggers     — full bagger list (for avatars)
//   m           — true when viewing on a mobile-sized screen
export default function PicksByWeek({ tournaments, picks, baggers, m }) {
  return (
    <div style={{ display:"flex", flexDirection:"column", gap:16 }}>
      {tournaments
        // Only show weeks that actually have picks in them
        .filter(t => picks.some(p => p.tournaments?.week_number === t.week_number))
        .sort((a,b) => b.week_number - a.week_number)
        .map(t => (
          <div key={t.id} style={{ background:"rgba(0,51,141,0.08)", border:`1px solid ${BORDER}`, borderRadius:16, overflow:"hidden", opacity: t.counts === false ? 0.45 : 1 }}>
            <div style={{ padding: m ? "12px 16px" : "14px 24px", borderBottom:`1px solid ${BORDER}`, background:"rgba(0,51,141,0.1)" }}>
              <div style={{ fontFamily:"'Playfair Display', serif", fontSize: m ? 14 : 15, color:BILLS_WHITE }}>{t.name}</div>
              <div style={{ fontSize:11, color:"#64748b", marginTop:2 }}>Week {t.week_number} · {fmt(t.purse || 0)}{t.counts === false ? " · doesn't count in this pool" : ""}</div>
            </div>
            <div style={{ padding:8 }}>
              {picks
                .filter(p => p.tournaments?.week_number === t.week_number)
                .sort((a,b) => Number(b.earnings || 0) - Number(a.earnings || 0))
                .map((pick, i) => {
                  const bagger = baggers.find(b => b.name === pick.profiles?.name);
                  const bi     = baggers.findIndex(b => b.name === pick.profiles?.name);
                  return (
                    <div key={pick.id} style={{ display:"flex", alignItems:"center", padding: m ? "8px 12px" : "10px 16px", borderRadius:8, gap:10, background: i === 0 ? "rgba(198,12,48,0.05)" : "transparent" }}>
                      <div style={{ width:20, fontFamily:"'DM Mono', monospace", fontSize:11, color: i === 0 ? BILLS_RED : "#475569" }}>#{i+1}</div>
                      {bagger && <Avatar bagger={bagger} size={26} i={bi} />}
                      <div style={{ width: m ? 50 : 60, fontSize:13, color:BILLS_WHITE, fontWeight:500 }}>{pick.profiles?.name}</div>
                      <div style={{ flex:1, fontSize: m ? 12 : 13, color:"#64748b" }}>{pick.golfer_name}</div>
                      <div style={{ display:"flex", flexDirection:"column", alignItems:"flex-end", gap:2 }}>
                        <div style={{ fontFamily:"'DM Mono', monospace", fontSize: m ? 11 : 13, color: Number(pick.earnings || 0) > 500000 ? BILLS_RED : "#64748b" }}>
                          {m ? fmt(Number(pick.earnings || 0)) : fmtFull(Number(pick.earnings || 0))}
                        </div>
                        {pick.finish_position && (
                          <div style={{ fontSize:10, color: pick.finish_position <= 10 ? "#22c55e" : "#475569", fontFamily:"'DM Mono', monospace" }}>
                            {pick.finish_position === 1 ? "🏆 1st" : `T${pick.finish_position}`}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })
              }
            </div>
          </div>
        ))
      }
    </div>
  );
}
