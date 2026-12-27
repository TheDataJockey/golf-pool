// User-facing copy must stay free of internal vendor names, database
// policy details, and repo docs. Raw backend messages can leak those.

const INTERNAL_COPY = /supabase|row[- ]level security|\brls\b|readme\.md|datagolf/i;

export function publicErrorMessage(message, fallback = "Something went wrong. Please try again.") {
  const text = String(message || "").trim();
  if (!text) return fallback;
  if (/datagolf win odds/i.test(text)) return "Win odds aren't available for this event yet.";
  if (INTERNAL_COPY.test(text)) return fallback;
  return text;
}
