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

export const supabase = createClient(
  import.meta.env.VITE_SUPABASE_URL,
  import.meta.env.VITE_SUPABASE_ANON_KEY
);