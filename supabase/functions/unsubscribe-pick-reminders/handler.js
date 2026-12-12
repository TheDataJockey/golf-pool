// One-click unsubscribe for mail clients, and a plain page if a person
// opens the function URL. The site link /reminders/off is the one people click.
// This does not send mail and does not echo the token.

const TOKEN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function page(message, status) {
  const safe = String(message)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
  const html = `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8"><title>Pick reminders</title></head>
<body style="margin:0;padding:32px;background:#040d1f;color:#f1f5f9;font-family:Arial,Helvetica,sans-serif;">
  <h1 style="font-size:22px;">Pick reminders</h1>
  <p>${safe}</p>
  <p><a href="https://baggersgolf.com/" style="color:#93c5fd;">Back to Baggers</a></p>
</body>
</html>`;
  return new Response(html, {
    status,
    headers: { "Content-Type": "text/html; charset=utf-8" },
  });
}

export async function handleUnsubscribe(req, deps) {
  if (req.method !== "GET" && req.method !== "POST") {
    return new Response("Method not allowed", { status: 405 });
  }
  if (!deps.supabaseUrl || !deps.supabaseKey) return page("Pick reminders are not available right now.", 500);

  const token = new URL(req.url).searchParams.get("token") || "";
  if (!TOKEN.test(token)) return page("This link is not valid.", 400);

  const supabase = deps.createClient(deps.supabaseUrl, deps.supabaseKey);
  const result = await supabase.rpc("unsubscribe_pick_reminders", { p_token: token });
  if (result.error) return page("We couldn't update that preference. Open the link from the email again.", 500);

  const known = result.data === "unsubscribed" || result.data === "already";
  if (req.method === "POST") return new Response(null, { status: known ? 200 : 404 });

  return page(
    known
      ? "Pick reminders are off. You can turn them back on under My Profile after you sign in."
      : "This link is not valid.",
    known ? 200 : 404,
  );
}
