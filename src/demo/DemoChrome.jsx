// ============================================================
// DemoChrome.jsx
// ------------------------------------------------------------
// The demo banner and the one-click sign-in card. Both render
// nothing useful in a normal build: the banner returns null,
// and the sign-in card is only mounted when demo mode is on.
// ============================================================

import { BORDER, BILLS_RED, BILLS_WHITE } from "../lib/constants.js";
import {
  DEMO_ADMIN_EMAIL,
  DEMO_ADMIN_NAME,
  DEMO_BANNER,
  DEMO_COMMISSIONER_EMAIL,
  DEMO_COMMISSIONER_NAME,
  DEMO_MEMBER_EMAIL,
  DEMO_MEMBER_NAME,
  DEMO_NEW_EMAIL,
  DEMO_NEW_NAME,
} from "./identity.js";

export function DemoBanner() {
  if (import.meta.env.VITE_DEMO_MODE !== "true") return null;
  return (
    <div style={{
      position: "fixed",
      top: 0,
      left: 0,
      right: 0,
      zIndex: 250,
      height: 34,
      boxSizing: "border-box",
      display: "flex",
      alignItems: "center",
      justifyContent: "center",
      background: "rgba(4,13,31,0.94)",
      borderBottom: "1px solid rgba(198,12,48,0.45)",
      color: "#cbd5e1",
      fontSize: 12,
      fontFamily: "'DM Sans', sans-serif",
      letterSpacing: "0.01em",
      padding: "0 12px",
      textAlign: "center",
    }}>
      {DEMO_BANNER}
    </div>
  );
}

export function DemoSignIn({ onEnter, authError }) {
  const buttonBase = {
    width: "100%",
    borderRadius: 10,
    padding: "12px 14px",
    fontFamily: "'DM Sans', sans-serif",
    cursor: "pointer",
    textAlign: "left",
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div style={{ fontSize: 13, color: "#94a3b8", textAlign: "center", lineHeight: 1.5 }}>
        Look around as a sample player. Nothing here is a real member, and changes disappear when you reload.
      </div>
      {authError && (
        <div style={{ background: "rgba(198,12,48,0.1)", border: "1px solid rgba(198,12,48,0.3)", borderRadius: 8, padding: "10px 14px", color: "#f87171", fontSize: 13 }}>
          {authError}
        </div>
      )}
      <button type="button" onClick={() => onEnter(DEMO_MEMBER_EMAIL)}
        style={{ ...buttonBase, background: BILLS_RED, border: "none", color: BILLS_WHITE }}>
        <div style={{ fontSize: 14, fontWeight: 700 }}>View as {DEMO_MEMBER_NAME}</div>
        <div style={{ fontSize: 11, opacity: 0.85, marginTop: 2 }}>Sample member · two season pools and Mookie's Pool</div>
      </button>
      <button type="button" onClick={() => onEnter(DEMO_ADMIN_EMAIL)}
        style={{ ...buttonBase, background: "transparent", border: `1px solid ${BORDER}`, color: "#cbd5e1" }}>
        <div style={{ fontSize: 13, fontWeight: 600 }}>View as {DEMO_ADMIN_NAME}</div>
        <div style={{ fontSize: 11, color: "#64748b", marginTop: 2 }}>Sample admin · includes the admin screens</div>
      </button>
      <button type="button" onClick={() => onEnter(DEMO_NEW_EMAIL)}
        style={{ ...buttonBase, background: "transparent", border: `1px solid ${BORDER}`, color: "#cbd5e1" }}>
        <div style={{ fontSize: 13, fontWeight: 600 }}>View as {DEMO_NEW_NAME}, new player</div>
        <div style={{ fontSize: 11, color: "#64748b", marginTop: 2 }}>No pool yet · create one or join</div>
      </button>
      <button type="button" onClick={() => onEnter(DEMO_COMMISSIONER_EMAIL)}
        style={{ ...buttonBase, background: "transparent", border: `1px solid ${BORDER}`, color: "#cbd5e1" }}>
        <div style={{ fontSize: 13, fontWeight: 600 }}>Sign in as {DEMO_COMMISSIONER_NAME}, commissioner of Weekend Warriors</div>
        <div style={{ fontSize: 11, color: "#64748b", marginTop: 2 }}>Second sample pool · not an admin of Baggers</div>
      </button>
    </div>
  );
}
