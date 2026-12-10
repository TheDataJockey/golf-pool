import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { serveEdge } from "../_shared/cors.js";
import { handlePoolInvites } from "./handler.js";

serveEdge(req => handlePoolInvites(req, {
  supabaseUrl: Deno.env.get("SUPABASE_URL"),
  anonKey: Deno.env.get("SUPABASE_ANON_KEY"),
  resendApiKey: Deno.env.get("RESEND_API_KEY"),
  createClient,
  fetchImpl: (input: RequestInfo | URL, init?: RequestInit) => fetch(input, init),
}));
