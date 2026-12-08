// ============================================================
// Dashboard.jsx — the "Dashboard" tab
// ------------------------------------------------------------
// The main pool's home screen: season stat cards, the season
// leaderboard, an earnings-by-bagger bar chart, a week-by-week
// earnings trend line chart, and a full weekly breakdown table.
//
// All the numbers here come from `picks` (every pick made all
// season) — this component doesn't talk to Supabase directly,
// it just displays data that App.jsx already fetched.
// ============================================================
import {
  BarChart, Bar, Cell, XAxis, YAxis, Tooltip, ResponsiveContainer,
  LineChart, Line, CartesianGrid, Legend
} from "recharts";
import { BILLS_BLUE, BILLS_RED, BILLS_WHITE, BG2, BORDER, COLORS } from "../../lib/constants.js";
import { fmt, fmtFull } from "../../lib/format.js";
import { computeSeasonTotals } from "../../lib/scoring.js";
import Avatar from "../Avatar.jsx";

// Props:
//   baggers       — every bagger, active or not (used to look up
//                    avatars for the leaderboard, and for season
//                    totals — someone's past earnings don't
//                    disappear just because they went inactive)
//   activeBaggers — only currently-active baggers. Used for the
//                    "Baggers" stat card count and the trend
//                    chart's lines, so the chart doesn't get
//                    cluttered with lines for people who've left
//   picks         — every pick made all season
//   tournaments   — full tournament schedule (used to label the
//                    trend chart's tooltip with the tournament name)
//   weekNums      — sorted list of week numbers that have picks
//   m             — true when viewing on a mobile-sized screen
export default function Dashboard({ baggers, activeBaggers, picks, tournaments, weekNums, m }) {
  // sorted: [ [baggerName, totalEarnings], ... ] highest total first —
  // this is what drives the leaderboard order and the "Leader" stat card
  const { sorted } = computeSeasonTotals(baggers, picks);

  // barData: reshape `sorted` into the { name, total } objects Recharts wants
  const barData = sorted.map(([name, total]) => ({ name, total }));

  // trendData: one row per week, with one number-per-bagger, so the
  // line chart can draw a separate line for each bagger over time.
  const trendData = weekNums.map(w => {
    const row = { week: `W${w}` };
    activeBaggers.forEach(b => {
      const pick = picks.find(p => p.tournaments?.week_number === w && p.profiles?.name === b.name);
      row[b.name] = pick ? Number(pick.earnings || 0) : 0;
    });
    return row;
  });

  return (
    <div style={{ display:"flex", flexDirection:"column", gap: m ? 16 : 24 }}>

      {/* Stat cards: Leader, Weeks, Baggers, Total */}
      <div style={{ display:"flex", gap:12, flexWrap:"wrap" }}>
        {[
          { label:"Leader", value: sorted[0]?.[0] || "—", sub: fmtFull(sorted[0]?.[1] || 0), color: BILLS_RED },
          { label:"Weeks",  value: weekNums.length, sub:"of 32" },
          { label:"Baggers",value: activeBaggers.length,  sub:"In pool" },
          { label:"Total",  value: fmt(sorted.reduce((a,b) => a + b[1], 0)), sub:"Earnings", color:"#4a90d9" },
        ].map(c => (
          <div key={c.label} style={{ flex:1, minWidth: m ? "calc(50% - 6px)" : 140, background:"rgba(0,51,141,0.12)", border:`1px solid ${BORDER}`, borderRadius:14, padding: m ? "14px 16px" : "20px 24px", borderTop:`3px solid ${c.color || BILLS_BLUE}` }}>
            <div style={{ fontSize:10, color:"#64748b", letterSpacing:"0.08em", textTransform:"uppercase", marginBottom:6 }}>{c.label}</div>
            <div style={{ fontSize: m ? 20 : 26, fontFamily:"'Playfair Display', serif", color: c.color || BILLS_WHITE }}>{c.value}</div>
            {c.sub && <div style={{ fontSize:11, color:"#475569", marginTop:3 }}>{c.sub}</div>}
          </div>
        ))}
      </div>

      {/* Season Leaderboard — highest earnings first */}
      <div style={{ background:"rgba(0,51,141,0.08)", border:`1px solid ${BORDER}`, borderRadius:16, overflow:"hidden" }}>
        <div style={{ padding:"14px 20px", borderBottom:`1px solid ${BORDER}`, display:"flex", alignItems:"center", gap:10 }}>
          <div style={{ width:4, height:18, background:BILLS_RED, borderRadius:2 }} />
          <span style={{ fontFamily:"'Playfair Display', serif", fontSize:15, color:BILLS_WHITE }}>Season Leaderboard</span>
        </div>
        {sorted.map(([name, total], i) => {
          const bagger = baggers.find(b => b.name === name);
          return (
            <div key={name} style={{ display:"flex", alignItems:"center", padding: m ? "10px 16px" : "10px 24px", background: i === 0 ? "rgba(198,12,48,0.08)" : i % 2 === 0 ? "rgba(255,255,255,0.01)" : "transparent", borderLeft: i === 0 ? `3px solid ${BILLS_RED}` : "3px solid transparent", gap:10 }}>
              <div style={{ width:24, fontFamily:"'DM Mono', monospace", fontSize:12, color: i === 0 ? BILLS_RED : "#475569" }}>#{i+1}</div>
              {bagger && <Avatar bagger={bagger} size={28} i={i} />}
              <div style={{ flex:1, fontSize:14, color: i === 0 ? BILLS_WHITE : "#94a3b8", fontWeight: i === 0 ? 600 : 400 }}>{name}</div>
              <div style={{ fontFamily:"'DM Mono', monospace", fontSize:13, color: i === 0 ? BILLS_RED : "#64748b" }}>{m ? fmt(total) : fmtFull(total)}</div>
            </div>
          );
        })}
      </div>

      {/* Bar chart: earnings per bagger */}
      <div style={{ background:"rgba(0,51,141,0.08)", border:`1px solid ${BORDER}`, borderRadius:16, padding: m ? 16 : 20 }}>
        <div style={{ display:"flex", alignItems:"center", gap:10, marginBottom:16 }}>
          <div style={{ width:4, height:18, background:BILLS_RED, borderRadius:2 }} />
          <span style={{ fontFamily:"'Playfair Display', serif", fontSize:15, color:BILLS_WHITE }}>Earnings by Bagger</span>
        </div>
        <ResponsiveContainer width="100%" height={m ? 180 : 220}>
          <BarChart data={barData}>
            <XAxis dataKey="name" tick={{ fill:"#64748b", fontSize: m ? 10 : 12 }} axisLine={false} tickLine={false} />
            <YAxis tickFormatter={v => fmt(v)} tick={{ fill:"#64748b", fontSize:10 }} axisLine={false} tickLine={false} width={45} />
            <Tooltip formatter={v => fmtFull(v)} contentStyle={{ background:BG2, border:`1px solid ${BORDER}`, borderRadius:8, color:BILLS_WHITE }} />
            <Bar dataKey="total" radius={[6,6,0,0]}>
              {barData.map((entry, i) => <Cell key={`cell-${i}`} fill={COLORS[i % COLORS.length]} />)}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>

      {/* Weekly trend line chart */}
      {trendData.length > 0 && (
        <div style={{ background:"rgba(0,51,141,0.08)", border:`1px solid ${BORDER}`, borderRadius:16, padding: m ? 16 : 20 }}>
          <div style={{ display:"flex", alignItems:"center", gap:10, marginBottom:16 }}>
            <div style={{ width:4, height:18, background:BILLS_RED, borderRadius:2 }} />
            <span style={{ fontFamily:"'Playfair Display', serif", fontSize:15, color:BILLS_WHITE }}>Weekly Earnings Trend</span>
          </div>
          <ResponsiveContainer width="100%" height={m ? 180 : 220}>
            <LineChart data={trendData}>
              <CartesianGrid strokeDasharray="3 3" stroke="rgba(0,51,141,0.2)" />
              <XAxis dataKey="week" tick={{ fill:"#64748b", fontSize: m ? 10 : 12 }} axisLine={false} tickLine={false} />
              <YAxis tickFormatter={v => fmt(v)} tick={{ fill:"#64748b", fontSize:10 }} axisLine={false} tickLine={false} width={45} />
              <Tooltip
                // A custom tooltip (instead of Recharts' default) so we
                // can show each bagger's actual golfer pick and finish
                // position, not just the dollar amount.
                content={({ active, payload, label }) => {
                  if (!active || !payload || !payload.length) return null;

                  // Extract the week number from the label (e.g. "W14" → 14)
                  const weekNum = parseInt(label?.replace("W", "")) || 0;
                  const tourney = tournaments.find(t => t.week_number === weekNum);

                  return (
                    <div style={{ background:BG2, border:`1px solid ${BORDER}`, borderRadius:10, padding:"12px 16px", minWidth:200, maxWidth:280 }}>
                      <div style={{ fontSize:11, color:BILLS_RED, fontWeight:700, letterSpacing:"0.08em", marginBottom:4 }}>{label}</div>
                      {tourney && (
                        <div style={{ fontSize:11, color:"#64748b", marginBottom:10, borderBottom:`1px solid ${BORDER}`, paddingBottom:8 }}>
                          {tourney.name}
                        </div>
                      )}
                      {/* One row per bagger, sorted highest earnings first for this week */}
                      {[...payload]
                        .sort((a, b) => (b.value || 0) - (a.value || 0))
                        .map((entry) => {
                          const pick = picks.find(p =>
                            p.profiles?.name === entry.name &&
                            p.tournaments?.week_number === weekNum
                          );
                          return (
                            <div key={entry.name} style={{ display:"flex", alignItems:"flex-start", gap:8, marginBottom:8, paddingBottom:8, borderBottom:`1px solid rgba(0,51,141,0.1)` }}>
                              <div style={{ width:8, height:8, borderRadius:"50%", background:entry.color, flexShrink:0, marginTop:4 }} />
                              <div style={{ flex:1, minWidth:0 }}>
                                <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", gap:8 }}>
                                  <span style={{ fontSize:12, color:BILLS_WHITE, fontWeight:600 }}>{entry.name}</span>
                                  <span style={{ fontFamily:"'DM Mono', monospace", fontSize:12, color: (entry.value || 0) > 0 ? "#22c55e" : "#475569", fontWeight:700, flexShrink:0 }}>
                                    {entry.value ? fmt(entry.value) : "—"}
                                  </span>
                                </div>
                                {pick ? (
                                  <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", marginTop:2 }}>
                                    <span style={{ fontSize:11, color:"#64748b" }}>{pick.golfer_name}</span>
                                    {pick.finish_position ? (
                                      <span style={{ fontSize:10, color: pick.finish_position === 80 ? BILLS_RED : pick.finish_position <= 10 ? "#22c55e" : "#475569", fontFamily:"'DM Mono', monospace" }}>
                                        {pick.finish_position === 80 ? "CUT" : pick.finish_position === 1 ? "🏆 1st" : `T${pick.finish_position}`}
                                      </span>
                                    ) : null}
                                  </div>
                                ) : (
                                  <div style={{ fontSize:11, color:"#334155", marginTop:2 }}>No pick</div>
                                )}
                              </div>
                            </div>
                          );
                        })
                      }
                    </div>
                  );
                }}
              />
              <Legend wrapperStyle={{ color:"#94a3b8", fontSize: m ? 10 : 12 }} />
              {activeBaggers.map((b, i) => (
                <Line key={b.name} type="monotone" dataKey={b.name} stroke={COLORS[i % COLORS.length]} strokeWidth={2} dot={false} />
              ))}
            </LineChart>
          </ResponsiveContainer>
        </div>
      )}

      {/* Weekly breakdown table — one row per bagger, one column per week */}
      <div style={{ background:"rgba(0,51,141,0.08)", border:`1px solid ${BORDER}`, borderRadius:16, overflow:"hidden" }}>
        <div style={{ padding:"14px 20px", borderBottom:`1px solid ${BORDER}`, display:"flex", alignItems:"center", gap:10 }}>
          <div style={{ width:4, height:18, background:BILLS_RED, borderRadius:2 }} />
          <span style={{ fontFamily:"'Playfair Display', serif", fontSize:15, color:BILLS_WHITE }}>Weekly Breakdown</span>
        </div>
        <div style={{ overflowX:"auto" }}>
          <table style={{ width:"100%", borderCollapse:"collapse", fontSize: m ? 11 : 13 }}>
            <thead>
              <tr style={{ borderBottom:`1px solid ${BORDER}` }}>
                <th style={{ padding: m ? "8px 12px" : "10px 24px", textAlign:"left", color:"#64748b", fontWeight:500, whiteSpace:"nowrap" }}>Bagger</th>
                {weekNums.map(w => (
                  <th key={w} style={{ padding: m ? "8px 8px" : "10px 16px", textAlign:"right", color:"#64748b", fontWeight:500 }}>W{w}</th>
                ))}
                <th style={{ padding: m ? "8px 12px" : "10px 24px", textAlign:"right", color:BILLS_WHITE, fontWeight:600 }}>Total</th>
              </tr>
            </thead>
            <tbody>
              {sorted.map(([name, total], ri) => (
                <tr key={name} style={{ borderBottom:`1px solid rgba(0,51,141,0.1)`, background: ri % 2 === 0 ? "rgba(255,255,255,0.01)" : "transparent" }}>
                  <td style={{ padding: m ? "8px 12px" : "10px 24px", color:"#e2e8f0", fontWeight:500, whiteSpace:"nowrap" }}>{name}</td>
                  {weekNums.map(w => {
                    const pick = picks.find(p => p.tournaments?.week_number === w && p.profiles?.name === name);
                    const amt  = pick ? Number(pick.earnings || 0) : 0;
                    return (
                      <td key={w} style={{ padding: m ? "8px 8px" : "10px 16px", textAlign:"right", color: amt > 500000 ? BILLS_RED : "#64748b", fontFamily:"'DM Mono', monospace", whiteSpace:"nowrap" }}>
                        {m ? fmt(amt) : fmtFull(amt)}
                      </td>
                    );
                  })}
                  <td style={{ padding: m ? "8px 12px" : "10px 24px", textAlign:"right", color:BILLS_WHITE, fontWeight:700, fontFamily:"'DM Mono', monospace", whiteSpace:"nowrap" }}>
                    {m ? fmt(total) : fmtFull(total)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
