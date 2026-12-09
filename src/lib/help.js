// Mailto for the Help link. The body is only the fields support needs.
import { version } from "../../package.json";

export const HELP_EMAIL = "help@baggersgolf.com";
export const HELP_SUBJECT = "Baggers help";
export const APP_VERSION = version;

export function helpMailto({ email, poolName, page, version: appVersion } = {}) {
  const body = [
    `Email: ${email || ""}`,
    `Pool: ${poolName || "none"}`,
    `Page: ${page || ""}`,
    `App: ${appVersion || APP_VERSION}`,
  ].join("\n");
  return `mailto:${HELP_EMAIL}?subject=${encodeURIComponent(HELP_SUBJECT)}&body=${encodeURIComponent(body)}`;
}
