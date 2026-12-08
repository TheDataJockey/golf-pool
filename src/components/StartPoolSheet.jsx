// Name, season, one Create button. The database checks can_create_pools.
import { useState } from "react";
import { BORDER, BILLS_RED, BILLS_WHITE } from "../lib/constants.js";

export default function StartPoolSheet({ supabase, onCreated, onClose }) {
  const [name, setName] = useState("");
  const [season, setSeason] = useState(String(new Date().getFullYear()));
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function create(event) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    const { data, error: createError } = await supabase.rpc("create_pool", {
      p_name: name.trim(),
      p_season: Number(season),
    });
    setBusy(false);
    if (createError) {
      setError(createError.message || "Could not create the pool");
      return;
    }
    onCreated(data);
  }

  return (
    <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.7)", zIndex: 1000, display: "flex", alignItems: "center", justifyContent: "center", padding: 20 }}
      onClick={event => { if (event.target === event.currentTarget) onClose(); }}>
      <form onSubmit={create} style={{ width: "100%", maxWidth: 380, background: "#071128", border: `1px solid ${BORDER}`, borderRadius: 16, padding: 24, display: "flex", flexDirection: "column", gap: 12 }}>
        <div style={{ fontFamily: "'Playfair Display', serif", fontSize: 20, color: BILLS_WHITE }}>Start a pool</div>
        <input value={name} onChange={event => setName(event.target.value)} placeholder="Pool name" required aria-label="Pool name"
          style={{ background: "rgba(255,255,255,0.06)", border: `1px solid ${BORDER}`, borderRadius: 10, padding: "12px 16px", color: BILLS_WHITE, fontSize: 14 }} />
        <input value={season} onChange={event => setSeason(event.target.value)} placeholder="Season" required aria-label="Season" inputMode="numeric"
          style={{ background: "rgba(255,255,255,0.06)", border: `1px solid ${BORDER}`, borderRadius: 10, padding: "12px 16px", color: BILLS_WHITE, fontSize: 14 }} />
        {error && <div style={{ color: "#f87171", fontSize: 13 }}>{error}</div>}
        <button type="submit" disabled={busy}
          style={{ background: BILLS_RED, border: "none", borderRadius: 10, padding: "12px", color: BILLS_WHITE, fontWeight: 700, cursor: "pointer" }}>
          {busy ? "Creating..." : "Create"}
        </button>
      </form>
    </div>
  );
}
