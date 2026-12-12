import { describe, expect, it } from "vitest";
import { clearCourseMiss, recordCourseMiss, savePredictions, saveResults, saveRounds, saveSkills, saveWeather } from "./saveGolf.js";

function captureClient() {
  const calls = [];
  return {
    calls,
    from(table) {
      return {
        upsert(rows, options) {
          calls.push({ table, rows, options });
          return { error: null };
        },
        delete() {
          const filters = [];
          const builder = {
            eq(column, value) {
              filters.push({ column, value });
              return builder;
            },
            then(onFulfilled, onRejected) {
              calls.push({ table, op: "delete", filters });
              return Promise.resolve({ error: null }).then(onFulfilled, onRejected);
            },
          };
          return builder;
        },
      };
    },
  };
}

describe("save paths drop duplicate players before upsert", () => {
  it("keeps the fuller prediction when the same player is listed twice", async () => {
    const supabase = captureClient();
    await savePredictions(supabase, 33, {
      model: "baseline_history_fit",
      players: [
        { playerName: "Rahm, Jon", dgId: 100, winPct: 0.08 },
        { playerName: "Rahm, Jon", dgId: 100, winPct: 0.11, top10Pct: 0.4, makeCutPct: 0.9 },
        { playerName: "Scheffler, Scottie", dgId: 18417, winPct: 0.2, top10Pct: 0.55 },
      ],
    });
    const rows = supabase.calls[0].rows;
    expect(supabase.calls[0].options).toEqual({ onConflict: "event_id,player_name" });
    expect(rows).toHaveLength(2);
    const rahm = rows.find(row => row.player_name === "Rahm, Jon");
    expect(rahm.win_pct).toBe(0.11);
    expect(rahm.top10_pct).toBe(0.4);
    expect(rahm.make_cut_pct).toBe(0.9);
  });

  it("keeps the earlier result when the later copy is missing fields", async () => {
    const supabase = captureClient();
    await saveResults(supabase, 14, [
      { playerName: "Scheffler, Scottie", dgId: 18417, finishPosition: 1, earnings: 3600000, madeCut: true },
      { playerName: "Scheffler, Scottie", dgId: 18417, finishPosition: 1 },
    ]);
    expect(supabase.calls[0].rows).toHaveLength(1);
    expect(supabase.calls[0].rows[0].earnings).toBe(3600000);
  });

  it("dedupes one round and keeps the other rounds", async () => {
    const supabase = captureClient();
    await saveRounds(supabase, 33, [
      { playerName: "Rahm, Jon", dgId: 100, roundNum: 1, score: 72 },
      { playerName: "Rahm, Jon", dgId: 100, roundNum: 1, score: 70, sgTotal: 1.4 },
      { playerName: "Rahm, Jon", dgId: 100, roundNum: 2, score: 69 },
    ]);
    const rows = supabase.calls[0].rows;
    expect(rows).toHaveLength(2);
    expect(rows.find(row => row.round_num === 1).score).toBe(70);
    expect(rows.find(row => row.round_num === 1).sg_total).toBe(1.4);
    expect(rows.find(row => row.round_num === 2).score).toBe(69);
  });

  it("keeps one skill row per dg id", async () => {
    const supabase = captureClient();
    await saveSkills(supabase, [
      { dgId: 100, playerName: "Rahm, Jon", sgTotal: 1 },
      { dgId: 100, playerName: "Rahm, Jon", sgTotal: 1.2, sgPutt: 0.3 },
    ]);
    expect(supabase.calls[0].rows).toHaveLength(1);
    expect(supabase.calls[0].options).toEqual({ onConflict: "dg_id" });
    expect(supabase.calls[0].rows[0].sg_total).toBe(1.2);
    expect(supabase.calls[0].rows[0].sg_putt).toBe(0.3);
  });

  it("keeps one weather row per round and wave", async () => {
    const supabase = captureClient();
    await saveWeather(supabase, 14, [
      { round_num: 1, wave: "morning", temp_f: 60 },
      { round_num: 1, wave: "morning", temp_f: 62, wind_mph: 12 },
      { round_num: 1, wave: "afternoon", temp_f: 70 },
    ]);
    expect(supabase.calls[0].rows).toHaveLength(2);
    expect(supabase.calls[0].rows.find(row => row.wave === "morning").wind_mph).toBe(12);
  });
});

describe("unmatched courses", () => {
  it("keeps one miss per event and clears it after a match", async () => {
    const supabase = captureClient();
    await recordCourseMiss(supabase, {
      tour: "pga",
      eventId: 26,
      calendarYear: 1988,
      course: "The Country Club",
      reason: "no coordinates for 1988; The Country Club does not match Oakmont Country Club",
      candidates: "Oakmont Country Club",
    });
    expect(supabase.calls[0].table).toBe("golf_course_match_misses");
    expect(supabase.calls[0].options).toEqual({ onConflict: "tour,datagolf_event_id,calendar_year" });
    expect(supabase.calls[0].rows).toMatchObject({
      tour: "pga",
      datagolf_event_id: 26,
      calendar_year: 1988,
      course: "The Country Club",
      candidates: "Oakmont Country Club",
    });

    await clearCourseMiss(supabase, { tour: "pga", eventId: 26, calendarYear: 1988 });
    expect(supabase.calls[1].op).toBe("delete");
    expect(supabase.calls[1].filters).toEqual([
      { column: "tour", value: "pga" },
      { column: "datagolf_event_id", value: 26 },
      { column: "calendar_year", value: 1988 },
    ]);
  });

  it("surfaces a miss write error", async () => {
    const supabase = {
      from() {
        return { upsert: () => ({ error: { message: "permission denied for table golf_course_match_misses" } }) };
      },
    };
    await expect(recordCourseMiss(supabase, {
      eventId: 14,
      calendarYear: 1990,
      course: "Augusta National GC",
      reason: "no coordinates for 1990",
    })).rejects.toThrow("permission denied for table golf_course_match_misses");
  });
});
