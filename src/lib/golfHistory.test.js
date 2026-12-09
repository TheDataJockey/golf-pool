import { describe, expect, it } from "vitest";
import {
  aggregateRoundWeather,
  buildGolferCard,
  conditionSummary,
  coursesMatch,
  estimateBackfillCalls,
  finishFromText,
  formatOdds,
  formatRoundLine,
  parseEventResults,
  parsePredictions,
  parseRounds,
  parseSchedule,
  percentPointsToProbability,
  pollChanged,
  previousWinnerName,
  redactSecrets,
  selectBackfillScope,
} from "./golfHistory.js";
import { runDatagolfGet } from "./datagolfClient.js";

describe("datagolf parsing", () => {
  it("treats percent points as probabilities and reads finishes", () => {
    expect(percentPointsToProbability(12.5)).toBeCloseTo(0.125);
    expect(percentPointsToProbability(0.4)).toBeCloseTo(0.004);
    expect(finishFromText("T2")).toEqual({ position: 2, madeCut: true, text: "T2" });
    expect(finishFromText("CUT").madeCut).toBe(false);
  });

  it("reads nested rounds, earnings, predictions, and schedule coordinates", () => {
    const rounds = parseRounds({
      event_name: "Masters Tournament",
      event_completed: "2024-04-14",
      scores: [{
        player_name: "Scheffler, Scottie",
        dg_id: 18417,
        fin_text: "1",
        round_1: { score: 70, sg_ott: 1.2, sg_app: 0.4, sg_arg: 0.1, sg_putt: 0.2, sg_total: 1.9 },
        round_2: { score: 68, sg_total: 2.1 },
      }],
    });
    expect(rounds.rounds).toHaveLength(2);
    expect(rounds.rounds[0].sgOtt).toBe(1.2);

    const results = parseEventResults({
      event_stats: [{ player_name: "Scheffler, Scottie", dg_id: 18417, fin_text: "1", earnings: 3600000, fedex_points: 550 }],
    });
    expect(results[0].fedexPoints).toBe(550);
    expect(results[0].displayName).toBe("Scottie Scheffler");

    const preds = parsePredictions({
      baseline: [{ player_name: "Scheffler, Scottie", dg_id: 18417, win: 10, top_10: 40, make_cut: 90 }],
      baseline_history_fit: [{ player_name: "Scheffler, Scottie", dg_id: 18417, win: 14, top_5: 30, top_10: 48, make_cut: 95, course_fit: 0.3 }],
    });
    expect(preds.model).toBe("baseline_history_fit");
    expect(preds.players[0].winPct).toBeCloseTo(0.14);
    expect(formatOdds({ win_pct: 0.14, top10_pct: 0.48, make_cut_pct: 0.95 })).toContain("Win 14.0%");

    const schedule = parseSchedule({ schedule: [{ event_id: 14, event_name: "Masters", latitude: 33.5, longitude: -82.02, season: 2025, start_date: "2025-04-10" }] });
    expect(schedule[0].latitude).toBe(33.5);
  });

  it("keeps the last five seasons plus every major, and skips odds and dfs", () => {
    const events = [];
    for (let season = 2010; season <= 2026; season += 1) {
      events.push({ tour: "pga", eventId: 3, name: "Phoenix", calendarYear: season, season });
      events.push({ tour: "pga", eventId: 14, name: "Masters", calendarYear: season, season });
    }
    const scope = selectBackfillScope(events, [
      { eventId: 14, calendarYear: 2025, season: 2025, name: "Masters", tour: "pga" },
    ]);
    const seasons = new Set(scope.filter(event => event.eventId === 3).map(event => event.season));
    expect([...seasons].sort()).toEqual([2022, 2023, 2024, 2025, 2026]);
    expect(scope.filter(event => event.eventId === 14).length).toBe(17);
    expect(scope.find(event => event.eventId === 14 && event.calendarYear === 2010).wantPredictions).toBe(false);
    expect(scope.find(event => event.eventId === 14 && event.calendarYear === 2025).wantEarnings).toBe(true);
    expect(scope.find(event => event.eventId === 14 && event.calendarYear === 2024).wantEarnings).toBe(false);
    const estimate = estimateBackfillCalls(scope);
    expect(estimate.datagolfCalls).toBeGreaterThan(scope.length);
    expect(estimate.datagolfMinutes).toBe(Math.ceil(estimate.datagolfCalls / 40));
  });

  it("marks a poll changed only when a real payload is new", () => {
    expect(pollChanged({ status: 404, rowCount: 0, contentHash: "a", previousHash: null })).toBe(false);
    expect(pollChanged({ status: 200, rowCount: 10, contentHash: "a", previousHash: null })).toBe(true);
    expect(pollChanged({ status: 200, rowCount: 10, contentHash: "a", previousHash: "a" })).toBe(false);
    expect(pollChanged({ status: 200, rowCount: 10, contentHash: "b", previousHash: "a" })).toBe(true);
  });

  it("never leaves the API key in an error string", () => {
    const key = "super-secret-key";
    const text = redactSecrets(`fetch failed https://feeds.datagolf.com/x?key=${key}&tour=pga ${key}`, key);
    expect(text.includes(key)).toBe(false);
    expect(text).toContain("key=[redacted]");
  });
});

describe("weather and history", () => {
  it("splits a round into morning and afternoon waves", () => {
    const hourly = {
      time: ["2025-04-10T08:00", "2025-04-10T09:00", "2025-04-10T14:00", "2025-04-10T15:00"],
      temperature_2m: [54, 58, 70, 72],
      relative_humidity_2m: [80, 70, 40, 38],
      precipitation: [0.1, 0, 0, 0],
      rain: [0.1, 0, 0, 0],
      wind_speed_10m: [16, 20, 8, 10],
      wind_gusts_10m: [22, 28, 12, 14],
      wind_direction_10m: [0, 10, 180, 190],
    };
    const waves = aggregateRoundWeather(hourly, [{ roundNum: 1, date: "2025-04-10" }]);
    expect(waves.map(wave => wave.wave)).toEqual(["morning", "afternoon"]);
    expect(waves[0].temp_f).toBe(56);
    expect(waves[0].rain_in).toBeCloseTo(0.1);
    expect(waves[0].wind_mph).toBe(18);
    expect(formatRoundLine(1, [waves[0]])).toBe("Rd 1: 56°F, wind 18 mph, rain");
  });

  it("summarizes wind only when both buckets have enough rounds", () => {
    const calm = Array.from({ length: 4 }, () => ({ score_to_par: 0, wind_mph: 8, rain_in: 0 }));
    const windy = Array.from({ length: 4 }, () => ({ score_to_par: 2, wind_mph: 20, rain_in: 0 }));
    expect(conditionSummary([...calm, ...windy])[0]).toContain("2.0 strokes worse");
    expect(conditionSummary(calm)).toEqual([]);
  });

  it("builds course history, recent form, and odds for one golfer", () => {
    const card = buildGolferCard({
      course: "TPC Craig Ranch - McKinney, TX",
      eventId: 19,
      year: 2026,
      events: [
        { id: 1, datagolf_event_id: 19, calendar_year: 2025, name: "THE CJ CUP Byron Nelson", course: "TPC Craig Ranch", start_date: "2025-05-01" },
        { id: 2, datagolf_event_id: 14, calendar_year: 2025, name: "Masters", course: "Augusta National", start_date: "2025-04-10" },
        { id: 3, datagolf_event_id: 19, calendar_year: 2026, name: "THE CJ CUP Byron Nelson", course: "TPC Craig Ranch", start_date: "2026-05-21" },
      ],
      results: [
        { event_id: 1, fin_text: "T12", finish_position: 12 },
        { event_id: 2, fin_text: "T4", finish_position: 4 },
      ],
      rounds: [{ event_id: 1, round_num: 2, score_to_par: 1 }],
      weather: [{ event_id: 1, round_num: 2, temp_f: 58, wind_mph: 18, rain_in: 0.1, precip_in: 0.1 }],
      predictions: [{ event_id: 3, win_pct: 0.042, top10_pct: 0.22, make_cut_pct: 0.8 }],
      skill: { sg_total: 1.2, sg_ott: 0.4, sg_app: 0.5, sg_arg: 0.1, sg_putt: 0.2 },
    });
    expect(card.courseHistory).toHaveLength(1);
    expect(card.courseHistory[0].lines[0]).toBe("Rd 2: 58°F, wind 18 mph, rain");
    expect(card.recent.map(row => row.finish)).toEqual(["T12", "T4"]);
    expect(card.oddsText).toContain("Win 4.2%");
    expect(card.skillText).toContain("Total +1.20");
    expect(coursesMatch("TPC Craig Ranch - McKinney, TX", "TPC Craig Ranch")).toBe(true);
  });

  it("uses last season's winner for the same event id", () => {
    const winner = previousWinnerName(
      { name: "Masters Tournament", datagolf_event_id: 14, start_date: "2026-04-09" },
      [
        { name: "Masters Tournament", datagolf_event_id: 14, season: 2025, winner_name: "Rory McIlroy" },
        { name: "Masters Tournament", datagolf_event_id: 14, season: 2024, winner_name: "Scottie Scheffler" },
      ],
    );
    expect(winner).toBe("Rory McIlroy");
  });
});

describe("datagolf client", () => {
  function fakeSupabase() {
    const polls = [];
    return {
      polls,
      async rpc(fn) {
        if (fn === "datagolf_reserve") return { data: null, error: null };
        if (fn === "datagolf_record_poll") {
          polls.push(arguments[1]);
          return { data: polls.length === 1, error: null };
        }
        return { data: null, error: { message: "nope" } };
      },
    };
  }

  it("retries a 500, logs each attempt, and hides the key", async () => {
    const supabase = fakeSupabase();
    const calls = [];
    const result = await runDatagolfGet({
      supabase,
      path: "/preds/in-play",
      params: { tour: "pga" },
      key: "super-secret-key",
      eventId: 19,
      year: 2026,
      sleepImpl: async () => {},
      fetchImpl: async (url) => {
        calls.push(String(url));
        if (calls.length === 1) return { status: 500, text: async () => "nope super-secret-key" };
        return { status: 200, text: async () => JSON.stringify({ live_stats: [{ player_name: "A" }] }) };
      },
    });
    expect(calls).toHaveLength(2);
    expect(calls[0].includes("super-secret-key")).toBe(true);
    expect(result.ok).toBe(true);
    expect(result.rowCount).toBe(1);
    expect(supabase.polls).toHaveLength(2);
    expect(JSON.stringify(result).includes("super-secret-key")).toBe(false);
  });

  it("stops on a 429 instead of hammering", async () => {
    const supabase = fakeSupabase();
    let calls = 0;
    const result = await runDatagolfGet({
      supabase,
      path: "/historical-event-data/events",
      key: "k",
      sleepImpl: async () => {},
      fetchImpl: async () => {
        calls += 1;
        return { status: 429, text: async () => "slow down" };
      },
    });
    expect(calls).toBe(1);
    expect(result.status).toBe(429);
    expect(result.error).toBe("rate limited");
  });

  it("does not call DataGolf when the shared budget is full", async () => {
    let calls = 0;
    const result = await runDatagolfGet({
      supabase: {
        async rpc(fn) {
          if (fn === "datagolf_reserve") return { data: new Date(Date.now() + 60000).toISOString(), error: null };
          return { data: null, error: null };
        },
      },
      path: "/get-schedule",
      key: "k",
      sleepImpl: async () => {},
      fetchImpl: async () => { calls += 1; return { status: 200, text: async () => "{}" }; },
    });
    expect(calls).toBe(0);
    expect(result.status).toBe(429);
  });
});
