// Stores rounds, predictions, and weather for one event. Earnings rows are
// passed in when the caller already fetched them. Odds and DFS endpoints
// are never called.
import {
  datesFromCompleted,
  displayName,
  finishFromText,
  parsePredictions,
  parseRounds,
  resolveWeatherPlace,
} from "../../../src/lib/golfHistory.js";
import { clearCourseMiss, recordCourseMiss, savePredictions, saveResults, saveRounds, saveWeather, upsertGolfEvent } from "./saveGolf.js";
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

  let parsedRounds = null;
  if (!event.skipRounds) {
    const rounds = await datagolfGet(
      supabase,
      "/historical-raw-data/rounds",
      { tour: event.tour || "pga", event_id: event.eventId, year },
      { eventId: event.eventId, year },
    );
    if (rounds.status === 429) return { rateLimited: true, golfEventId, roundsSaved, predictionsSaved, weatherSaved, weatherGiveUp, notes };
    if (rounds.ok) {
      parsedRounds = parseRounds(rounds.body);
      await saveRounds(supabase, golfEventId, parsedRounds.rounds);
      roundsSaved = true;
      if (!event.results?.length) await saveResults(supabase, golfEventId, resultsFromRounds(parsedRounds.rounds));
      const winner = parsedRounds.rounds.find(round => finishFromText(round.finText).position === 1);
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

  if (!event.skipWeather) {
    let place = await resolvePlace(supabase, event, golfEventId, parsedRounds);
    if (place.giveUp && place.latitude != null && !place.startDate && event.skipRounds) {
      const rounds = await datagolfGet(
        supabase,
        "/historical-raw-data/rounds",
        { tour: event.tour || "pga", event_id: event.eventId, year },
        { eventId: event.eventId, year },
      );
      if (rounds.status === 429) {
        return { rateLimited: true, golfEventId, roundsSaved, predictionsSaved, weatherSaved, weatherGiveUp, notes };
      }
      if (rounds.ok) {
        const header = parseRounds(rounds.body);
        const derived = datesFromCompleted(header.eventCompleted);
        if (derived) {
          place = {
            ...place,
            startDate: derived.startDate,
            endDate: place.endDate || derived.endDate,
            course: place.course || header.course,
            giveUp: false,
            learned: true,
            notes: place.notes
              .filter(note => !String(note).includes("no start date"))
              .concat("start date from event completion"),
          };
        }
      } else {
        notes.push(`rounds ${rounds.status}`);
      }
    }
    if (place.learned) {
      await upsertGolfEvent(supabase, {
        ...event,
        course: place.course || event.course,
        startDate: place.startDate || event.startDate,
        endDate: place.endDate || event.endDate,
        latitude: place.latitude ?? event.latitude,
        longitude: place.longitude ?? event.longitude,
      });
    }
    notes.push(...place.notes);
    if (place.unmatched) {
      await recordCourseMiss(supabase, {
        tour: event.tour,
        eventId: event.eventId,
        calendarYear: event.calendarYear,
        course: place.unmatched.course,
        reason: place.unmatched.reason,
        candidates: place.unmatched.candidates,
      });
      console.log(`unmatched course: ${place.unmatched.course || "(none)"} ${event.calendarYear} event ${event.eventId}: ${place.unmatched.reason}`);
    } else if (place.latitude != null) {
      await clearCourseMiss(supabase, {
        tour: event.tour,
        eventId: event.eventId,
        calendarYear: event.calendarYear,
      });
    }
    if (!place.giveUp && place.latitude != null && place.startDate) {
      try {
        const waves = await fetchArchiveWeather(globalThis.fetch.bind(globalThis), place);
        if (waves.length) await saveWeather(supabase, golfEventId, waves);
        weatherSaved = true;
      } catch (error) {
        notes.push(error.message || "weather failed");
        if (error.status === 400) weatherGiveUp = true;
        if (error.status >= 500 || error.status === 429) {
          return { rateLimited: error.status === 429, golfEventId, roundsSaved, predictionsSaved, weatherSaved, weatherGiveUp, notes };
        }
      }
    } else {
      weatherGiveUp = true;
      if (!place.notes.length) notes.push("no coordinates");
    }
  }

  return { rateLimited: false, golfEventId, roundsSaved, predictionsSaved, weatherSaved, weatherGiveUp, notes };
}

async function rememberedEvent(supabase, golfEventId) {
  const { data: events, error } = await supabase
    .from("golf_events")
    .select("course,start_date,end_date,latitude,longitude")
    .eq("id", golfEventId)
    .limit(1);
  if (error) throw new Error(error.message);
  const saved = events?.[0] || {};
  if (saved.course || saved.latitude != null) return saved;
  const { data: rounds, error: roundError } = await supabase
    .from("golf_round_scores")
    .select("course")
    .eq("event_id", golfEventId)
    .not("course", "is", null)
    .limit(1);
  if (roundError) throw new Error(roundError.message);
  return {
    course: rounds?.[0]?.course || null,
    start_date: saved.start_date || null,
    end_date: saved.end_date || null,
    latitude: saved.latitude ?? null,
    longitude: saved.longitude ?? null,
  };
}

async function courseAliases(supabase) {
  const { data, error } = await supabase
    .from("golf_course_aliases")
    .select("alias_name,canonical_name,latitude,longitude");
  if (error) throw new Error(error.message);
  return data || [];
}

async function locationsForEvent(supabase, event) {
  const { data, error } = await supabase
    .from("golf_course_locations")
    .select("latitude,longitude,start_date,end_date,course,calendar_year")
    .eq("tour", event.tour || "pga")
    .eq("datagolf_event_id", event.eventId);
  if (error) throw new Error(error.message);
  return data || [];
}

async function resolvePlace(supabase, event, golfEventId, parsedRounds) {
  let course = event.course || parsedRounds?.course || null;
  let startDate = event.startDate || null;
  let endDate = event.endDate || null;
  let latitude = event.latitude ?? null;
  let longitude = event.longitude ?? null;
  if (!course || !startDate || latitude == null || longitude == null) {
    const saved = await rememberedEvent(supabase, golfEventId);
    course = course || saved.course || null;
    startDate = startDate || saved.start_date || null;
    endDate = endDate || saved.end_date || null;
    if (latitude == null) latitude = saved.latitude ?? null;
    if (longitude == null) longitude = saved.longitude ?? null;
  }
  const notes = [];
  if (!startDate && parsedRounds?.eventCompleted) {
    const derived = datesFromCompleted(parsedRounds.eventCompleted);
    if (derived) {
      startDate = derived.startDate;
      endDate = endDate || derived.endDate;
      notes.push("start date from event completion");
    }
  }
  const needsLookup = latitude == null || longitude == null;
  const locations = needsLookup ? await locationsForEvent(supabase, event) : [];
  const aliases = needsLookup ? await courseAliases(supabase) : [];
  const place = resolveWeatherPlace({
    year: event.calendarYear,
    course,
    startDate,
    endDate,
    latitude,
    longitude,
    locations,
    aliases,
  });
  if (place.note) notes.push(place.note);
  const learned = (place.course && place.course !== event.course)
    || (place.startDate && place.startDate !== event.startDate)
    || (place.latitude != null && place.latitude !== event.latitude);
  return { ...place, course: place.course || course, notes, learned };
}
