// Archived production source, read from the live project. Not the
// entrypoint — index.ts refuses to send. The live function is still
// deployed with JWT verification turned off.

const resendKey = Deno.env.get("RESEND_API_KEY");
const adminEmail = Deno.env.get("ADMIN_EMAIL");

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

Deno.serve(async (_req) => {
  if (_req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  console.log("Admin email:", adminEmail);
  console.log("Resend key exists:", !!resendKey);

  let body;
  try {
    const text = await _req.text();
    body = JSON.parse(text);
  } catch {
    return new Response(JSON.stringify({ error: "Invalid body" }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  const { job_name, status, details } = body;

  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${resendKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from: "Baggers Golf Pool <commissioner@baggersgolf.com>",
      to: [adminEmail],
      subject: `✅ Baggers Cron: ${job_name} completed successfully`,
      html: `
        <div style="font-family: sans-serif; max-width: 480px; margin: 0 auto; padding: 32px;">
          <h2 style="color: #C60C30;">✅ Cron Job Completed</h2>
          <p><strong>Job:</strong> ${job_name}</p>
          <p><strong>Status:</strong> ${status}</p>
          <p><strong>Time:</strong> ${new Date().toLocaleString("en-US", { timeZone: "America/New_York" })} ET</p>
          ${details ? `<pre style="background: #f1f5f9; padding: 16px; border-radius: 8px; font-size: 12px;">${JSON.stringify(details, null, 2)}</pre>` : ""}
          <a href="https://baggersgolf.com" style="background: #C60C30; color: white; padding: 12px 24px; border-radius: 8px; text-decoration: none; font-weight: bold; display: inline-block; margin-top: 16px;">View Baggers Golf Pool →</a>
        </div>
      `,
    }),
  });

  const resendResult = await res.json();
  console.log("Resend status:", res.status);
  console.log("Resend result:", JSON.stringify(resendResult));

  return new Response(JSON.stringify({ success: true, result: resendResult }), {
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
});
