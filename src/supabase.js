// ============================================================
// supabase.js
// ------------------------------------------------------------
// Creates ONE shared connection to Supabase (our database, login
// system, and file storage) that every other file in the app
// imports and reuses, instead of each file connecting separately.
//
// The URL and key below are read from environment variables in
// a git-ignored `.env` file (see VITE_SUPABASE_URL and
// VITE_SUPABASE_ANON_KEY) — never hard-code real credentials
// directly in a source file.
//
// This is the public "anon" key, which is safe to ship to
// browsers: it can only do what Supabase's Row Level Security
// (RLS) rules, configured on the Supabase side, allow it to do.
// ============================================================
import { createClient } from "@supabase/supabase-js";

// The live client is what every normal build uses. Demo builds
// (VITE_DEMO_MODE=true) never construct it — they use the in-memory
// fixture client instead, so the page cannot reach the real project.
function createLiveClient() {
  return createClient(
    import.meta.env.VITE_SUPABASE_URL,
    import.meta.env.VITE_SUPABASE_ANON_KEY
  );
}

export const supabase = import.meta.env.VITE_DEMO_MODE === "true"
  ? (await import("./demo/demoClient.js")).createDemoClient()
  : createLiveClient();