import { describe, expect, it } from "vitest";
import { APP_VERSION, HELP_EMAIL, HELP_SUBJECT, helpMailto } from "./help.js";

describe("help mailto", () => {
  it("opens help@ with the subject and the triage fields", () => {
    const href = helpMailto({
      email: "casey.morgan@example.com",
      poolName: "Baggers (sample)",
      page: "mypick",
    });
    expect(href.startsWith(`mailto:${HELP_EMAIL}?`)).toBe(true);
    const url = new URL(href);
    expect(url.searchParams.get("subject")).toBe(HELP_SUBJECT);
    const body = url.searchParams.get("body");
    expect(body).toContain("Email: casey.morgan@example.com");
    expect(body).toContain("Pool: Baggers (sample)");
    expect(body).toContain("Page: mypick");
    expect(body).toContain(`App: ${APP_VERSION}`);
    expect(href.toLowerCase()).not.toContain("password");
    expect(href.toLowerCase()).not.toContain("token");
    expect(href.toLowerCase()).not.toContain("service_role");
  });

  it("leaves blanks when the person has no pool yet", () => {
    const body = new URL(helpMailto({ page: "sign-in" })).searchParams.get("body");
    expect(body).toContain("Email: \n");
    expect(body).toContain("Pool: none");
    expect(body).toContain("Page: sign-in");
  });
});
