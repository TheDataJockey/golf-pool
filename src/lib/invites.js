// Caps and email parsing for pool invites. The database enforces the
// same numbers (private.pool_limits). Change both together.
import { publicErrorMessage } from "./publicCopy.js";

export const MAX_MEMBERS_PER_POOL = 100;
export const MAX_POOLS_PER_USER = 20;
export const MAX_INVITES_PER_DAY = 50;

const EMAIL_PATTERN = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

// Split a paste of addresses. Drops duplicates. Invalid tokens are returned
// separately so the screen can say so before anything is sent.
export function parseEmails(text) {
  const parts = String(text || "").split(/[\s,;]+/).map(part => part.trim().toLowerCase()).filter(Boolean);
  const emails = [];
  const invalid = [];
  const seen = new Set();
  for (const part of parts) {
    if (!EMAIL_PATTERN.test(part)) {
      invalid.push(part);
      continue;
    }
    if (seen.has(part)) continue;
    seen.add(part);
    emails.push(part);
  }
  return { emails, invalid };
}

export function summarizeInvites(results) {
  const list = Array.isArray(results) ? results : [];
  const sent = list.filter(row => row.outcome === "sent" || row.outcome === "send").length;
  const already = list.filter(row => row.outcome === "already_member").length;
  const invalid = list.filter(row => row.outcome === "invalid").length;
  const failed = list.filter(row => row.outcome === "send_failed").length;
  const full = list.some(row => row.outcome === "pool_full");
  const daily = list.some(row => row.outcome === "daily_limit");
  const parts = [];
  if (sent) parts.push(sent === 1 ? "1 invite email sent." : `${sent} invite emails sent.`);
  if (already) parts.push(already === 1 ? "1 person is already in the pool." : `${already} people are already in the pool.`);
  if (invalid) parts.push(invalid === 1 ? "1 address wasn't a valid email." : `${invalid} addresses weren't valid emails.`);
  if (failed) parts.push(failed === 1
    ? "1 invite was saved, but the email didn't send. Copy the link or try again."
    : `${failed} invites were saved, but the emails didn't send. Copy the link or try again.`);
  if (full) parts.push(`This pool is full (${MAX_MEMBERS_PER_POOL} members).`);
  if (daily) parts.push(`You've sent ${MAX_INVITES_PER_DAY} invites today. Try again tomorrow.`);
  if (!parts.length) return "No invites to send. You can copy the link instead.";
  return parts.join(" ");
}

// Live app calls the edge function, which uses the signed-in session.
// The demo never calls the network; it records the invites in memory.
export async function sendPoolInvites(supabase, poolId, emails) {
  const list = (emails || []).map(email => String(email || "").trim()).filter(Boolean);
  if (!list.length) return [];
  if (import.meta.env.VITE_DEMO_MODE === "true") {
    const { data, error } = await supabase.rpc("prepare_pool_invites", { p_pool: poolId, p_emails: list });
    if (error) throw new Error(publicErrorMessage(error.message, "Could not save invites"));
    return Array.isArray(data) ? data : [];
  }
  const { data, error } = await supabase.functions.invoke("send-pool-invites", {
    body: { pool_id: poolId, emails: list },
  });
  if (error) {
    let message = error.message || "Could not send invites";
    try {
      const body = await error.context?.json?.();
      if (body?.error) message = body.error;
    } catch { /* the function body wasn't JSON */ }
    throw new Error(publicErrorMessage(message, "Could not send invites"));
  }
  if (data?.error) throw new Error(publicErrorMessage(data.error, "Could not send invites"));
  return data?.results || [];
}
