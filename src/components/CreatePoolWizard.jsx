// Name the pool, then optionally invite friends. One primary button per step.
import { useState } from "react";
import { BORDER, BILLS_RED, BILLS_WHITE } from "../lib/constants.js";
import { parseEmails, sendPoolInvites, summarizeInvites } from "../lib/invites.js";
import { currentSiteOrigin } from "../lib/accounts.js";
import { inviteUrl } from "../lib/pools.js";
import { publicErrorMessage } from "../lib/publicCopy.js";

const inputStyle = {
  width: "100%", background: "rgba(255,255,255,0.06)", border: `1px solid ${BORDER}`, borderRadius: 10,
  padding: "12px 16px", color: BILLS_WHITE, fontSize: 14, fontFamily: "'DM Sans', sans-serif", outline: "none", boxSizing: "border-box",
};
const primary = {
  width: "100%", background: BILLS_RED, border: "none", borderRadius: 10, padding: "12px",
  color: BILLS_WHITE, fontSize: 14, fontWeight: 700, cursor: "pointer", fontFamily: "'DM Sans', sans-serif",
};
const secondary = {
  width: "100%", background: "transparent", border: `1px solid ${BORDER}`, borderRadius: 10, padding: "12px",
  color: "#cbd5e1", fontSize: 14, fontWeight: 600, cursor: "pointer", fontFamily: "'DM Sans', sans-serif",
};

export default function CreatePoolWizard({ supabase, onCreated, onCancel }) {
  const [step, setStep] = useState("name");
  const [name, setName] = useState("");
  const [format, setFormat] = useState("season");
  const [season, setSeason] = useState(String(new Date().getFullYear()));
  const [emailsText, setEmailsText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [link, setLink] = useState("");
  const [summary, setSummary] = useState("");
  const [poolId, setPoolId] = useState(null);

  function chooseFormat(next) {
    setFormat(next);
    // The seeded majors and signature lists are for 2027. Nudge a
    // 2026 form to that year. Leave any other year the person typed.
    if (next !== "season" && season === "2026") setSeason("2027");
    if (next === "season" && season === "2027") setSeason(String(new Date().getFullYear()));
  }

  async function create(sendEmails) {
    if (busy) return;
    setBusy(true);
    setError("");
    const { emails, invalid } = parseEmails(sendEmails ? emailsText : "");
    const { data, error: createError } = await supabase.rpc("create_pool", {
      p_name: name.trim(),
      p_season: Number(season),
      p_pool_type: format,
    });
    if (createError || !data) {
      setBusy(false);
      setError(publicErrorMessage(createError?.message, "Could not create the pool"));
      return;
    }
    const { data: mine } = await supabase.from("v_my_pools").select("pool_id, invite_code").eq("pool_id", data);
    const row = (mine || []).find(pool => (pool.pool_id || pool.id) === data) || (mine || [])[0];
    const code = row?.invite_code || "";
    setPoolId(data);
    setLink(code ? inviteUrl(currentSiteOrigin(), code) : "");
    let results = invalid.map(email => ({ email, outcome: "invalid" }));
    if (emails.length) {
      try {
        results = results.concat(await sendPoolInvites(supabase, data, emails));
      } catch (err) {
        setError(publicErrorMessage(err.message, "The pool was created, but the invites didn't send."));
      }
    }
    setSummary(emails.length || invalid.length ? summarizeInvites(results) : "Share the link whenever you're ready.");
    setBusy(false);
    setStep("done");
  }

  if (step === "done") {
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <div style={{ fontFamily: "'Playfair Display', serif", fontSize: 22, color: BILLS_WHITE, textAlign: "center" }}>{name.trim()} is ready</div>
        <div style={{ fontSize: 13, color: "#94a3b8", textAlign: "center", lineHeight: 1.5 }}>{summary}</div>
        {link && <div style={{ fontSize: 12, color: "#cbd5e1", wordBreak: "break-all", textAlign: "center" }}>{link}</div>}
        {error && <div style={{ color: "#f87171", fontSize: 13, textAlign: "center" }}>{error}</div>}
        {link && (
          <button type="button" onClick={() => navigator.clipboard?.writeText(link)} style={primary}>Copy invite link</button>
        )}
        <button type="button" onClick={() => onCreated(poolId)} style={link ? secondary : primary}>Open my pool</button>
      </div>
    );
  }

  if (step === "invite") {
    return (
      <form onSubmit={event => { event.preventDefault(); create(true); }} style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <div style={{ fontFamily: "'Playfair Display', serif", fontSize: 22, color: BILLS_WHITE, textAlign: "center" }}>Invite friends</div>
        <div style={{ fontSize: 13, color: "#94a3b8", textAlign: "center", lineHeight: 1.5 }}>
          Optional. Paste emails, separated by commas or new lines. Each person gets a link to {name.trim() || "your pool"}.
        </div>
        <textarea value={emailsText} onChange={event => setEmailsText(event.target.value)} aria-label="Friends' emails" rows={5}
          placeholder={"friend@example.com\nanother@example.com"} style={{ ...inputStyle, resize: "vertical" }} />
        {error && <div role="alert" style={{ color: "#f87171", fontSize: 13, textAlign: "center" }}>{error}</div>}
        <button type="submit" disabled={busy} style={{ ...primary, opacity: busy ? 0.7 : 1 }}>{busy ? "Creating..." : "Create pool"}</button>
        <button type="button" disabled={busy} onClick={() => create(false)} style={secondary}>Skip for now</button>
      </form>
    );
  }

  return (
    <form onSubmit={event => { event.preventDefault(); if (name.trim()) setStep("invite"); }} style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div style={{ fontFamily: "'Playfair Display', serif", fontSize: 22, color: BILLS_WHITE, textAlign: "center" }}>Name your pool</div>
      <div style={{ fontSize: 13, color: "#94a3b8", textAlign: "center" }}>You'll be the commissioner.</div>
      <input value={name} onChange={event => setName(event.target.value)} placeholder="Pool name" aria-label="Pool name" required style={inputStyle} />
      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        {[
          ["season", "Season", "One golfer a week, scored on prize money."],
          ["majors", "Majors", "Tiers at each major. Best finishes count."],
          ["signature", "Signature", "Elevated events. Same tier card."],
        ].map(([id, label, blurb]) => (
          <button key={id} type="button" aria-pressed={format === id} onClick={() => chooseFormat(id)}
            style={{ textAlign: "left", background: format === id ? "rgba(198,12,48,0.18)" : "transparent", border: `1px solid ${format === id ? BILLS_RED : BORDER}`, borderRadius: 10, padding: "10px 12px", color: BILLS_WHITE, cursor: "pointer" }}>
            <div style={{ fontSize: 14, fontWeight: 700 }}>{label}</div>
            <div style={{ fontSize: 12, color: "#94a3b8", marginTop: 2 }}>{blurb}</div>
          </button>
        ))}
      </div>
      <input value={season} onChange={event => setSeason(event.target.value)} aria-label="Season" inputMode="numeric" required style={inputStyle} />
      {format !== "season" && <div style={{ fontSize: 12, color: "#64748b", textAlign: "center" }}>The year above is the season whose event list this pool copies. 2027 already has both lists.</div>}
      <button type="submit" style={primary}>Next</button>
      {onCancel && <button type="button" onClick={onCancel} style={secondary}>Cancel</button>}
    </form>
  );
}
