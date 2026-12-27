import { describe, expect, it } from "vitest";
import { publicErrorMessage } from "./publicCopy.js";

describe("publicErrorMessage", () => {
  it("keeps ordinary user-facing messages", () => {
    expect(publicErrorMessage("Picks are closed for this tournament.")).toBe("Picks are closed for this tournament.");
  });

  it("hides vendor, policy, and repo details", () => {
    expect(publicErrorMessage("new row violates row-level security policy")).toBe("Something went wrong. Please try again.");
    expect(publicErrorMessage("See README.md for the fix.")).toBe("Something went wrong. Please try again.");
    expect(publicErrorMessage("no datagolf win odds for this event yet")).toBe("Win odds aren't available for this event yet.");
    expect(publicErrorMessage("Supabase silently blocked the update")).toBe("Something went wrong. Please try again.");
  });

  it("uses the provided fallback when the message is empty", () => {
    expect(publicErrorMessage("", "Please try again.")).toBe("Please try again.");
  });
});
