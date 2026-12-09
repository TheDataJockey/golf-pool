// Invite mail. The signed-in commissioner's JWT is required before any
// database or Resend call. OPTIONS is handled by the shared CORS gate.

import { inviteEmail } from "./email.js";

export function bearerJwt(req) {
  const header = req.headers.get("Authorization") || "";
  const match = header.match(/^Bearer\s+(\S+)\s*$/i);
  const token = match?.[1] || "";
  const parts = token.split(".");
  if (parts.length !== 3 || parts.some(part => part.length === 0)) return null;
  return token;
}

function json(body, status) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

export async function handlePoolInvites(req, deps) {
  if (req.method !== "POST") return json({ error: "POST only" }, 405);
  if (!bearerJwt(req)) return json({ error: "sign in first" }, 401);

  let body = {};
  try {
    body = await req.json();
  } catch {
    body = {};
  }
  const poolId = body.pool_id;
  const emails = Array.isArray(body.emails) ? body.emails.filter(item => typeof item === "string") : [];
  if (!poolId) return json({ error: "Missing pool" }, 400);

  const auth = req.headers.get("Authorization");
  const supabase = deps.createClient(deps.supabaseUrl, deps.anonKey, {
    global: { headers: { Authorization: auth } },
  });

  const prepared = await supabase.rpc("prepare_pool_invites", { p_pool: poolId, p_emails: emails });
  if (prepared.error) return json({ error: prepared.error.message }, 400);

  const reserved = Array.isArray(prepared.data) ? prepared.data : [];
  const [{ data: mine }, { data: profileRows }] = await Promise.all([
    supabase.from("v_my_pools").select("pool_id, name, season, invite_code").eq("pool_id", poolId),
    supabase.from("my_profile").select("name"),
  ]);
  const pool = (mine || [])[0];
  const commissioner = (Array.isArray(profileRows) ? profileRows[0] : profileRows)?.name || "A commissioner";
  const day = new Date().toISOString().slice(0, 10);
  const results = [];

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
    const res = await deps.fetchImpl("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${deps.resendApiKey}`,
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

  return json({ results }, 200);
}
