// Disabled entrypoint.
//
// The live function still accepts unauthenticated requests and sends
// mail through Resend. This copy refuses every call so a deploy from
// this repo cannot turn that back on. live-source.ts is the production
// source and is not the entrypoint.
//
// Do not delete the live function until the owner agrees.

import { serveEdge } from "../_shared/cors.js";

serveEdge(() => new Response(JSON.stringify({ error: "send-tag-notification is disabled" }), {
  status: 410,
  headers: { "Content-Type": "application/json" },
}));
