// Archived production source, read from the live project. Not the
// entrypoint — index.ts refuses to send. The live function is still
// deployed with JWT verification turned off.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const supabaseUrl = Deno.env.get("SUPABASE_URL");
const supabaseKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
const resendKey = Deno.env.get("RESEND_API_KEY");

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

Deno.serve(async (_req) => {
  // Handle CORS preflight
  if (_req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  const supabase = createClient(supabaseUrl!, supabaseKey!);

  let body;
  try {
    const text = await _req.text();
    body = JSON.parse(text);
  } catch {
    return new Response(JSON.stringify({ error: "Invalid request body" }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  const { tagged_name, posted_by, content } = body;
  if (!tagged_name || !posted_by || !content) {
    return new Response(JSON.stringify({ error: "Missing required fields" }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  const { data: bagger } = await supabase
    .from("baggers")
    .select("name, email")
    .eq("name", tagged_name)
    .single();

  if (!bagger?.email) {
    return new Response(JSON.stringify({ error: "Bagger not found" }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${resendKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from: "Baggers Golf Pool <commissioner@baggersgolf.com>",
      to: [bagger.email],
      subject: `${posted_by} tagged you on the Board! 🏌️`,
      html: `
        <div style="font-family: sans-serif; max-width: 480px; margin: 0 auto; background: #040d1f; color: white; padding: 32px; border-radius: 16px;">
          <img src="https://baggersgolf.com/Baggers_Logo.png" alt="Baggers Golf Pool" style="width: 120px; margin-bottom: 24px;" />
          <h2 style="color: #C60C30; margin-bottom: 8px;">You were tagged! 🎯</h2>
          <p style="color: #94a3b8; margin-bottom: 16px;"><strong style="color: white;">${posted_by}</strong> mentioned you on the Baggers Board:</p>
          <div style="background: rgba(198,12,48,0.1); border: 1px solid rgba(198,12,48,0.3); border-radius: 12px; padding: 16px; margin-bottom: 24px;">
            <p style="color: #e2e8f0; margin: 0;">${content}</p>
          </div>
          <a href="https://baggersgolf.com" style="background: #C60C30; color: white; padding: 12px 24px; border-radius: 8px; text-decoration: none; font-weight: bold;">View on Baggers Golf Pool →</a>
        </div>
      `,
    }),
  });

  const result = await res.json();
  return new Response(JSON.stringify({ success: true, result }), {
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
});
