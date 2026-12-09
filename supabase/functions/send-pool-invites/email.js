// Branded invite email. Plain HTML so it can be rendered for a preview
// and sent by the edge function. Sample names only — never real members.

export function inviteEmail({ poolName, commissioner, season, url }) {
  const name = poolName || "a Baggers pool";
  const who = commissioner || "A commissioner";
  const year = season || "";
  const subject = `You're invited to ${name}`;
  const text = [
    `${who} invited you to ${name}${year ? ` (${year})` : ""} on Baggers Golf Pool.`,
    "",
    `Join the pool: ${url}`,
    "",
    "If you already have an account, the link signs you in and adds you.",
    "If you're new, create an account and you'll land in the pool.",
    "",
    "If this wasn't meant for you, you can ignore this email.",
  ].join("\n");
  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHtml(subject)}</title>
</head>
<body style="margin:0;padding:0;background:#040d1f;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#040d1f;padding:32px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#071128;border:1px solid rgba(0,51,141,0.45);border-radius:16px;">
          <tr>
            <td style="padding:32px 28px;font-family:Georgia,'Times New Roman',serif;color:#ffffff;">
              <div style="font-family:Arial,Helvetica,sans-serif;font-size:12px;letter-spacing:0.14em;color:#C60C30;font-weight:700;">BAGGERS GOLF POOL</div>
              <h1 style="margin:12px 0 8px;font-size:28px;line-height:1.2;font-weight:700;">You're invited</h1>
              <p style="margin:0 0 20px;font-family:Arial,Helvetica,sans-serif;font-size:16px;line-height:1.5;color:#e2e8f0;">
                ${escapeHtml(who)} invited you to <strong style="color:#ffffff;">${escapeHtml(name)}</strong>${year ? ` (${escapeHtml(String(year))})` : ""}.
              </p>
              <table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 0 20px;">
                <tr>
                  <td style="background:#C60C30;border-radius:10px;">
                    <a href="${escapeAttr(url)}" style="display:inline-block;padding:14px 28px;font-family:Arial,Helvetica,sans-serif;font-size:15px;font-weight:700;color:#ffffff;text-decoration:none;">Join the pool</a>
                  </td>
                </tr>
              </table>
              <p style="margin:0 0 8px;font-family:Arial,Helvetica,sans-serif;font-size:13px;line-height:1.5;color:#94a3b8;">
                Or copy this link:<br>
                <a href="${escapeAttr(url)}" style="color:#93c5fd;word-break:break-all;">${escapeHtml(url)}</a>
              </p>
              <p style="margin:16px 0 0;font-family:Arial,Helvetica,sans-serif;font-size:13px;line-height:1.5;color:#94a3b8;">
                Already have an account? The link adds you. New here? Create an account and you'll land in the pool.
              </p>
              <p style="margin:16px 0 0;font-family:Arial,Helvetica,sans-serif;font-size:12px;line-height:1.5;color:#64748b;">
                If this wasn't meant for you, you can ignore this email.
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
  return { subject, text, html };
}

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function escapeAttr(value) {
  return escapeHtml(value).replace(/'/g, "&#39;");
}
