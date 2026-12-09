// Stores rounds, predictions, and weather for one event. Earnings rows are
// passed in when the caller already fetched them. Odds and DFS endpoints
// are never called.
import { displayName, finishFromText, parsePredictions, parseRounds } from "../../../src/lib/golfHistory.js";
import { savePredictions, saveResults, saveRounds, saveWeather, upsertGolfEvent } from "./saveGolf.js";
import { fetchArchiveWeather } from "./weather.js";

function resultsFromRounds(rounds) {
  const byPlayer = new Map();
  for (const round of rounds) {
    if (!byPlayer.has(round.playerName)) byPlayer.set(round.playerName, round);
  }
  return [...byPlayer.values()].map(round => {
    const finish = finishFromText(round.finText);
    return {
      playerName: round.playerName,
      dgId: round.dgId,
      displayName: displayName(round.playerName),
      finText: finish.text,
      finishPosition: finish.position,
      madeCut: finish.madeCut,
    };
  });
}

export async function archiveEventExtras(supabase, datagolfGet, event) {
  const year = event.calendarYear;
  const golfEventId = event.golfEventId || await upsertGolfEvent(supabase, event);
  const notes = [];
  let roundsSaved = !!event.skipRounds;
  let predictionsSaved = event.wantPredictions === false;
  let weatherSaved = !!event.skipWeather;
  let weatherGiveUp = false;

  if (event.results?.length) {
    await saveResults(supabase, golfEventId, event.results);
  }

  if (!event.skipRounds) {
    const rounds = await datagolfGet(
      supabase,
      "/historical-raw-data/rounds",
      { tour: event.tour || "pga", event_id: event.eventId, year },
      { eventId: event.eventId, year },
    );
    if (rounds.status === 429) return { rateLimited: true, golfEventId, roundsSaved, predictionsSaved, weatherSaved, weatherGiveUp, notes };
    if (rounds.ok) {
      const parsed = parseRounds(rounds.body);
      await saveRounds(supabase, golfEventId, parsed.rounds);
      roundsSaved = true;
      if (!event.results?.length) await saveResults(supabase, golfEventId, resultsFromRounds(parsed.rounds));
      const winner = parsed.rounds.find(round => finishFromText(round.finText).position === 1);
      if (winner) {
        await upsertGolfEvent(supabase, { ...event, winnerName: displayName(winner.playerName), winnerDgId: winner.dgId });
      }
    } else {
      notes.push(`rounds ${rounds.status}`);
    }
  }

  if (event.wantPredictions !== false) {
    const preds = await datagolfGet(
      supabase,
      "/preds/pre-tournament-archive",
      { event_id: event.eventId, year, odds_format: "percent" },
      { eventId: event.eventId, year },
    );
    if (preds.status === 429) return { rateLimited: true, golfEventId, roundsSaved, predictionsSaved, weatherSaved, weatherGiveUp, notes };
    if (preds.ok) {
      await savePredictions(supabase, golfEventId, parsePredictions(preds.body));
      predictionsSaved = true;
    } else if (preds.status === 400 || preds.status === 404) {
      predictionsSaved = true;
      notes.push(`predictions ${preds.status}`);
    } else {
      notes.push(`predictions ${preds.status}`);
    }
  }

  if (!event.skipWeather && event.latitude != null && event.startDate) {
    try {
      const waves = await fetchArchiveWeather(globalThis.fetch.bind(globalThis), event);
      if (waves.length) await saveWeather(supabase, golfEventId, waves);
      weatherSaved = true;
    } catch (error) {
      notes.push(error.message || "weather failed");
      if (error.status === 400) weatherGiveUp = true;
      if (error.status >= 500 || error.status === 429) {
        return { rateLimited: error.status === 429, golfEventId, roundsSaved, predictionsSaved, weatherSaved, weatherGiveUp, notes };
      }
    }
  } else if (!event.skipWeather) {
    weatherGiveUp = true;
    notes.push("no coordinates");
  }

  return { rateLimited: false, golfEventId, roundsSaved, predictionsSaved, weatherSaved, weatherGiveUp, notes };
}
