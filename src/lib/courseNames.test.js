import { describe, expect, it } from "vitest";
import { venuesMatch } from "./courseNames.js";

// Spellings that are the same venue in the live course list, plus a few
// sponsor and word-order changes the schedule has not stored yet.
const SAME = [
  ["Albany, Bahamas", "Albany"],
  ["Albany, Bahamas", "Albany GC"],
  ["Augusta National GC", "Augusta National Golf Club"],
  ["Bay Hill Club & Lodge", "Arnold Palmer's Bay Hill Club & Lodge"],
  ["Corales Golf Club", "Puntacana Resort (Corales Golf Course)"],
  ["Dye's Valley Course", "Dye's Valley Course;Sawgrass Country Club"],
  ["Innisbrook Resort (Copperhead Course)", "Innisbrook Resort and Golf Club - Copperhead Course"],
  ["Innisbrook Resort (Copperhead)", "Innisbrook Resort (Copperhead Course)"],
  ["Keene Trace Golf Club", "Keene Trace Golf Club (Champion Trace)"],
  ["Keene Trace Golf Club (Champions Course)", "Keene Trace Golf Club (Champion Trace)"],
  ["La Quinta Country Club", "Pete Dye Stadium Course;La Quinta Country Club;Nicklaus Tournament Course"],
  ["Nicklaus Tournament Course", "Pete Dye Stadium Course;Nicklaus Tournament Course;La Quinta Country Club"],
  ["Oakmont CC", "Oakmont Country Club"],
  ["PGA National (Champion)", "PGA National  - Champion Course"],
  ["PGA National (Champion)", "PGA National Resort (The Champion Course)"],
  ["PGA National Resort (The Champion)", "PGA National Resort (The Champion Course)"],
  ["Pinehurst Resort (No. 2)", "Pinehurst Resort & Country Club (Course No. 2)"],
  ["Pinehurst Resort &Country Club", "Pinehurst Resort & Country Club (Course No. 2)"],
  ["Royal Birkdale", "Royal Birkdale Golf Club"],
  ["Royal Birkdale GC", "Royal Birkdale Golf Club"],
  ["Royal Troon GC", "Royal Troon"],
  ["Sea Island Golf Club (Plantation)", "Sea Island Golf Club (Seaside Course);Sea Island Golf Club (Plantation Course)"],
  ["Shinnecock Hills", "Shinnecock Hills Golf Club"],
  ["Shinnecock Hills GC", "Shinnecock Hills Golf Club"],
  ["Silverado Resort and Spa (North Course)", "Silverado Resort (North Course)"],
  ["Tahoe Mt. Club (Old Greenwood)", "Tahoe Mountain Club (Old Greenwood)"],
  ["Torrey Pines (South)", "Torrey Pines Golf Course (South Course);Torrey Pines Golf Course (North Course)"],
  ["Torrey Pines Golf Course (North Course)", "Torrey Pines Golf Course (South Course);Torrey Pines Golf Course (North Course)"],
  ["TPC San Antonio (Oaks Course)", "TPC San Antonio - The Oaks Course"],
  ["TPC Sawgrass", "TPC Sawgrass (THE PLAYERS Stadium Course)"],
  ["TPC Sawgrass (THE PLAYERS Stadium Course)", "TPC Sawgrass - THE PLAYERS Stadium Course"],
  ["TPC Scottsdale", "TPC Scottsdale (Stadium Course)"],
  ["Valhalla GC", "Valhalla Golf Club"],
  ["Quail Hollow Club", "Quail Hollow-PGA Championship"],
  ["Pebble Beach GL", "Pebble Beach Golf Links"],
  ["The Riviera Country Club", "Riviera CC"],
  ["Kiawah Island Resort (Ocean)", "Ocean Course at Kiawah Island"],
  ["Royal Lytham & St. Annes", "Royal Lytham St. Anne"],
  ["Royal St. George's GC", "Royal St. George GC"],
  ["St. Andrews", "St. Andrews Links (Old Course)"],
  ["Hazeltine National GC", "Hazeltine National Golf Club"],
  ["Winged Foot GC", "Winged Foot CC"],
  ["El Camaleón Golf Course", "El Camaleon Golf Course"],
];

// A shared word, a shared event, or a nearby town is not the same course.
const DIFFERENT = [
  ["Monterey Peninsula CC", "Pebble Beach Golf Links"],
  ["Monterey Peninsula CC", "Pebble Beach Golf Links;Spyglass Hill Golf Course"],
  ["Oakmont CC", "Pinehurst Resort & Country Club (Course No. 2)"],
  ["Oakmont CC", "Shinnecock Hills Golf Club"],
  ["Oakmont CC", "Oakland Hills CC"],
  ["Oak Hill CC", "Oakmont Country Club"],
  ["Oak Hill CC", "Oakland Hills CC"],
  ["Oak Hill Country Club", "Oakland Hills CC"],
  ["Royal Birkdale", "Royal Troon"],
  ["Royal Birkdale GC", "Royal Portrush Golf Club"],
  ["The Riviera Country Club", "Torrey Pines Golf Course (South Course)"],
  ["The Country Club", "Oakmont Country Club"],
  ["Winged Foot GC", "Valhalla Golf Club"],
  ["Torrey Pines (South)", "Torrey Pines Golf Course (North Course)"],
  ["Sea Island Golf Club (Plantation)", "Sea Island Golf Club (Seaside Course)"],
  ["Bethpage State Park (Black)", "Bethpage State Park (Red)"],
  ["Pinehurst Resort (No. 2)", "Pinehurst Resort (No. 4)"],
  ["Quail Hollow-PGA Championship", "Valhalla Golf Club"],
  ["Accordia Golf Narashino Country Club", "Yokohama Country Club"],
  ["El Camaleón Golf Course at Mayakoba", "El Cardonal at Diamante"],
  ["Champions Course", "Valhalla Golf Club"],
  ["Champions Course", "Keene Trace Golf Club (Champion Trace)"],
  ["St. Andrews", "Royal Troon"],
  ["St. Andrews (Old Course)", "St. Andrews (New Course)"],
  ["Southern Hills CC", "Shinnecock Hills Golf Club"],
  ["Erin Hills", "Shinnecock Hills Golf Club"],
  ["TPC Sawgrass", "TPC Scottsdale"],
  ["The Olympic Club", "Olympia Fields CC (North)"],
  ["Congressional CC", "Oakmont Country Club"],
  ["Medinah CC (No. 3)", "Medinah CC (No. 1)"],
  ["Augusta National GC", "Atlanta Athletic Club"],
];

describe("course names", () => {
  it("treats renamed, abbreviated, and sponsor-prefixed venues as the same course", () => {
    const missed = SAME.filter(([left, right]) => !venuesMatch(left, right));
    expect(missed).toEqual([]);
  });

  it("does not treat a different course as the same venue", () => {
    const crossed = DIFFERENT.filter(([left, right]) => venuesMatch(left, right));
    expect(crossed).toEqual([]);
  });
});
