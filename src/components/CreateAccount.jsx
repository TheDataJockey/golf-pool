// "Create account": name, email, password, confirm. One screen, one button.
// After sending it says "Check your email to confirm".
import { useState } from "react";
import { BORDER, BILLS_RED, BILLS_WHITE } from "../lib/constants.js";
import { MIN_PASSWORD, createAccount, validateSignup } from "../lib/accounts.js";

const inputStyle = {
  width: "100%", background: "rgba(255,255,255,0.06)", border: `1px solid ${BORDER}`, borderRadius: 10,
  padding: "12px 16px", color: BILLS_WHITE, fontSize: 14, fontFamily: "'DM Sans', sans-serif", outline: "none", boxSizing: "border-box",
};
const linkStyle = { background: "transparent", border: "none", color: "#94a3b8", fontSize: 13, cursor: "pointer", fontFamily: "'DM Sans', sans-serif", textDecoration: "underline" };

export default function CreateAccount({ supabase, code, initialEmail = "", onSignIn, onForgot }) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState(initialEmail);
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState(null); // { kind, message }
  const [sent, setSent] = useState(false);

  async function submit(event) {
    event.preventDefault();
    if (busy) return;
    const invalid = validateSignup({ name, email, password, confirm });
    if (invalid) { setProblem({ kind: "error", message: invalid }); return; }
    setBusy(true);
    setProblem(null);
    const result = await createAccount(supabase, { name, email, password, code });
    setBusy(false);
    if (result.kind === "confirm") setSent(true);
    else if (result.kind !== "signedin") setProblem(result);
  }

  if (sent) {
    return (
      <div style={{ textAlign: "center", color: BILLS_WHITE }}>
        <div style={{ fontSize: 18, fontWeight: 600, marginBottom: 8 }}>Check your email to confirm</div>
        <div style={{ fontSize: 13, color: "#94a3b8", lineHeight: 1.5 }}>
          We sent a link to {email.trim()}. Open it to finish setting up{code && code !== "enter" ? " and join the pool" : ""}.
        </div>
        <div style={{ marginTop: 16 }}><button type="button" onClick={onSignIn} style={linkStyle}>Back to sign in</button></div>
      </div>
    );
  }

  return (
    <form onSubmit={submit} style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      {problem && (
        <div role="alert" style={{ background: "rgba(198,12,48,0.1)", border: "1px solid rgba(198,12,48,0.3)", borderRadius: 8, padding: "10px 14px", color: "#f87171", fontSize: 13 }}>
          {problem.message}
          {problem.kind === "exists" && (
            <div style={{ marginTop: 8, display: "flex", gap: 16, justifyContent: "center" }}>
              <button type="button" onClick={onSignIn} style={linkStyle}>Sign in</button>
              <button type="button" onClick={() => onForgot(email.trim())} style={linkStyle}>Forgot password</button>
            </div>
          )}
        </div>
      )}
      <input value={name} onChange={e => setName(e.target.value)} placeholder="Your name" aria-label="Your name" autoComplete="name" required style={inputStyle} />
      <input value={email} onChange={e => setEmail(e.target.value)} placeholder="Email" aria-label="Email" type="email" autoComplete="email" required style={inputStyle} />
      <div style={{ position: "relative" }}>
        <input value={password} onChange={e => setPassword(e.target.value)} placeholder={`Password (${MIN_PASSWORD}+ characters)`} aria-label="Password"
          type={show ? "text" : "password"} autoComplete="new-password" minLength={MIN_PASSWORD} required style={{ ...inputStyle, paddingRight: 44 }} />
        <button type="button" onClick={() => setShow(!show)} aria-label={show ? "Hide password" : "Show password"}
          style={{ position: "absolute", right: 12, top: "50%", transform: "translateY(-50%)", background: "transparent", border: "none", color: "#64748b", cursor: "pointer", fontSize: 16 }}>
          {show ? "🙈" : "👁️"}
        </button>
      </div>
      <input value={confirm} onChange={e => setConfirm(e.target.value)} placeholder="Confirm password" aria-label="Confirm password"
        type={show ? "text" : "password"} autoComplete="new-password" required style={inputStyle} />
      <button type="submit" disabled={busy}
        style={{ background: BILLS_RED, border: "none", borderRadius: 10, padding: "12px", color: BILLS_WHITE, fontSize: 14, fontWeight: 700, cursor: "pointer", fontFamily: "'DM Sans', sans-serif", marginTop: 4, opacity: busy ? 0.7 : 1 }}>
        {busy ? "CREATING..." : "CREATE ACCOUNT"}
      </button>
      <div style={{ textAlign: "center" }}>
        <button type="button" onClick={onSignIn} style={linkStyle}>Already have an account? Sign in</button>
      </div>
    </form>
  );
}
