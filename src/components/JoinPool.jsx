// One screen: what you're joining, and one Join button.
import { useEffect, useState } from "react";
import { BG, BORDER, BILLS_RED, BILLS_WHITE } from "../lib/constants.js";
import { DemoBanner } from "../demo/DemoChrome.jsx";
import { confirmJoin, loadJoinPreview } from "../lib/pools.js";
import { publicErrorMessage } from "../lib/publicCopy.js";

export default function JoinPool({ supabase, code, onJoined, onCancel, embedded = false }) {
  const [entered, setEntered] = useState(code || "");
  const [preview, setPreview] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!code) return;
    let cancelled = false;
    loadJoinPreview(supabase, code).then(result => {
      if (cancelled) return;
      if (!result.ok) setError(result.error);
      else setPreview(result);
    });
    return () => { cancelled = true; };
  }, [code, supabase]);

  async function lookUp(event) {
    event?.preventDefault();
    setError("");
    setPreview(null);
    const result = await loadJoinPreview(supabase, entered.trim());
    if (!result.ok) setError(result.error);
    else setPreview(result);
  }

  async function join() {
    if (busy) return;
    setBusy(true);
    setError("");
    const { data, error: joinError } = await confirmJoin(supabase, (preview ? entered || code : entered).trim());
    setBusy(false);
    if (joinError) {
      setError(publicErrorMessage(joinError.message, "Invite not valid"));
      return;
    }
    onJoined(data);
  }

  const card = (
      <>
        <div style={{ fontFamily: "'Playfair Display', serif", fontSize: 22, color: BILLS_WHITE, marginBottom: 8, textAlign: "center" }}>
          {preview?.text || "Enter your invite code or open your invite link"}
        </div>
        {!preview && (
          <form onSubmit={lookUp} style={{ display: "flex", flexDirection: "column", gap: 12, marginTop: 16 }}>
            <input value={entered} onChange={event => setEntered(event.target.value)} placeholder="Invite code" aria-label="Invite code"
              style={{ background: "rgba(255,255,255,0.06)", border: `1px solid ${BORDER}`, borderRadius: 10, padding: "12px 16px", color: BILLS_WHITE, fontSize: 14, fontFamily: "'DM Sans', sans-serif", outline: "none" }} />
            <button type="submit" style={{ background: BILLS_RED, border: "none", borderRadius: 10, padding: "12px", color: BILLS_WHITE, fontWeight: 700, cursor: "pointer" }}>Look up</button>
          </form>
        )}
        {error && <div style={{ color: "#f87171", fontSize: 13, marginTop: 12, textAlign: "center" }}>{error}</div>}
        {preview && (
          <button onClick={join} disabled={busy}
            style={{ width: "100%", marginTop: 20, background: BILLS_RED, border: "none", borderRadius: 10, padding: "12px", color: BILLS_WHITE, fontWeight: 700, cursor: "pointer" }}>
            {busy ? "Joining..." : "Join"}
          </button>
        )}
        {onCancel && (
          <button onClick={onCancel} style={{ width: "100%", marginTop: 10, background: "transparent", border: "none", color: "#64748b", cursor: "pointer", fontSize: 13, textDecoration: "underline" }}>
            Not now
          </button>
        )}
      </>
  );

  if (embedded) return card;
  return (
    <div style={{ minHeight: "100vh", background: BG, display: "flex", alignItems: "center", justifyContent: "center", padding: 24 }}>
      <DemoBanner />
      <div style={{ width: "100%", maxWidth: 420, background: "rgba(0,51,141,0.15)", border: `1px solid ${BORDER}`, borderRadius: 20, padding: 32, marginTop: 24 }}>
        {card}
      </div>
    </div>
  );
}
