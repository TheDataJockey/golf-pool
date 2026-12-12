import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { serveEdge } from "../_shared/cors.js";
import { handlePickReminders } from "./handler.js";

// Deploy by hand. Nothing in this repo schedules the job or turns the switch on.
serveEdge(req => handlePickReminders(req, {
  supabaseUrl: Deno.env.get("SUPABASE_URL"),
  supabaseKey: Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"),
  resendApiKey: Deno.env.get("RESEND_API_KEY"),
  createClient,
  fetchImpl: (input: RequestInfo | URL, init?: RequestInit) => fetch(input, init),
}));
