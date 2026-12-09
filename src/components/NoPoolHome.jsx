// What a signed-in person sees when they belong to no pool.
import { useState } from "react";
import { BG, BORDER, BILLS_RED, BILLS_WHITE } from "../lib/constants.js";
import { DemoBanner } from "../demo/DemoChrome.jsx";
import CreatePoolWizard from "./CreatePoolWizard.jsx";
import JoinPool from "./JoinPool.jsx";
import HelpLink from "./HelpLink.jsx";

const primary = {
  width: "100%", background: BILLS_RED, border: "none", borderRadius: 10, padding: "12px",
  color: BILLS_WHITE, fontSize: 14, fontWeight: 700, cursor: "pointer", fontFamily: "'DM Sans', sans-serif",
};
const secondary = {
  width: "100%", background: "transparent", border: `1px solid ${BORDER}`, borderRadius: 10, padding: "12px",
  color: "#cbd5e1", fontSize: 14, fontWeight: 600, cursor: "pointer", fontFamily: "'DM Sans', sans-serif",
};
const link = {
  background: "transparent", border: "none", color: "#64748b", fontSize: 13, cursor: "pointer",
  fontFamily: "'DM Sans', sans-serif", textDecoration: "underline", textAlign: "center", padding: "4px",
};

// The shareable demo from the baggers-golf-demo project. Sample members, real 2026 golf.
export const DEMO_SITE_URL = "https://baggers-golf-demo.vercel.app";

export default function NoPoolHome({ supabase, email, onJoined, onCreated }) {
  const [mode, setMode] = useState("choose");

  return (
    <div style={{ minHeight: "100vh", background: BG, display: "flex", alignItems: "center", justifyContent: "center", padding: 24 }}>
      <DemoBanner />
      <div style={{ width: "100%", maxWidth: 420, background: "rgba(0,51,141,0.15)", border: `1px solid ${BORDER}`, borderRadius: 20, padding: 32, marginTop: 24 }}>
        {mode === "create" && (
          <CreatePoolWizard supabase={supabase} onCreated={onCreated} onCancel={() => setMode("choose")} />
        )}
        {mode === "join" && (
          <JoinPool embedded supabase={supabase} code="" onJoined={onJoined} onCancel={() => setMode("choose")} />
        )}
        {mode === "choose" && (
          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            <div style={{ fontFamily: "'Playfair Display', serif", fontSize: 22, color: BILLS_WHITE, textAlign: "center" }}>You're not in a pool yet</div>
            <div style={{ fontSize: 13, color: "#94a3b8", textAlign: "center", lineHeight: 1.5, marginBottom: 8 }}>
              Start a pool for your group, join one with an invite, or look around the demo first.
            </div>
            <button type="button" onClick={() => setMode("create")} style={primary}>Create a pool</button>
            <button type="button" onClick={() => setMode("join")} style={secondary}>Join with an invite code</button>
            <a href={DEMO_SITE_URL} target="_blank" rel="noopener noreferrer" style={link}>Try the demo</a>
          </div>
        )}
        <div style={{ textAlign: "center", marginTop: 16 }}>
          <HelpLink email={email} poolName="" page="no-pool" />
        </div>
      </div>
    </div>
  );
}
