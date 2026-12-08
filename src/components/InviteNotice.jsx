// A one-line "you're invited to ..." note shown above the sign-in and
// create-account forms when someone arrives from an invite link.
import { useEffect, useState } from "react";
import { BORDER, BILLS_WHITE } from "../lib/constants.js";
import { loadJoinPreview } from "../lib/pools.js";

export default function InviteNotice({ supabase, code }) {
  const [text, setText] = useState("");

  useEffect(() => {
    if (!code || code === "enter") return undefined;
    let cancelled = false;
    loadJoinPreview(supabase, code).then(result => {
      if (cancelled) return;
      setText(result.ok ? result.text.replace(/\?$/, "") : "");
    });
    return () => { cancelled = true; };
  }, [code, supabase]);

  if (!code || code === "enter") return null;
  return (
    <div style={{ background: "rgba(0,51,141,0.25)", border: `1px solid ${BORDER}`, borderRadius: 10, padding: "10px 14px", color: BILLS_WHITE, fontSize: 13, marginBottom: 16, textAlign: "center" }}>
      {text ? `You're invited: ${text.replace(/^Join /, "")}` : "You've been invited to a pool."}
      <div style={{ color: "#94a3b8", fontSize: 12, marginTop: 4 }}>Sign in or create an account and you'll join automatically.</div>
    </div>
  );
}
