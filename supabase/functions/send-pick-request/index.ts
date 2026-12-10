import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { serveEdge } from "../_shared/cors.js";
import { buildPickRequests, nextOpenEvent } from "./recipients.js";

const resendApiKey = Deno.env.get("RESEND_API_KEY");
const supabaseUrl = Deno.env.get("SUPABASE_URL");
const supabaseKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");

type PickMail = {
  to: string;
  poolName: string;
  poolSlug: string;
  name: string;
  subject: string;
  url: string;
  event: {
    week_number: number;
    name: string;
    course?: string | null;
    purse?: number | null;
    start_date?: string | null;
    end_date?: string | null;
  };
};

function emailHtml(request: PickMail) {
  const tournament = request.event;
  return `
            <div style="font-family: sans-serif; max-width: 500px; margin: 0 auto; background: #080f1a; color: #f1f5f9; padding: 40px; border-radius: 16px;">
              <h1 style="color: #22c55e; font-size: 28px;">⛳ Golf Pool</h1>
              <h2 style="color: #f1f5f9;">Week ${tournament.week_number} Pick Request</h2>
              <p style="color: #94a3b8;">Hey ${request.name}, time to make your pick for <strong>${request.poolName}</strong>!</p>
              
              <div style="background: rgba(255,255,255,0.05); border-radius: 12px; padding: 20px; margin: 20px 0;">
                <p style="margin: 8px 0; color: #f1f5f9;">🏆 <strong>${tournament.name}</strong></p>
                <p style="margin: 8px 0; color: #94a3b8;">📍 ${tournament.course || "TBD"}</p>
                <p style="margin: 8px 0; color: #94a3b8;">💰 Purse: $${Number(tournament.purse || 0).toLocaleString()}</p>
                <p style="margin: 8px 0; color: #94a3b8;">📅 ${tournament.start_date || "TBD"} – ${tournament.end_date || "TBD"}</p>
                <p style="margin: 8px 0; color: #94a3b8;">Pool: ${request.poolName}</p>
              </div>

              <a href="${request.url}" style="display: inline-block; background: #22c55e; color: #080f1a; padding: 14px 28px; border-radius: 10px; text-decoration: none; font-weight: 700; margin: 10px 0;">
                Submit My Pick →
              </a>

              <p style="color: #475569; font-size: 12px; margin-top: 30px;">
                Reply to this email and it goes to help@baggersgolf.com. Or log in at baggersgolf.com to submit your pick.
              </p>
            </div>
          `;
}

serveEdge(async () => {
  const supabase = createClient(supabaseUrl!, supabaseKey!);

  const { data: tournaments } = await supabase
    .from("tournaments")
    .select("*")
    .order("week_number");

  const event = nextOpenEvent(tournaments || []);
  if (!event) {
    return new Response("No upcoming tournament found", { status: 404 });
  }

  const [{ data: pools }, { data: links }, { data: memberships }] = await Promise.all([
    supabase.from("pools").select("id, name, slug, status").eq("status", "active"),
    supabase.from("pool_tournaments").select("pool_id, counts, picks_locked, pick_deadline").eq("tournament_id", event.id),
    supabase.from("pool_memberships").select("pool_id, profile_id, status, profiles(id, name, email)").eq("status", "active"),
  ]);

  const requests = buildPickRequests({
    event,
    pools: pools || [],
    links: links || [],
    memberships: memberships || [],
  });

  if (requests.length === 0) {
    return new Response(JSON.stringify({ success: true, sent: 0 }), {
      headers: { "Content-Type": "application/json" },
    });
  }

  // One message per pool. Do not log addresses.
  const results = await Promise.all(
    requests.map(async (request: PickMail) => {
      const res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${resendApiKey}`,
        },
        body: JSON.stringify({
          from: "picks@baggersgolf.com",
          reply_to: "help@baggersgolf.com",
          to: request.to,
          subject: request.subject,
          html: emailHtml(request),
        }),
      });
      return { pool: request.poolSlug, status: res.status };
    })
  );

  return new Response(JSON.stringify({ success: true, sent: results.length, results }), {
    headers: { "Content-Type": "application/json" },
  });
});
