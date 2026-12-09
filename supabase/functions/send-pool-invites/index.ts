import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { inviteEmail } from "./email.js";

// Sends one invite email per address the database reserved.
// Uses the caller's login (so only a commissioner gets through) and the
// existing Resend key. Does not log addresses.

const resendApiKey = Deno.env.get("RESEND_API_KEY");
const supabaseUrl = Deno.env.get("SUPABASE_URL");
const anonKey = Deno.env.get("SUPABASE_ANON_KEY");

type Reserved = { email?: string; outcome?: string };

Deno.serve(async (req) => {
  if (req.method !== "POST") {
    return new Response(JSON.stringify({ error: "POST only" }), { status: 405, headers: jsonHeaders() });
  }
  const auth = req.headers.get("Authorization") || "";
  if (!auth.toLowerCase().startsWith("bearer ")) {
    return new Response(JSON.stringify({ error: "sign in first" }), { status: 401, headers: jsonHeaders() });
  }

  let body: { pool_id?: string; emails?: unknown } = {};
  try {
    body = await req.json();
  } catch {
    body = {};
  }
  const poolId = body.pool_id;
  const emails = Array.isArray(body.emails) ? body.emails.filter((item) => typeof item === "string") : [];
  if (!poolId) {
    return new Response(JSON.stringify({ error: "Missing pool" }), { status: 400, headers: jsonHeaders() });
  }

  const supabase = createClient(supabaseUrl!, anonKey!, {
    global: { headers: { Authorization: auth } },
  });

  const prepared = await supabase.rpc("prepare_pool_invites", { p_pool: poolId, p_emails: emails });
  if (prepared.error) {
    return new Response(JSON.stringify({ error: prepared.error.message }), { status: 400, headers: jsonHeaders() });
  }

  const reserved: Reserved[] = Array.isArray(prepared.data) ? prepared.data : [];
  const [{ data: mine }, { data: profileRows }] = await Promise.all([
    supabase.from("v_my_pools").select("pool_id, name, season, invite_code").eq("pool_id", poolId),
    supabase.from("my_profile").select("name"),
  ]);
  const pool = (mine || [])[0] as { name?: string; season?: number; invite_code?: string } | undefined;
  const commissioner = (Array.isArray(profileRows) ? profileRows[0] : profileRows)?.name || "A commissioner";
  const day = new Date().toISOString().slice(0, 10);
  const results: { outcome: string }[] = [];

  for (const row of reserved) {
    if (row.outcome !== "send" || !row.email) {
      results.push({ outcome: row.outcome || "invalid" });
      continue;
    }
    if (!pool?.invite_code) {
      results.push({ outcome: "send_failed" });
      continue;
    }
    const url = `https://baggersgolf.com/join/${encodeURIComponent(pool.invite_code)}`;
    const mail = inviteEmail({
      poolName: pool.name || "a Baggers pool",
      commissioner,
      season: pool.season,
      url,
    });
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${resendApiKey}`,
        "Idempotency-Key": `pool-invite/${poolId}/${row.email}/${day}`,
      },
      body: JSON.stringify({
        from: "picks@baggersgolf.com",
        reply_to: "help@baggersgolf.com",
        to: row.email,
        subject: mail.subject,
        html: mail.html,
        text: mail.text,
      }),
    });
    results.push({ outcome: res.ok ? "sent" : "send_failed" });
  }

  return new Response(JSON.stringify({ results }), { headers: jsonHeaders() });
});

function jsonHeaders() {
  return { "Content-Type": "application/json" };
}
