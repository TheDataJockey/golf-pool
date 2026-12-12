import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { serveEdge } from "../_shared/cors.js";
import { handleUnsubscribe } from "./handler.js";

// Mail clients POST here with no login. verify_jwt is off for that reason.
// The handler only turns pick reminders off for a matching token.
serveEdge(req => handleUnsubscribe(req, {
  supabaseUrl: Deno.env.get("SUPABASE_URL"),
  supabaseKey: Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"),
  createClient,
}));
