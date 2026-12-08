import { describe, expect, it } from "vitest";
import { inviteEmail } from "../../supabase/functions/send-pool-invites/email.js";
import {
  MAX_INVITES_PER_DAY,
  MAX_MEMBERS_PER_POOL,
  MAX_POOLS_PER_USER,
  parseEmails,
  summarizeInvites,
} from "./invites.js";

describe("parseEmails", () => {
  it("splits, lowercases, and drops duplicates", () => {
    const parsed = parseEmails(" Pat@Example.com, pat@example.com\nquinn@example.com; ");
    expect(parsed.emails).toEqual(["pat@example.com", "quinn@example.com"]);
    expect(parsed.invalid).toEqual([]);
  });

  it("keeps tokens that are not emails", () => {
    expect(parseEmails("nope, sam@example.com").invalid).toEqual(["nope"]);
  });
});

describe("summarizeInvites", () => {
  it("says when the pool or the day is full", () => {
    const text = summarizeInvites([
      { outcome: "sent" },
      { outcome: "pool_full" },
      { outcome: "daily_limit" },
    ]);
    expect(text).toContain("1 invite email sent.");
    expect(text).toContain(`full (${MAX_MEMBERS_PER_POOL} members)`);
    expect(text).toContain(`${MAX_INVITES_PER_DAY} invites today`);
  });

  it("offers the link when nothing was sent", () => {
    expect(summarizeInvites([])).toMatch(/copy the link/i);
  });
});

describe("invite email", () => {
  it("names the pool and links to /join/<code> with sample people only", () => {
    const mail = inviteEmail({
      poolName: "Tuesday Night",
      commissioner: "Alex Rivera",
      season: 2026,
      url: "https://baggersgolf.com/join/abc123",
    });
    expect(mail.subject).toBe("You're invited to Tuesday Night");
    expect(mail.text).toContain("https://baggersgolf.com/join/abc123");
    expect(mail.html).toContain("https://baggersgolf.com/join/abc123");
    expect(mail.html).toContain("Alex Rivera");
    expect(mail.html).not.toMatch(/@gmail\./);
    expect(mail.text).toMatch(/ignore this email/i);
  });

  it("escapes a name that contains HTML", () => {
    const mail = inviteEmail({
      poolName: "<script>",
      commissioner: "Alex",
      season: 2026,
      url: "https://baggersgolf.com/join/ok",
    });
    expect(mail.html).not.toContain("<script>");
    expect(mail.html).toContain("&lt;script&gt;");
  });
});

describe("caps", () => {
  it("keeps the published numbers", () => {
    expect(MAX_MEMBERS_PER_POOL).toBe(100);
    expect(MAX_POOLS_PER_USER).toBe(20);
    expect(MAX_INVITES_PER_DAY).toBe(50);
  });
});
