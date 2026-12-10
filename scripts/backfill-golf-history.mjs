// Calls the backfill edge function until the queue is empty.
//   SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... node scripts/backfill-golf-history.mjs
// SUPABASE_SERVICE_ROLE_KEY is the bearer. The sb_secret_ key passes verify_jwt.
// The key is read from the environment and never printed.
const url = process.env.SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) {
  console.error("Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.");
  process.exit(1);
}

const endpoint = `${url.replace(/\/$/, "")}/functions/v1/backfill-golf-history`;

async function call(body) {
  const response = await fetch(endpoint, {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const text = await response.text();
  let payload = {};
  try { payload = text ? JSON.parse(text) : {}; } catch { payload = { error: text.slice(0, 200) }; }
  return { status: response.status, payload };
}

let guard = 0;
for (;;) {
  guard += 1;
  if (guard > 500) {
    console.error("Stopped after 500 calls. Run the script again to resume.");
    process.exit(1);
  }
  const { status, payload } = await call({ limit: 3 });
  if (payload.estimate) {
    console.log(`Discovered ${payload.discovered} events. About ${payload.estimate.datagolfCalls} DataGolf calls (~${payload.estimate.datagolfMinutes} min at 40/min) and up to ${payload.estimate.openMeteoCallsUpper} Open-Meteo calls.`);
  }
  if (Array.isArray(payload.scheduleNotes) && payload.scheduleNotes.length) {
    console.log(payload.scheduleNotes.join("; "));
  }
  console.log(`status ${status} remaining ${payload.remaining ?? "?"}`);
  if (status === 429 || payload.rateLimited) {
    console.log("Rate limited. Sleeping 5 minutes.");
    await new Promise(resolve => setTimeout(resolve, 5 * 60 * 1000));
    continue;
  }
  if (status >= 400) {
    console.error(payload.error || "backfill failed");
    process.exit(1);
  }
  if ((payload.remaining ?? 0) === 0 && !payload.discovered) break;
  if ((payload.remaining ?? 0) === 0 && payload.discovered) continue;
}
console.log("Backfill finished.");
