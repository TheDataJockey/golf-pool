// One-tap golfer card: course history, recent form, odds, strokes gained, weather.
import { useEffect, useState } from "react";
import { BORDER, BILLS_WHITE } from "../lib/constants.js";
import { buildGolferCard } from "../lib/golfHistory.js";

export default function GolferDetail({ player, tournament, supabase }) {
  const [card, setCard] = useState(null);
  const dgId = player?.dg_id;

  useEffect(() => {
    let cancelled = false;
    if (!dgId) return undefined;
    (async () => {
      const [events, results, rounds, predictions, skills] = await Promise.all([
        supabase.from("golf_events").select("id,datagolf_event_id,name,season,calendar_year,course,start_date"),
        supabase.from("golf_event_results").select("*").eq("dg_id", dgId),
        supabase.from("golf_round_scores").select("*").eq("dg_id", dgId),
        supabase.from("golf_predictions").select("*").eq("dg_id", dgId),
        supabase.from("player_skill_ratings").select("*").eq("dg_id", dgId),
      ]);
      const eventIds = [...new Set((results.data || []).map(row => row.event_id).concat((predictions.data || []).map(row => row.event_id)))];
      const weather = eventIds.length
        ? await supabase.from("golf_round_weather").select("*").in("event_id", eventIds)
        : { data: [] };
      if (cancelled) return;
      const year = tournament?.start_date ? Number(String(tournament.start_date).slice(0, 4)) : null;
      setCard(buildGolferCard({
        course: tournament?.course,
        eventId: tournament?.datagolf_event_id,
        year,
        events: events.data || [],
        results: results.data || [],
        rounds: rounds.data || [],
        predictions: predictions.data || [],
        weather: weather.data || [],
        skill: (skills.data || [])[0] || null,
      }));
    })();
    return () => { cancelled = true; };
  }, [dgId, tournament?.id, tournament?.course, tournament?.datagolf_event_id, tournament?.start_date, supabase]);

  if (!player) return null;
  if (!card) return <div style={{ fontSize: 13, color: "#64748b" }}>Loading…</div>;
  const empty = !card.courseHistory.length && !card.recent.length && !card.oddsText && !card.skillText;

  return (
    <div style={{ background: "rgba(0,51,141,0.08)", border: `1px solid ${BORDER}`, borderRadius: 16, padding: 16 }}>
      <div style={{ fontSize: 15, color: BILLS_WHITE, fontWeight: 700, marginBottom: 8 }}>{player.player_name}</div>
      {empty && <div style={{ fontSize: 13, color: "#64748b" }}>No history stored yet.</div>}
      {card?.oddsText && <Line label="Odds" value={card.oddsText} />}
      {card?.skillText && <Line label="Strokes gained" value={card.skillText} />}
      {card?.courseHistory?.length > 0 && (
        <Block title="At this course">
          {card.courseHistory.map(row => (
            <div key={row.title} style={{ marginBottom: 8 }}>
              <div style={{ fontSize: 13, color: BILLS_WHITE }}>{row.title} · {row.finish}</div>
              {row.lines.map(line => <div key={line} style={{ fontSize: 12, color: "#94a3b8" }}>{line}</div>)}
            </div>
          ))}
        </Block>
      )}
      {card?.recent?.length > 0 && (
        <Block title="Recent form">
          {card.recent.map(row => (
            <div key={row.title} style={{ fontSize: 13, color: "#cbd5e1", marginBottom: 4 }}>{row.title} · {row.finish}</div>
          ))}
        </Block>
      )}
      {card?.conditionLines?.length > 0 && (
        <Block title="Wind and rain">
          {card.conditionLines.map(line => <div key={line} style={{ fontSize: 13, color: "#cbd5e1", marginBottom: 4 }}>{line}</div>)}
        </Block>
      )}
      <div style={{ fontSize: 11, color: "#475569", marginTop: 8 }}>
        <a href="https://open-meteo.com/" style={{ color: "#64748b" }}>Weather data by Open-Meteo.com</a>
      </div>
    </div>
  );
}

function Line({ label, value }) {
  return (
    <div style={{ marginBottom: 8 }}>
      <div style={{ fontSize: 10, color: "#475569", letterSpacing: "0.08em" }}>{label.toUpperCase()}</div>
      <div style={{ fontSize: 13, color: "#cbd5e1" }}>{value}</div>
    </div>
  );
}

function Block({ title, children }) {
  return (
    <div style={{ marginTop: 10 }}>
      <div style={{ fontSize: 10, color: "#475569", letterSpacing: "0.08em", marginBottom: 4 }}>{title.toUpperCase()}</div>
      {children}
    </div>
  );
}
