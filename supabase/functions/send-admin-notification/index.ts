// Disabled entrypoint.
//
// The live function still accepts unauthenticated requests and sends
// mail through Resend. This copy refuses every call so a deploy from
// this repo cannot turn that back on. live-source.ts is the production
// source and is not the entrypoint.
//
// sync-earnings on the live project still calls this function. That
// call is inside a try/catch, so removing the live function later will
// not stop earnings from syncing. Do not delete it until the owner agrees.

Deno.serve((req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", {
      headers: {
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
      },
    });
  }

  return new Response(JSON.stringify({ error: "send-admin-notification is disabled" }), {
    status: 410,
    headers: { "Content-Type": "application/json" },
  });
});
