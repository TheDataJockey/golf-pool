import { describe, expect, it } from "vitest";
import { buildSeasonImport, parseCsv } from "./poolSeasonCsv.js";

describe("pool season CSV", () => {
  it("ranks members from pick earnings and keeps the weekly rows", () => {
    const records = parseCsv(`season_year,pool_slug,member_name,week_number,tournament_name,golfer_name,finish_position,earnings
2024,baggers-sample,Casey Morgan,1,"Phoenix Open","Scheffler, Scottie",1,"$1,200"
2024,baggers-sample,Casey Morgan,2,Pebble,Morikawa,T5,400
2024,baggers-sample,Jordan Hale,1,Phoenix Open,Schauffele,T8,200
`);
    const [season] = buildSeasonImport(records);
    expect(season.poolSlug).toBe("baggers-sample");
    expect(season.standings.map(row => row.displayName)).toEqual(["Casey Morgan", "Jordan Hale"]);
    expect(season.standings[0].totalEarnings).toBe(1600);
    expect(season.standings[0].place).toBe(1);
    expect(season.picks).toHaveLength(3);
    expect(season.picks[0].tournamentName).toBe("Phoenix Open");
  });

  it("uses a standings-only row when there are no golfer picks", () => {
    const [season] = buildSeasonImport(parseCsv(`season_year,pool_slug,member_name,place,total_earnings,golfer_name
2019,baggers-sample,Riley Park,2,800,
2019,baggers-sample,Avery Brooks,1,1500,
`));
    expect(season.picks).toHaveLength(0);
    expect(season.standings.find(row => row.displayName === "Avery Brooks").place).toBe(1);
    expect(season.standings[0].totalEarnings).toBe(1500);
  });
});
