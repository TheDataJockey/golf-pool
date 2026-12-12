import { describe, expect, it } from "vitest";
import { reminderEmail } from "./email.js";

describe("reminderEmail", () => {
  const mail = reminderEmail({
    kind: "morning_before",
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

  it("uses a last-call subject for the 6 PM note", () => {
    const last = reminderEmail({
      kind: "last_call",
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

  it("announces the field without treating names as markup", () => {
    const note = reminderEmail({
      kind: "field_set",
      name: "Casey",
      poolName: "Baggers",
      poolSlug: "baggers",
      week: 17,
      eventName: "THE CJ CUP",
      deadline: "2026-05-21T12:00:00Z",
      profileId: "a",
      token: "11111111-1111-4111-8111-111111111111",
      fieldCount: 2,
      fieldNames: ["Scheffler", "A <b>Name</b>"],
    });
    expect(note.subject).toBe("The field is set: Week 17 — Baggers");
    expect(note.html).toContain("The field is set");
    expect(note.html).toContain("2 players in the field");
    expect(note.html).toContain("A &lt;b&gt;Name&lt;/b&gt;");
    expect(note.html).not.toContain("<b>Name</b>");
  });
});
