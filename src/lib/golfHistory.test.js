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
  chooseCourseLocation,
  datesFromCompleted,
  dedupeByConflict,
  interpretSchedule,
  parseEventResults,
  parsePredictions,
  parseRounds,
  parseSchedule,
  percentPointsToProbability,
  resolveWeatherPlace,
  pollChanged,
  previousWinnerName,
  redactSecrets,
  selectBackfillScope,
} from "./golfHistory.js";
import { createDatagolfAccess, DATAGOLF_ORIGIN, runDatagolfGet } from "./datagolfClient.js";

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
    expect(schedule[0].calendarYear).toBe(2025);
  });

  it("keeps schedule rows that have no year field", () => {
    const dated = parseSchedule({
      schedule: [{ event_id: 14, event_name: "Masters", course: "Augusta National", latitude: 33.5, longitude: -82.02, start_date: "2024-04-11" }],
    }, 2025);
    expect(dated[0].calendarYear).toBe(2024);
    expect(dated[0].season).toBe(2025);
    expect(dated[0].startDate).toBe("2024-04-11");

    const undated = parseSchedule({
      schedule: [{ event_id: 33, course: "TPC Harding Park", latitude: 37.72, longitude: -122.49 }],
    }, 2026);
    expect(undated[0].calendarYear).toBe(2026);
    expect(undated[0].season).toBe(2026);
  });

  it("treats a get-schedule 400 as an unsupported year", () => {
    expect(interpretSchedule(2022, { ok: false, status: 400, body: null })).toEqual({
      rateLimited: false,
      events: [],
      note: "get-schedule 2022 is not offered",
    });
    const read = interpretSchedule(2026, {
      ok: true,
      status: 200,
      body: { schedule: [{ event_id: 14, latitude: 33.5, longitude: -82.02 }] },
    });
    expect(read.note).toBe(null);
    expect(read.events[0].calendarYear).toBe(2026);
    expect(interpretSchedule(2026, { status: 429 }).rateLimited).toBe(true);
  });

  it("keeps one row per conflict key when a player is listed twice", () => {
    const rows = dedupeByConflict([
      { event_id: 9, player_name: "Rahm, Jon", dg_id: 1, win_pct: 0.1 },
      { event_id: 9, player_name: "Rahm, Jon", dg_id: 1, win_pct: 0.2, top10_pct: 0.4 },
      { event_id: 9, player_name: "Scheffler, Scottie", dg_id: 2, win_pct: 0.3 },
      { event_id: 9, player_name: null, dg_id: 3, win_pct: 0.05 },
      { event_id: 9, player_name: null, dg_id: 4, win_pct: 0.06 },
    ], "event_id,player_name");
    const rahm = rows.find(row => row.player_name === "Rahm, Jon");
    expect(rahm.win_pct).toBe(0.2);
    expect(rahm.top10_pct).toBe(0.4);
    expect(rows.filter(row => row.player_name === "Rahm, Jon")).toHaveLength(1);
    expect(rows.filter(row => row.player_name === "Scheffler, Scottie")).toHaveLength(1);
    expect(rows.filter(row => row.player_name == null)).toHaveLength(2);

    const tied = dedupeByConflict([
      { event_id: 9, player_name: "Rahm, Jon", win_pct: 0.2 },
      { event_id: 9, player_name: "Rahm, Jon", win_pct: 0.4 },
    ], "event_id,player_name");
    expect(tied).toEqual([{ event_id: 9, player_name: "Rahm, Jon", win_pct: 0.4 }]);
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
  it("reuses coordinates only when the course name matches a covered year", () => {
    const locations = [
      { calendar_year: 2025, course: "Augusta National", latitude: 33.5, longitude: -82.02, start_date: "2025-04-10", end_date: "2025-04-13" },
      { calendar_year: 2024, course: "Valhalla Golf Club", latitude: 38.24, longitude: -85.7, start_date: "2024-05-16" },
      { calendar_year: 2023, course: "Augusta National", latitude: 1, longitude: 2, start_date: "2023-04-06" },
    ];
    const masters = resolveWeatherPlace({
      year: 2019,
      course: "Augusta National - Augusta, GA",
      startDate: "2019-04-11",
      endDate: "2019-04-14",
      locations,
    });
    expect(masters.giveUp).toBe(false);
    expect(masters.latitude).toBe(33.5);
    expect(masters.startDate).toBe("2019-04-11");
    expect(masters.endDate).toBe("2019-04-14");
    expect(masters.note).toContain("2025");
    expect(masters.note).not.toContain("2025-04-10");

    const moved = resolveWeatherPlace({
      year: 2020,
      course: "TPC Harding Park",
      startDate: "2020-08-06",
      locations,
    });
    expect(moved.giveUp).toBe(true);
    expect(moved.latitude).toBe(null);
    expect(moved.note).toContain("does not match");
    expect(moved.unmatched.course).toBe("TPC Harding Park");
    expect(moved.unmatched.candidates).toContain("Valhalla");

    const exact = chooseCourseLocation({
      year: 2024,
      course: "Somewhere Else",
      locations,
    });
    expect(exact.fallback).toBe(false);
    expect(exact.location.latitude).toBe(38.24);
    expect(exact.unmatched).toBe(null);

    const noDate = resolveWeatherPlace({
      year: 2018,
      course: "Augusta National",
      locations,
    });
    expect(noDate.giveUp).toBe(true);
    expect(noDate.note).toContain("no start date");
    expect(noDate.startDate).toBe(null);
    expect(noDate.unmatched).toBe(null);
    expect(datesFromCompleted("2020-08-09")).toEqual({ startDate: "2020-08-06", endDate: "2020-08-09" });
    expect(datesFromCompleted("")).toBe(null);
  });

  it("matches a renamed venue and still refuses another year's dates", () => {
    const locations = [
      { calendar_year: 2024, course: "Pinehurst Resort & Country Club (Course No. 2)", latitude: 35.19, longitude: -79.47, start_date: "2024-06-13", end_date: "2024-06-16" },
      { calendar_year: 2025, course: "Oakmont Country Club", latitude: 40.53, longitude: -79.83, start_date: "2025-06-12", end_date: "2025-06-15" },
      { calendar_year: 2026, course: "Shinnecock Hills Golf Club", latitude: 40.89, longitude: -72.44, start_date: "2026-06-18", end_date: "2026-06-21" },
      { calendar_year: 2023, course: "Oakmont Country Club", latitude: 1, longitude: 2, start_date: "2023-06-15" },
    ];
    const oakmont = resolveWeatherPlace({
      year: 2016,
      course: "Oakmont CC",
      startDate: "2016-06-16",
      endDate: "2016-06-19",
      locations,
    });
    expect(oakmont.giveUp).toBe(false);
    expect(oakmont.latitude).toBe(40.53);
    expect(oakmont.longitude).toBe(-79.83);
    expect(oakmont.startDate).toBe("2016-06-16");
    expect(oakmont.endDate).toBe("2016-06-19");
    expect(oakmont.note).toContain("matched");
    expect(coursesMatch("Augusta National GC", "Augusta National Golf Club")).toBe(true);
    expect(coursesMatch("Royal Birkdale", "Royal Troon")).toBe(false);

    const renamed = resolveWeatherPlace({
      year: 1999,
      course: "Augusta National GC",
      startDate: "1999-04-08",
      endDate: "1999-04-11",
      locations: [
        { calendar_year: 2025, course: "Augusta National Golf Club", latitude: 33.5, longitude: -82.02, start_date: "2025-04-10", end_date: "2025-04-13" },
      ],
    });
    expect(renamed.latitude).toBe(33.5);
    expect(renamed.startDate).toBe("1999-04-08");
    expect(renamed.endDate).toBe("1999-04-11");

    const sponsor = chooseCourseLocation({
      year: 2022,
      course: "Bay Hill Club & Lodge",
      locations: [
        { calendar_year: 2026, course: "Arnold Palmer's Bay Hill Club & Lodge", latitude: 28.45, longitude: -81.51, start_date: "2026-03-05" },
      ],
    });
    expect(sponsor.location.latitude).toBe(28.45);
    expect(sponsor.fallback).toBe(true);

    const noOwnDate = resolveWeatherPlace({
      year: 2018,
      course: "Augusta National GC",
      locations: [
        { calendar_year: 2025, course: "Augusta National Golf Club", latitude: 33.5, longitude: -82.02, start_date: "2025-04-10", end_date: "2025-04-13" },
      ],
    });
    expect(noOwnDate.giveUp).toBe(true);
    expect(noOwnDate.startDate).toBe(null);
    expect(noOwnDate.latitude).toBe(33.5);

    const sameYear = resolveWeatherPlace({
      year: 2025,
      course: "Oakmont Country Club",
      locations,
    });
    expect(sameYear.giveUp).toBe(false);
    expect(sameYear.startDate).toBe("2025-06-12");
    expect(sameYear.endDate).toBe("2025-06-15");

    const wrongYearOnRow = resolveWeatherPlace({
      year: 2024,
      course: "Valhalla Golf Club",
      locations: [
        { calendar_year: 2024, course: "Valhalla Golf Club", latitude: 38.24, longitude: -85.7, start_date: "2025-05-16", end_date: "2025-05-19" },
      ],
    });
    expect(wrongYearOnRow.giveUp).toBe(true);
    expect(wrongYearOnRow.startDate).toBe(null);
    expect(wrongYearOnRow.latitude).toBe(38.24);
  });

  it("uses an alias pin and records a course that still does not match", () => {
    const locations = [
      { calendar_year: 2024, course: "Pinehurst Resort (No. 2)", latitude: 35.19, longitude: -79.47, start_date: "2024-06-13" },
      { calendar_year: 2025, course: "Pinehurst Resort (No. 4)", latitude: 35.25, longitude: -79.55, start_date: "2025-06-12" },
      { calendar_year: 2026, course: "Shinnecock Hills Golf Club", latitude: 40.89, longitude: -72.44, start_date: "2026-06-18" },
    ];
    const ambiguous = chooseCourseLocation({ year: 2010, course: "Pinehurst Resort", locations });
    expect(ambiguous.location).toBe(null);
    expect(ambiguous.unmatched.reason).toContain("more than one");

    const tied = resolveWeatherPlace({
      year: 2014,
      course: "Pinehurst Resort",
      startDate: "2014-06-12",
      endDate: "2014-06-15",
      locations,
      aliases: [{ alias_name: "Pinehurst Resort", canonical_name: "Pinehurst Resort (No. 2)" }],
    });
    expect(tied.giveUp).toBe(false);
    expect(tied.latitude).toBe(35.19);
    expect(tied.startDate).toBe("2014-06-12");
    expect(tied.endDate).toBe("2014-06-15");
    expect(tied.note).toContain("alias");
    expect(String(tied.note)).not.toContain("2024-06-13");

    const brookline = resolveWeatherPlace({
      year: 1988,
      course: "The Country Club",
      startDate: "1988-06-16",
      endDate: "1988-06-20",
      locations,
      aliases: [{ alias_name: "The Country Club", latitude: 42.21, longitude: -71.15, note: "Brookline" }],
    });
    expect(brookline.latitude).toBe(42.21);
    expect(brookline.longitude).toBe(-71.15);
    expect(brookline.startDate).toBe("1988-06-16");
    expect(brookline.endDate).toBe("1988-06-20");
    expect(brookline.unmatched).toBe(null);

    const winged = chooseCourseLocation({
      year: 2020,
      course: "Winged Foot GC",
      locations,
    });
    expect(winged.location).toBe(null);
    expect(winged.unmatched.course).toBe("Winged Foot GC");
    expect(winged.unmatched.candidates).toContain("Shinnecock");
  });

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

  it("calls feeds.datagolf.com unless a test swaps the origin", async () => {
    const calls = [];
    const fetchImpl = async (url) => {
      calls.push(String(url));
      return { status: 200, text: async () => JSON.stringify({ field: [{ player_name: "A" }] }) };
    };
    const supabase = fakeSupabase();
    const live = await runDatagolfGet({
      supabase, path: "/field-updates", params: { tour: "pga" }, key: "k",
      sleepImpl: async () => {}, fetchImpl,
    });
    expect(live.ok).toBe(true);
    expect(calls[0].startsWith(`${DATAGOLF_ORIGIN}/field-updates`)).toBe(true);

    const swapped = createDatagolfAccess({
      supabase, key: "k", sleepImpl: async () => {}, fetchImpl,
      baseUrl: "https://feeds.datagolf.test",
    });
    await swapped.get("/field-updates", { tour: "pga" });
    expect(calls[1].startsWith("https://feeds.datagolf.test/field-updates")).toBe(true);
    expect(calls[1]).not.toContain("feeds.datagolf.com");
  });

  it("does not send the key when the origin is not a bare https host", async () => {
    let calls = 0;
    const result = await runDatagolfGet({
      supabase: fakeSupabase(),
      path: "/field-updates",
      key: "super-secret-key",
      baseUrl: "http://feeds.datagolf.com",
      sleepImpl: async () => {},
      fetchImpl: async () => { calls += 1; return { status: 200, text: async () => "{}" }; },
    });
    expect(calls).toBe(0);
    expect(result.ok).toBe(false);
    expect(result.error).toBe("bad datagolf origin");
    expect(JSON.stringify(result)).not.toContain("super-secret-key");
  });
});
