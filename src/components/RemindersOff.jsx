// Standalone page from the unsubscribe link in a pick reminder.
// No login. The token in the URL is the only credential.
import { useEffect, useState } from "react";
import { supabase } from "../supabase.js";
import { BILLS_RED, BILLS_WHITE, BG, BORDER } from "../lib/constants.js";
import { DemoBanner } from "../demo/DemoChrome.jsx";

function tokenFromLocation() {
  if (typeof window === "undefined") return "";
  return new URLSearchParams(window.location.search).get("token") || "";
}

export default function RemindersOff() {
  const token = tokenFromLocation();
  const [state, setState] = useState(token ? "working" : "missing");

  useEffect(() => {
    const previous = document.title;
    document.title = "Pick reminders";
    return () => { document.title = previous; };
  }, []);

  useEffect(() => {
    if (!token) return undefined;
    let cancelled = false;
    supabase.rpc("unsubscribe_pick_reminders", { p_token: token }).then(({ data, error }) => {
      if (cancelled) return;
      if (error || data === "unknown") setState("invalid");
      else setState("off");
    });
    return () => { cancelled = true; };
  }, [token]);

  const copy = {
    working: "One moment.",
    missing: "This link is missing its token. Open the link from the email.",
    invalid: "This link is not valid, or pick reminders are not turned on yet.",
    off: "Pick reminders are off. You can turn them back on under My Profile after you sign in.",
  };

  return (
    <div style={{ minHeight: "100vh", background: BG, color: BILLS_WHITE, padding: 24 }}>
      <DemoBanner />
      <div style={{ maxWidth: 480, margin: "72px auto 0", background: "#071128", border: `1px solid ${BORDER}`, borderRadius: 16, padding: 28 }}>
        <div style={{ fontSize: 12, letterSpacing: "0.14em", color: BILLS_RED, fontWeight: 700 }}>BAGGERS GOLF POOL</div>
        <h1 style={{ fontFamily: "'Playfair Display', serif", fontSize: 28, fontWeight: 700, margin: "12px 0" }}>Pick reminders</h1>
        <p style={{ fontSize: 15, lineHeight: 1.5, color: "#e2e8f0", margin: "0 0 20px" }}>{copy[state]}</p>
        <a href="/" style={{ color: "#93c5fd", fontSize: 14 }}>Back to Baggers</a>
      </div>
    </div>
  );
}
