// Hourly pick reminders. Sends nothing unless pick_reminders_master_enabled()
// is true. That flag ships false. Pool switches ship false too.
// Addresses are not included in the response and are not logged.

import { buildPickReminders } from "./select.js";
import { reminderEmail } from "./email.js";

function json(body, status) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function sleep(ms) {
  if (!ms) return Promise.resolve();
  return new Promise(resolve => setTimeout(resolve, ms));
}

export async function handlePickReminders(req, deps) {
  if (req.method !== "POST") return json({ error: "POST only" }, 405);

  let body = {};
  try {
    body = await req.json();
  } catch {
    body = {};
  }
  const dryRun = body?.dry_run === true;
  if (!deps.supabaseUrl || !deps.supabaseKey) return json({ error: "not configured" }, 500);

  const supabase = deps.createClient(deps.supabaseUrl, deps.supabaseKey);
  const master = await supabase.rpc("pick_reminders_master_enabled");
  if (master.error) return json({ error: "could not read the reminder switch" }, 500);
  const enabled = master.data === true;
  if (!enabled && !dryRun) return json({ ok: true, sent: 0, reason: "off" }, 200);

  const inputs = await supabase.rpc("pick_reminder_inputs");
  if (inputs.error || !inputs.data) return json({ error: "could not read reminder inputs" }, 500);

  const now = body.now ? new Date(body.now) : new Date();
  const planned = buildPickReminders({
    now,
    master: enabled,
    preview: dryRun,
    pools: inputs.data.pools,
    events: inputs.data.events,
    members: inputs.data.members,
    picks: inputs.data.picks,
    sends: inputs.data.sends,
    field: inputs.data.field,
  });

  if (dryRun) {
    const byPool = new Map();
    for (const row of planned) byPool.set(row.poolSlug, (byPool.get(row.poolSlug) || 0) + 1);
    return json({
      ok: true,
      dry_run: true,
      master: enabled,
      would_send: planned.length,
      pools: [...byPool.entries()].map(([slug, count]) => ({ slug, count })),
    }, 200);
  }

  if (planned.length === 0) return json({ ok: true, sent: 0, failed: 0 }, 200);
  if (!deps.resendApiKey) return json({ error: "mail is not configured" }, 500);

  const claim = await supabase.rpc("claim_pick_reminders", {
    p_rows: planned.map(row => ({
      pool_id: row.poolId,
      profile_id: row.profileId,
      tournament_id: row.tournamentId,
      kind: row.kind,
    })),
    p_now: now.toISOString(),
  });
  if (claim.error) return json({ error: "could not reserve reminders" }, 500);

  const claimed = Array.isArray(claim.data) ? claim.data : [];
  const plannedByKey = new Map(planned.map(row => [
    `${row.poolId}:${row.profileId}:${row.tournamentId}:${row.kind}`,
    row,
  ]));
  let sent = 0;
  let failed = 0;
  const paceMs = deps.paceMs ?? 600;

  for (let i = 0; i < claimed.length; i += 1) {
    const row = claimed[i];
    if (i > 0) await sleep(paceMs);
    const extra = plannedByKey.get(`${row.pool_id}:${row.profile_id}:${row.tournament_id}:${row.kind}`) || {};
    const mail = reminderEmail({
      kind: row.kind,
      name: row.member_name,
      poolName: row.pool_name,
      poolSlug: row.pool_slug,
      week: row.week_number,
      eventName: row.event_name,
      course: row.course,
      deadline: row.deadline,
      profileId: row.profile_id,
      token: row.token,
      functionsBase: deps.supabaseUrl,
      fieldCount: extra.fieldCount,
      fieldNames: extra.fieldNames,
    });
    let status = "failed";
    try {
      const res = await deps.fetchImpl("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${deps.resendApiKey}`,
          "Idempotency-Key": `pick-reminder/${row.pool_id}/${row.profile_id}/${row.tournament_id}/${row.kind}`,
        },
        body: JSON.stringify({
          from: "picks@baggersgolf.com",
          reply_to: "help@baggersgolf.com",
          to: row.email,
          subject: mail.subject,
          html: mail.html,
          text: mail.text,
          headers: mail.headers,
        }),
      });
      if (res.ok || res.status === 409) status = "sent";
      else if (typeof res.text === "function") await res.text().catch(() => {});
    } catch {
      status = "failed";
    }
    await supabase.rpc("finish_pick_reminder", { p_id: row.id, p_status: status });
    if (status === "sent") sent += 1;
    else failed += 1;
  }

  return json({ ok: true, sent, failed }, 200);
}
