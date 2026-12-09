// One scrolling list of saved seasons. Tap a year to see the standings and your picks.
import { useEffect, useState } from "react";
import { BORDER, BILLS_RED, BILLS_WHITE } from "../../lib/constants.js";
import { fmt } from "../../lib/format.js";

export default function PastSeasons({ currentPool, loggedInBagger, supabase, m }) {
  const [seasons, setSeasons] = useState([]);
  const [openId, setOpenId] = useState(null);
  const [standings, setStandings] = useState([]);
  const [mine, setMine] = useState([]);

  useEffect(() => {
    let cancelled = false;
    if (!currentPool?.id) return undefined;
    supabase.from("pool_seasons").select("*").eq("pool_id", currentPool.id).order("season_year", { ascending: false })
      .then(({ data }) => { if (!cancelled) setSeasons(data || []); });
    return () => { cancelled = true; };
  }, [currentPool?.id, supabase]);

  async function toggle(season) {
    if (openId === season.id) {
      setOpenId(null);
      return;
    }
    const [standingRows, pickRows] = await Promise.all([
      supabase.from("pool_season_standings").select("*").eq("pool_season_id", season.id).order("place", { ascending: true }),
      supabase.from("pool_season_picks").select("*").eq("pool_season_id", season.id).order("week_number", { ascending: true }),
    ]);
    setStandings(standingRows.data || []);
    const name = loggedInBagger?.name;
    setMine((pickRows.data || []).filter(row => row.profile_id === loggedInBagger?.id || row.display_name === name));
    setOpenId(season.id);
  }

  if (!seasons.length) {
    return (
      <div style={{ background: "rgba(0,51,141,0.08)", border: `1px solid ${BORDER}`, borderRadius: 16, padding: 28, color: "#64748b", fontSize: 14 }}>
        No past seasons saved yet.
      </div>
    );
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      {seasons.map(season => {
        const open = openId === season.id;
        return (
          <div key={season.id} style={{ background: "rgba(0,51,141,0.08)", border: `1px solid ${open ? "rgba(198,12,48,0.35)" : BORDER}`, borderRadius: 14, overflow: "hidden" }}>
            <button onClick={() => toggle(season)} style={{ width: "100%", textAlign: "left", background: "transparent", border: "none", padding: "14px 16px", cursor: "pointer", color: BILLS_WHITE }}>
              <div style={{ display: "flex", justifyContent: "space-between", gap: 12, alignItems: "baseline" }}>
                <div style={{ fontFamily: "'Playfair Display', serif", fontSize: 18 }}>{season.label || season.season_year}</div>
                <div style={{ fontSize: 12, color: "#94a3b8" }}>{open ? "Hide" : "Open"}</div>
              </div>
              <div style={{ fontSize: 13, color: "#94a3b8", marginTop: 4 }}>Winner: {season.winner_name || "—"}</div>
            </button>
            {open && (
              <div style={{ padding: "0 16px 16px", display: "flex", flexDirection: "column", gap: 14 }}>
                <div>
                  {standings.map(row => (
                    <div key={row.id} style={{ display: "flex", justifyContent: "space-between", gap: 8, padding: "8px 0", borderTop: `1px solid ${BORDER}`, fontSize: m ? 13 : 14 }}>
                      <div style={{ color: row.place === 1 ? BILLS_RED : BILLS_WHITE }}>{row.place}. {row.display_name}</div>
                      <div style={{ fontFamily: "'DM Mono', monospace", color: "#4a90d9" }}>{fmt(row.total_earnings || 0)}</div>
                    </div>
                  ))}
                </div>
                <div>
                  <div style={{ fontSize: 11, color: "#475569", letterSpacing: "0.08em", marginBottom: 6 }}>YOUR PICKS</div>
                  {mine.length === 0 && <div style={{ fontSize: 13, color: "#64748b" }}>No picks saved for you this season.</div>}
                  {mine.map(pick => (
                    <div key={pick.id} style={{ display: "flex", justifyContent: "space-between", gap: 8, padding: "6px 0", fontSize: 13, color: "#cbd5e1" }}>
                      <div>W{pick.week_number} {pick.tournament_name} · {pick.golfer_name}</div>
                      <div>{pick.finish_position ? `P${pick.finish_position}` : "—"}</div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
