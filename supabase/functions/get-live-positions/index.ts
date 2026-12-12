// Live leaderboard writer. The browser does not call this. pg_cron does,
// with the sb_secret_ key from Vault. verify_jwt stays on. The handler
// also rejects the public anon key before any DataGolf call.
import { claimJob, datagolfGet, findTournamentWindow, serviceClient } from "../_shared/datagolf.ts";
import { serviceSecrets } from "../_shared/cronAuth.js";
import { serveEdge } from "../_shared/cors.js";
import { handleLivePositions } from "./handler.js";

serveEdge((req) => handleLivePositions(req, {
  secrets: serviceSecrets(),
  serviceClient,
  findTournamentWindow,
  claimJob,
  datagolfGet,
}));
