import { describe, expect, it } from "vitest";
import { reminderEmail } from "./email.js";

describe("reminderEmail", () => {
  const mail = reminderEmail({
    kind: "day_before",
    name: "Casey <script>",
    poolName: "Baggers",
    poolSlug: "baggers",
    week: 17,
    eventName: "THE CJ CUP",
    course: "TPC Craig Ranch",
    deadline: "2026-05-21T12:00:00Z",
    profileId: "a",
    token: "11111111-1111-4111-8111-111111111111",
    functionsBase: "https://example.supabase.co/",
  });

  it("links straight to the pick page and escapes the name", () => {
    expect(mail.subject).toBe("Reminder: Week 17 pick is still open — Baggers");
    expect(mail.html).toContain("https://baggersgolf.com/pick?bagger=a&amp;week=17&amp;pool=baggers");
    expect(mail.html).not.toContain("<script>");
    expect(mail.html).toContain("Casey &lt;script&gt;");
    expect(mail.text).toContain("https://baggersgolf.com/pick?bagger=a&week=17&pool=baggers");
    expect(mail.text).toContain("help@baggersgolf.com");
    expect(mail.html).toContain("Stop pick reminders");
    expect(mail.headers["List-Unsubscribe"]).toBe(
      "<https://example.supabase.co/functions/v1/unsubscribe-pick-reminders?token=11111111-1111-4111-8111-111111111111>",
    );
    expect(mail.headers["List-Unsubscribe-Post"]).toBe("List-Unsubscribe=One-Click");
  });

  it("uses a last-call subject for the second note", () => {
    const last = reminderEmail({
      kind: "hours_before",
      name: "Casey",
      poolName: "Baggers",
      poolSlug: "baggers",
      week: 17,
      eventName: "THE CJ CUP",
      deadline: "2026-05-21T12:00:00Z",
      profileId: "a",
      token: "11111111-1111-4111-8111-111111111111",
    });
    expect(last.subject).toContain("Last call");
    expect(last.html).toContain("Make your pick");
  });
});
