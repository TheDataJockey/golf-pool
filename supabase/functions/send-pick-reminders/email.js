// Pick-reminder mail. Plain HTML, same idea as the invite message.
// Names in here are whatever the caller passes. Tests use samples.

const ORIGIN = "https://baggersgolf.com";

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

function oneLine(value) {
  return String(value ?? "").replace(/[\r\n]+/g, " ").trim();
}

export function formatDeadline(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "the deadline";
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZoneName: "short",
  }).format(date);
}

export function pickLink({ profileId, week, poolSlug }) {
  return `${ORIGIN}/pick?bagger=${profileId}&week=${week}&pool=${encodeURIComponent(poolSlug)}`;
}

export function unsubscribeLink(token) {
  return `${ORIGIN}/reminders/off?token=${encodeURIComponent(token)}`;
}

function nameList(names) {
  const list = (names || []).map(oneLine).filter(Boolean);
  if (list.length === 0) return "";
  if (list.length === 1) return list[0];
  return `${list.slice(0, -1).join(", ")} and ${list[list.length - 1]}`;
}

export function reminderEmail({
  kind,
  name,
  poolName,
  poolSlug,
  week,
  eventName,
  course,
  deadline,
  profileId,
  token,
  functionsBase,
  fieldCount,
  fieldNames,
}) {
  const who = oneLine(name) || "there";
  const pool = oneLine(poolName) || "your pool";
  const event = oneLine(eventName) || "this week's tournament";
  const place = oneLine(course);
  const when = formatDeadline(deadline);
  const url = pickLink({ profileId, week, poolSlug });
  const off = token ? unsubscribeLink(token) : "";
  const fieldSet = kind === "field_set";
  const lastCall = kind === "last_call";
  const count = Number(fieldCount) || 0;
  const preview = nameList(fieldNames);
  const subject = fieldSet
    ? `The field is set: Week ${week} — ${pool}`
    : lastCall
      ? `Last call: Week ${week} pick is still open — ${pool}`
      : `Reminder: Week ${week} pick is still open — ${pool}`;
  const lead = fieldSet
    ? `${who}, the field is set for ${event}.`
    : lastCall
      ? `${who}, last call for ${pool}. You still haven't picked a golfer for ${event}.`
      : `${who}, you haven't picked a golfer yet for ${pool} at ${event}.`;
  const fieldSentence = fieldSet && count
    ? `${count} player${count === 1 ? "" : "s"} in the field${preview ? `, including ${preview}` : ""}.`
    : "";
  const text = [
    lead,
    fieldSentence,
    "",
    `Picks close ${when}.`,
    place ? `Course: ${place}` : "",
    "",
    `Make your pick: ${url}`,
    "",
    "The link opens your pick for this pool. You can change it until the deadline.",
    "",
    off ? `Stop pick reminders for every pool: ${off}` : "To stop these emails, open My Profile and turn pick reminders off.",
    "You can turn them back on under My Profile after you sign in.",
    "",
    "Replies go to help@baggersgolf.com.",
  ].filter(line => line !== "").join("\n");

  const headers = {};
  if (token && functionsBase) {
    const base = String(functionsBase).replace(/\/$/, "");
    const oneClick = `${base}/functions/v1/unsubscribe-pick-reminders?token=${encodeURIComponent(token)}`;
    headers["List-Unsubscribe"] = `<${oneClick}>`;
    headers["List-Unsubscribe-Post"] = "List-Unsubscribe=One-Click";
  }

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
              <h1 style="margin:12px 0 8px;font-size:28px;line-height:1.2;font-weight:700;">${fieldSet ? "The field is set" : lastCall ? "Last call" : "Your pick is still open"}</h1>
              <p style="margin:0 0 8px;font-family:Arial,Helvetica,sans-serif;font-size:16px;line-height:1.5;color:#e2e8f0;">
                ${escapeHtml(lead)}
              </p>
              ${fieldSentence ? `<p style="margin:0 0 8px;font-family:Arial,Helvetica,sans-serif;font-size:16px;line-height:1.5;color:#e2e8f0;">${escapeHtml(fieldSentence)}</p>` : ""}
              <p style="margin:0 0 20px;font-family:Arial,Helvetica,sans-serif;font-size:16px;line-height:1.5;color:#e2e8f0;">
                Picks close <strong style="color:#ffffff;">${escapeHtml(when)}</strong>${place ? ` · ${escapeHtml(place)}` : ""}.
              </p>
              <table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 0 20px;">
                <tr>
                  <td style="background:#C60C30;border-radius:10px;">
                    <a href="${escapeAttr(url)}" style="display:inline-block;padding:14px 28px;font-family:Arial,Helvetica,sans-serif;font-size:15px;font-weight:700;color:#ffffff;text-decoration:none;">Make your pick</a>
                  </td>
                </tr>
              </table>
              <p style="margin:0 0 8px;font-family:Arial,Helvetica,sans-serif;font-size:13px;line-height:1.5;color:#94a3b8;">
                Or copy this link:<br>
                <a href="${escapeAttr(url)}" style="color:#93c5fd;word-break:break-all;">${escapeHtml(url)}</a>
              </p>
              <p style="margin:16px 0 0;font-family:Arial,Helvetica,sans-serif;font-size:13px;line-height:1.5;color:#94a3b8;">
                You can change the pick until the deadline. This note is only for ${escapeHtml(pool)}.
              </p>
              <p style="margin:16px 0 0;font-family:Arial,Helvetica,sans-serif;font-size:12px;line-height:1.5;color:#64748b;">
                ${off ? `<a href="${escapeAttr(off)}" style="color:#93c5fd;">Stop pick reminders</a>. That turns them off for every pool. You can turn them back on under My Profile.` : "To stop these emails, open My Profile and turn pick reminders off."}
              </p>
              <p style="margin:12px 0 0;font-family:Arial,Helvetica,sans-serif;font-size:12px;line-height:1.5;color:#64748b;">
                Replies go to <a href="mailto:help@baggersgolf.com" style="color:#93c5fd;">help@baggersgolf.com</a>.
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  return { subject, text, html, headers };
}
