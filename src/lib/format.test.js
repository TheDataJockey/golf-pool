// ============================================================
// format.test.js
// ------------------------------------------------------------
// Automated tests for format.js. Run these with `npm run test`.
//
// "describe" groups related tests together under a label, and
// "it" (or "test") describes one specific check — read the
// string inside it like a sentence: "it formats zero as $0".
// "expect(actual).toBe(expected)" fails the test loudly if the
// two values don't match exactly.
// ============================================================
import { describe, it, expect } from "vitest";
import { fmt, fmtFull } from "./format.js";

describe("fmt", () => {
  it("formats small numbers as plain dollars", () => {
    expect(fmt(0)).toBe("$0");
    expect(fmt(750)).toBe("$750");
  });

  it("formats thousands as rounded K", () => {
    expect(fmt(2500)).toBe("$3K");     // rounds up
    expect(fmt(1000)).toBe("$1K");
  });

  it("formats millions as M with two decimals", () => {
    expect(fmt(1500000)).toBe("$1.50M");
    expect(fmt(2000000)).toBe("$2.00M");
  });
});

describe("fmtFull", () => {
  it("always shows two decimal places", () => {
    expect(fmtFull(0)).toBe("$0.00");
    expect(fmtFull(1234567.5)).toBe("$1,234,567.50");
  });

  it("handles a string number the same as a real number", () => {
    // fmtFull runs its input through Number(), so a numeric
    // string works the same as an actual number would.
    expect(fmtFull("500")).toBe("$500.00");
  });
});
