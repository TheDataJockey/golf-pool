// ============================================================
// AdminMembersPanel.jsx
// ------------------------------------------------------------
// The "Admin Members" tab — only Kyle can see this. It lets him
// manage the people in both pools:
//   - Baggers (main pool members)
//   - Contest members (Mookie's Pool members)
//
// Members are never permanently deleted here — instead, Kyle can
// mark someone "inactive." An inactive member's historical picks
// and scores stay in Supabase forever (nothing is lost), but they
// stop showing up in the current week's UI (leaderboards, pick
// lists, etc.) until reactivated. This matters for a pool that
// runs season after season: someone who skips 2026 shouldn't have
// their name erased from 2025's history.
//
// This requires an `is_active` column on both the `baggers` and
// `contest_members` tables in Supabase (boolean, default true).
// ============================================================
import { useEffect, useState } from "react";
import { BORDER, BILLS_RED, BILLS_WHITE, COLORS } from "../lib/constants.js";
import { publicErrorMessage } from "../lib/publicCopy.js";
import { parseEmails, sendPoolInvites, summarizeInvites } from "../lib/invites.js";
import { inviteUrl } from "../lib/pools.js";
import Avatar from "./Avatar.jsx";

// Props (all passed down from App.jsx):
//   baggers, contestMembers — the FULL, unfiltered member lists
//                              (including inactive ones — this
//                              panel is the one place that needs
//                              to see everybody so Kyle can flip
//                              them back on)
//   supabase   — the shared Supabase client
//   onSaved    — called after any change, so App.jsx refetches data
//   m          — true when viewing on a mobile-sized screen
export default function AdminMembersPanel({ baggers, contestMembers, supabase, onSaved, m, currentPool, poolEvents, onPoolPatch }) {
  // Which sub-tab is showing: the Baggers list or the Contest list
  const [tab,         setTab]         = useState("baggers");
  // ID of the row currently being edited (name/email/pools), or null
  const [editingId,   setEditingId]   = useState(null);
  // The in-progress edits for that row, kept separate from the
  // real data until "Save" is clicked
  const [editData,    setEditData]    = useState({});
  const [showAddForm, setShowAddForm] = useState(false);
  const [newMember,   setNewMember]   = useState({ name: "", email: "", pools: '["main"]' });
  const [saving,      setSaving]      = useState(false);
  const [msg,          setMsg]        = useState("");
  const [inviteText,  setInviteText]  = useState("");
  const [inviteNote,  setInviteNote]  = useState("");
  const [pendingInvites, setPendingInvites] = useState([]);

  useEffect(() => {
    if (!currentPool?.id) return undefined;
    let cancelled = false;
    supabase.from("pool_invites").select("email, status").eq("pool_id", currentPool.id).then(({ data }) => {
      if (!cancelled) setPendingInvites(data || []);
    });
    return () => { cancelled = true; };
  }, [currentPool?.id, supabase]);

  async function sendInvites(list) {
    setSaving(true);
    try {
      const results = await sendPoolInvites(supabase, currentPool.id, list);
      setInviteNote(summarizeInvites(results));
      setInviteText("");
      const { data } = await supabase.from("pool_invites").select("email, status").eq("pool_id", currentPool.id);
      setPendingInvites(data || []);
    } catch (err) {
      setInviteNote(err.message || "Could not send invites");
    }
    setSaving(false);
  }

  // Shows a status message (success or error) for 3 seconds, then
  // clears it automatically.
  function resetMsg() { setTimeout(() => setMsg(""), 3000); }

  // Split each list into active / inactive so we can show two
  // separate sections below. `!== false` (rather than `=== true`)
  // means a member whose is_active column happens to be null/blank
  // in Supabase still counts as active by default.
  const activeBaggers   = baggers.filter(b => (b.membership_status || "active") === "active" && b.is_active !== false);
  const inactiveBaggers = baggers.filter(b => (b.membership_status && b.membership_status !== "active") || b.is_active === false);
  const activeContest   = contestMembers.filter(cm => cm.is_active !== false);
  const inactiveContest = contestMembers.filter(cm => cm.is_active === false);

  async function setPoolMember(profileId, role, status, okText) {
    setSaving(true);
    const { error } = await supabase.rpc("pool_set_member", {
      p_pool: currentPool.id,
      p_profile: profileId,
      p_role: role,
      p_status: status,
    });
    if (!error) { await onSaved(); setMsg(`✅ ${okText}`); }
    else { setMsg("❌ " + publicErrorMessage(error.message)); }
    setSaving(false); resetMsg();
  }

  async function toggleContestActive(member) {
    setSaving(true);
    const { error } = await supabase.from("contest_members")
      .update({ is_active: !member.is_active })
      .eq("id", member.id);
    if (!error) { await onSaved(); setMsg(`✅ ${member.name} marked ${!member.is_active ? "active" : "inactive"}`); }
    else { setMsg("❌ " + publicErrorMessage(error.message)); }
    setSaving(false); resetMsg();
  }

  async function handleAddBagger() {
    if (!newMember.name || !newMember.email) { setMsg("❌ Name and email required"); resetMsg(); return; }
    setSaving(true);
    const { error } = await supabase.rpc("pool_add_member", {
      p_pool: currentPool.id,
      p_email: newMember.email.toLowerCase(),
      p_name: newMember.name,
    });
    if (!error) { await onSaved(); setShowAddForm(false); setNewMember({ name: "", email: "", pools: '["main"]' }); setMsg("✅ Invitation saved"); }
    else { setMsg("❌ " + publicErrorMessage(error.message)); }
    setSaving(false); resetMsg();
  }

  async function setInviteEnabled(enabled) {
    setSaving(true);
    const { error } = await supabase.rpc("update_pool", { p_pool: currentPool.id, p_invite_enabled: enabled });
    if (!error) { await onSaved(); setMsg(enabled ? "✅ Invite link on" : "✅ Invite link off"); }
    else { setMsg("❌ " + publicErrorMessage(error.message)); }
    setSaving(false); resetMsg();
  }

  async function setReminders(enabled) {
    setSaving(true);
    const { error } = await supabase.rpc("update_pool", { p_pool: currentPool.id, p_pick_reminders: enabled });
    if (!error) {
      onPoolPatch?.({ pick_reminders_enabled: enabled });
      setMsg(enabled ? "✅ Pick reminders on" : "✅ Pick reminders off");
    } else { setMsg("❌ " + publicErrorMessage(error.message)); }
    setSaving(false); resetMsg();
  }

  async function rotateInvite() {
    setSaving(true);
    const { error } = await supabase.rpc("update_pool", { p_pool: currentPool.id, p_rotate_code: true });
    if (!error) { await onSaved(); setMsg("✅ New link ready"); }
    else { setMsg("❌ " + publicErrorMessage(error.message)); }
    setSaving(false); resetMsg();
  }

  async function saveEvent(eventRow, patch) {
    if (patch.pick_deadline) {
      const chosen = new Date(patch.pick_deadline).getTime();
      const eventDeadline = eventRow.event_deadline ? new Date(eventRow.event_deadline).getTime() : null;
      const opening = eventRow.start_date ? new Date(eventRow.start_date + "T00:00:00").getTime() + 24 * 60 * 60 * 1000 : null;
      if ((eventDeadline && chosen > eventDeadline) || (opening && chosen > opening)) {
        setMsg("❌ Deadline has to be earlier than the event deadline, and no later than opening day");
        resetMsg();
        return;
      }
    }
    setSaving(true);
    const { error } = await supabase.from("pool_tournaments").update(patch)
      .eq("pool_id", currentPool.id)
      .eq("tournament_id", eventRow.id);
    if (!error) { await onSaved(); setMsg("✅ Event updated"); }
    else { setMsg("❌ " + publicErrorMessage(error.message)); }
    setSaving(false); resetMsg();
  }

  async function handleSaveContest() {
    if (!editData.name) { setMsg("❌ Name is required"); resetMsg(); return; }
    setSaving(true);
    const { error } = await supabase.from("contest_members")
      .update({ name: editData.name, email: editData.email?.toLowerCase() || null })
      .eq("id", editingId);
    if (!error) { await onSaved(); setEditingId(null); setMsg("✅ Member updated"); }
    else { setMsg("❌ " + publicErrorMessage(error.message)); }
    setSaving(false); resetMsg();
  }

  async function handleAddContest() {
    if (!newMember.name) { setMsg("❌ Name required"); resetMsg(); return; }
    setSaving(true);
    const { error } = await supabase.from("contest_members").insert({
      name:      newMember.name,
      email:     newMember.email?.toLowerCase() || null,
      pools:     ["contest"],
      is_active: true,
    });
    if (!error) { await onSaved(); setShowAddForm(false); setNewMember({ name: "", email: "", pools: '["main"]' }); setMsg("✅ Contest member added"); }
    else { setMsg("❌ " + publicErrorMessage(error.message)); }
    setSaving(false); resetMsg();
  }

  const inputStyle = {
    background: "rgba(255,255,255,0.06)", border: `1px solid ${BORDER}`, borderRadius: 8,
    padding: "8px 12px", color: BILLS_WHITE, fontSize: 13,
    fontFamily: "'DM Sans', sans-serif", outline: "none", width: "100%", boxSizing: "border-box"
  };

  // One row in the Baggers list. Defined here (nested inside the
  // main component) because it needs access to editingId/editData/
  // etc. from above — it's not meant to be reused anywhere else.
  function BaggerRow({ b, i }) {
    const status = b.membership_status || (b.is_active === false ? "inactive" : "active");
    const isInactive = status !== "active";
    const nextRole = b.role === "commissioner" ? "member" : "commissioner";
    const tiny = { borderRadius: 8, padding: "5px 10px", fontSize: 11, cursor: "pointer", fontFamily: "'DM Sans', sans-serif", fontWeight: 600 };
    return (
      <div style={{ borderBottom: `1px solid rgba(0,51,141,0.06)`, background: isInactive ? "rgba(0,0,0,0.1)" : i % 2 === 0 ? "rgba(255,255,255,0.01)" : "transparent", opacity: isInactive ? 0.65 : 1 }}>
        <div style={{ padding: "12px 18px", display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
          <Avatar bagger={b} size={32} i={i} />
          <div style={{ flex: 1, minWidth: 120 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <div style={{ fontSize: 13, color: isInactive ? "#64748b" : BILLS_WHITE, fontWeight: 600 }}>{b.name}</div>
              <span style={{ fontSize: 10, color: "#94a3b8" }}>{b.role || "member"} · {status}</span>
            </div>
            <div style={{ fontSize: 11, color: "#475569" }}>{b.email}</div>
          </div>
          <div style={{ display: "flex", gap: 6, flexShrink: 0, flexWrap: "wrap" }}>
            {status !== "active" && (
              <button onClick={() => setPoolMember(b.id, null, "active", `${b.name} is active`)} disabled={saving}
                style={{ ...tiny, background: "rgba(34,197,94,0.1)", border: "1px solid rgba(34,197,94,0.3)", color: "#22c55e" }}>Activate</button>
            )}
            {status === "active" && (
              <button onClick={() => setPoolMember(b.id, null, "inactive", `${b.name} is inactive`)} disabled={saving}
                style={{ ...tiny, background: "rgba(198,12,48,0.1)", border: "1px solid rgba(198,12,48,0.3)", color: BILLS_RED }}>Deactivate</button>
            )}
            {status !== "removed" && (
              <button onClick={() => setPoolMember(b.id, null, "removed", `${b.name} removed`)} disabled={saving}
                style={{ ...tiny, background: "transparent", border: `1px solid ${BORDER}`, color: "#64748b" }}>Remove</button>
            )}
            <button onClick={() => setPoolMember(b.id, nextRole, null, `${b.name} is now ${nextRole}`)} disabled={saving}
              style={{ ...tiny, background: "rgba(0,51,141,0.2)", border: `1px solid ${BORDER}`, color: "#94a3b8" }}>
              {b.role === "commissioner" ? "Demote" : "Promote"}
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Same idea as BaggerRow, but for contest_members (no "pools"
  // field — contest members are only ever in Mookie's Pool).
  function ContestRow({ member, i }) {
    const isInactive = member.is_active === false;
    return (
      <div style={{ borderBottom: `1px solid rgba(0,51,141,0.06)`, background: isInactive ? "rgba(0,0,0,0.1)" : i % 2 === 0 ? "rgba(255,255,255,0.01)" : "transparent", opacity: isInactive ? 0.65 : 1 }}>
        {editingId === member.id ? (
          <div style={{ padding: "12px 18px", display: "flex", flexDirection: "column", gap: 10 }}>
            <div style={{ display: "grid", gridTemplateColumns: m ? "1fr" : "1fr 1fr", gap: 10 }}>
              <div>
                <div style={{ fontSize: 11, color: "#64748b", marginBottom: 4 }}>NAME</div>
                <input value={editData.name || ""} onChange={e => setEditData(p => ({ ...p, name: e.target.value }))} style={inputStyle} />
              </div>
              <div>
                <div style={{ fontSize: 11, color: "#64748b", marginBottom: 4 }}>EMAIL</div>
                <input value={editData.email || ""} onChange={e => setEditData(p => ({ ...p, email: e.target.value }))} type="email" style={inputStyle} />
              </div>
            </div>
            <div style={{ display: "flex", gap: 8 }}>
              <button onClick={handleSaveContest} disabled={saving}
                style={{ background: BILLS_RED, border: "none", borderRadius: 8, padding: "7px 16px", color: BILLS_WHITE, fontSize: 12, fontWeight: 700, cursor: "pointer", fontFamily: "'DM Sans', sans-serif" }}>
                {saving ? "Saving..." : "Save"}
              </button>
              <button onClick={() => setEditingId(null)}
                style={{ background: "rgba(255,255,255,0.06)", border: `1px solid ${BORDER}`, borderRadius: 8, padding: "7px 16px", color: "#64748b", fontSize: 12, cursor: "pointer", fontFamily: "'DM Sans', sans-serif" }}>
                Cancel
              </button>
            </div>
          </div>
        ) : (
          <div style={{ padding: "12px 18px", display: "flex", alignItems: "center", gap: 12 }}>
            <div style={{ width: 32, height: 32, borderRadius: "50%", background: `${COLORS[i % COLORS.length]}22`, border: `2px solid ${COLORS[i % COLORS.length]}66`, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 14, color: COLORS[i % COLORS.length], fontWeight: 700, flexShrink: 0 }}>
              {member.name?.[0]}
            </div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <div style={{ fontSize: 13, color: isInactive ? "#64748b" : BILLS_WHITE, fontWeight: 600 }}>{member.name}</div>
                {isInactive && <span style={{ fontSize: 10, background: "rgba(100,116,139,0.2)", border: "1px solid rgba(100,116,139,0.3)", borderRadius: 20, padding: "1px 8px", color: "#64748b" }}>Inactive</span>}
              </div>
              <div style={{ fontSize: 11, color: "#475569" }}>{member.email || <span style={{ color: "#334155" }}>No email</span>}</div>
            </div>
            <div style={{ display: "flex", gap: 6, flexShrink: 0 }}>
              <button onClick={() => toggleContestActive(member)} disabled={saving}
                style={{ background: isInactive ? "rgba(34,197,94,0.1)" : "rgba(198,12,48,0.1)", border: `1px solid ${isInactive ? "rgba(34,197,94,0.3)" : "rgba(198,12,48,0.3)"}`, borderRadius: 8, padding: "5px 12px", color: isInactive ? "#22c55e" : BILLS_RED, fontSize: 11, cursor: "pointer", fontFamily: "'DM Sans', sans-serif", fontWeight: 600 }}>
                {isInactive ? "✓ Activate" : "Deactivate"}
              </button>
              <button onClick={() => { setEditingId(member.id); setEditData({ name: member.name, email: member.email || "" }); }}
                style={{ background: "rgba(0,51,141,0.2)", border: `1px solid ${BORDER}`, borderRadius: 8, padding: "5px 12px", color: "#94a3b8", fontSize: 11, cursor: "pointer", fontFamily: "'DM Sans', sans-serif" }}>
                ✏️
              </button>
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>

      <div style={{ background: "rgba(198,12,48,0.08)", border: "1px solid rgba(198,12,48,0.25)", borderRadius: 14, padding: "14px 20px", display: "flex", alignItems: "center", gap: 12 }}>
        <div style={{ fontSize: 20 }}>👤</div>
        <div>
          <div style={{ fontSize: 13, color: BILLS_WHITE, fontWeight: 600 }}>Admin — Member Management</div>
          <div style={{ fontSize: 11, color: "#64748b" }}>Toggle active/inactive or add new members. All history preserved.</div>
        </div>
      </div>

      {/* Sub-tab switcher: Baggers vs Contest members */}
      <div style={{ display: "flex", gap: 8 }}>
        {[
          { id: "baggers", label: `🏌️ Baggers (${activeBaggers.length} active)` },
          { id: "contest", label: `🏆 Contest (${activeContest.length} active)` },
        ].map(t => (
          <button key={t.id} onClick={() => { setTab(t.id); setEditingId(null); setShowAddForm(false); setMsg(""); }}
            style={{ background: tab === t.id ? "rgba(198,12,48,0.15)" : "rgba(255,255,255,0.04)", border: `1px solid ${tab === t.id ? "rgba(198,12,48,0.4)" : BORDER}`, borderRadius: 10, padding: "8px 16px", color: tab === t.id ? BILLS_WHITE : "#64748b", fontSize: 13, cursor: "pointer", fontFamily: "'DM Sans', sans-serif", fontWeight: tab === t.id ? 600 : 400 }}>
            {t.label}
          </button>
        ))}
      </div>

      {msg && (
        <div style={{ background: msg.startsWith("✅") ? "rgba(34,197,94,0.1)" : "rgba(198,12,48,0.1)", border: `1px solid ${msg.startsWith("✅") ? "rgba(34,197,94,0.3)" : "rgba(198,12,48,0.3)"}`, borderRadius: 10, padding: "10px 16px", fontSize: 13, color: msg.startsWith("✅") ? "#22c55e" : "#f87171" }}>
          {msg}
        </div>
      )}

      {tab === "baggers" && (
        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          {currentPool?.invite_code && (
            <div style={{ background: "rgba(0,51,141,0.08)", border: `1px solid ${BORDER}`, borderRadius: 14, padding: 16, display: "flex", flexDirection: "column", gap: 10 }}>
              <div style={{ fontSize: 13, color: BILLS_WHITE, fontWeight: 600 }}>Invite link</div>
              <div style={{ fontSize: 12, color: "#94a3b8", wordBreak: "break-all" }}>{inviteUrl("https://baggersgolf.com", currentPool.invite_code)}</div>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <button onClick={() => navigator.clipboard?.writeText(inviteUrl("https://baggersgolf.com", currentPool.invite_code))}
                  style={{ background: BILLS_RED, border: "none", borderRadius: 8, padding: "7px 14px", color: BILLS_WHITE, fontSize: 12, fontWeight: 700, cursor: "pointer" }}>Copy link</button>
                <button onClick={() => setInviteEnabled(!currentPool.invite_enabled)} disabled={saving}
                  style={{ background: "rgba(255,255,255,0.06)", border: `1px solid ${BORDER}`, borderRadius: 8, padding: "7px 14px", color: "#94a3b8", fontSize: 12, cursor: "pointer" }}>
                  {currentPool.invite_enabled ? "Turn link off" : "Turn link on"}
                </button>
                <button onClick={rotateInvite} disabled={saving}
                  style={{ background: "rgba(255,255,255,0.06)", border: `1px solid ${BORDER}`, borderRadius: 8, padding: "7px 14px", color: "#94a3b8", fontSize: 12, cursor: "pointer" }}>New link</button>
              </div>
              <div style={{ fontSize: 12, color: "#64748b" }}>Invite more people. Up to 100 members, and 50 invite emails a day.</div>
              <textarea value={inviteText} onChange={event => setInviteText(event.target.value)} aria-label="Invite emails" rows={3}
                placeholder={"friend@example.com\nanother@example.com"}
                style={{ ...inputStyle, resize: "vertical" }} />
              <button onClick={() => {
                const { emails, invalid } = parseEmails(inviteText);
                if (!emails.length && invalid.length) { setInviteNote("Those don't look like email addresses."); return; }
                sendInvites(emails);
              }} disabled={saving}
                style={{ background: BILLS_RED, border: "none", borderRadius: 8, padding: "7px 14px", color: BILLS_WHITE, fontSize: 12, fontWeight: 700, cursor: "pointer", alignSelf: "flex-start" }}>
                Send invites
              </button>
              {inviteNote && <div style={{ fontSize: 12, color: "#cbd5e1" }}>{inviteNote}</div>}
              {pendingInvites.filter(row => row.status === "pending").map(row => (
                <div key={row.email} style={{ display: "flex", justifyContent: "space-between", gap: 8, alignItems: "center" }}>
                  <span style={{ fontSize: 12, color: "#94a3b8" }}>{row.email}</span>
                  <button onClick={() => sendInvites([row.email])} disabled={saving}
                    style={{ background: "transparent", border: `1px solid ${BORDER}`, borderRadius: 8, padding: "4px 10px", color: "#94a3b8", fontSize: 11, cursor: "pointer" }}>
                    Resend
                  </button>
                </div>
              ))}
            </div>
          )}
          {typeof currentPool?.pick_reminders_enabled === "boolean" && (
            <div style={{ background: "rgba(0,51,141,0.08)", border: `1px solid ${BORDER}`, borderRadius: 14, padding: 16, display: "flex", flexDirection: "column", gap: 8 }}>
              <div style={{ fontSize: 13, color: BILLS_WHITE, fontWeight: 600 }}>Pick reminders</div>
              <div style={{ fontSize: 12, color: "#94a3b8" }}>
                {currentPool.pick_reminders_enabled
                  ? "On for this pool. Opted-in members get a note when the field is set, a reminder the morning before round 1, and a 6 PM Eastern last call if they still haven't picked. Each person can opt out."
                  : "Off for this pool. Nothing goes out until you turn it on."}
              </div>
              <button type="button" onClick={() => setReminders(!currentPool.pick_reminders_enabled)} disabled={saving}
                style={{ background: currentPool.pick_reminders_enabled ? "rgba(255,255,255,0.06)" : BILLS_RED, border: currentPool.pick_reminders_enabled ? `1px solid ${BORDER}` : "none", borderRadius: 8, padding: "7px 14px", color: BILLS_WHITE, fontSize: 12, fontWeight: 700, cursor: "pointer", alignSelf: "flex-start" }}>
                {currentPool.pick_reminders_enabled ? "Turn reminders off" : "Turn reminders on"}
              </button>
            </div>
          )}
          {/* Add new bagger */}
          <div style={{ background: "rgba(0,51,141,0.08)", border: `1px solid ${BORDER}`, borderRadius: 14, overflow: "hidden" }}>
            <div style={{ padding: "12px 18px", borderBottom: showAddForm ? `1px solid ${BORDER}` : "none", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                <div style={{ width: 4, height: 16, background: BILLS_RED, borderRadius: 2 }} />
                <span style={{ fontFamily: "'Playfair Display', serif", fontSize: 14, color: BILLS_WHITE }}>Add New Bagger</span>
              </div>
              <button onClick={() => { setShowAddForm(!showAddForm); setNewMember({ name: "", email: "", pools: '["main"]' }); }}
                style={{ background: showAddForm ? "rgba(198,12,48,0.15)" : "rgba(255,255,255,0.06)", border: `1px solid ${showAddForm ? "rgba(198,12,48,0.4)" : BORDER}`, borderRadius: 8, padding: "5px 14px", color: showAddForm ? BILLS_RED : "#64748b", fontSize: 12, cursor: "pointer", fontFamily: "'DM Sans', sans-serif", fontWeight: 600 }}>
                {showAddForm ? "✕ Cancel" : "+ Add Bagger"}
              </button>
            </div>
            {showAddForm && (
              <div style={{ padding: 16, display: "flex", flexDirection: "column", gap: 10 }}>
                <div style={{ display: "grid", gridTemplateColumns: m ? "1fr" : "1fr 1fr", gap: 10, alignItems: "end" }}>
                  <div>
                    <div style={{ fontSize: 11, color: "#64748b", marginBottom: 4 }}>NAME</div>
                    <input value={newMember.name} onChange={e => setNewMember(p => ({ ...p, name: e.target.value }))} placeholder="Full name" style={inputStyle} />
                  </div>
                  <div>
                    <div style={{ fontSize: 11, color: "#64748b", marginBottom: 4 }}>EMAIL</div>
                    <input value={newMember.email} onChange={e => setNewMember(p => ({ ...p, email: e.target.value }))} placeholder="email@example.com" type="email" style={inputStyle} />
                  </div>
                </div>
                <button onClick={handleAddBagger} disabled={saving}
                  style={{ background: BILLS_RED, border: "none", borderRadius: 10, padding: "10px 20px", color: BILLS_WHITE, fontSize: 13, fontWeight: 700, cursor: "pointer", fontFamily: "'DM Sans', sans-serif", alignSelf: "flex-start" }}>
                  {saving ? "Saving..." : "⛳ Add Bagger"}
                </button>
              </div>
            )}
          </div>

          {/* Active baggers */}
          <div style={{ background: "rgba(0,51,141,0.08)", border: `1px solid ${BORDER}`, borderRadius: 14, overflow: "hidden" }}>
            <div style={{ padding: "12px 18px", borderBottom: `1px solid ${BORDER}`, display: "flex", alignItems: "center", gap: 10 }}>
              <div style={{ width: 4, height: 16, background: "#22c55e", borderRadius: 2 }} />
              <span style={{ fontFamily: "'Playfair Display', serif", fontSize: 14, color: BILLS_WHITE }}>Active Baggers</span>
              <span style={{ fontSize: 11, color: "#475569", marginLeft: "auto" }}>{activeBaggers.length} members</span>
            </div>
            {activeBaggers.map((b, i) => <BaggerRow key={b.id} b={b} i={i} />)}
          </div>

          {/* Inactive baggers — only shown if there are any */}
          {inactiveBaggers.length > 0 && (
            <div style={{ background: "rgba(0,51,141,0.05)", border: `1px solid rgba(0,51,141,0.15)`, borderRadius: 14, overflow: "hidden" }}>
              <div style={{ padding: "12px 18px", borderBottom: `1px solid rgba(0,51,141,0.1)`, display: "flex", alignItems: "center", gap: 10 }}>
                <div style={{ width: 4, height: 16, background: "#475569", borderRadius: 2 }} />
                <span style={{ fontFamily: "'Playfair Display', serif", fontSize: 14, color: "#64748b" }}>Inactive Baggers</span>
                <span style={{ fontSize: 11, color: "#334155", marginLeft: "auto" }}>{inactiveBaggers.length} members</span>
              </div>
              {inactiveBaggers.map((b, i) => <BaggerRow key={b.id} b={b} i={i} />)}
            </div>
          )}

          {Array.isArray(poolEvents) && poolEvents.length > 0 && (
            <div style={{ background: "rgba(0,51,141,0.08)", border: `1px solid ${BORDER}`, borderRadius: 14, overflow: "hidden" }}>
              <div style={{ padding: "12px 18px", borderBottom: `1px solid ${BORDER}` }}>
                <span style={{ fontFamily: "'Playfair Display', serif", fontSize: 14, color: BILLS_WHITE }}>Events in this pool</span>
              </div>
              {poolEvents.map(eventRow => (
                <div key={eventRow.id} style={{ padding: "10px 18px", borderBottom: `1px solid rgba(0,51,141,0.06)`, display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap", opacity: eventRow.counts === false ? 0.55 : 1 }}>
                  <div style={{ flex: 1, minWidth: 140 }}>
                    <div style={{ fontSize: 13, color: BILLS_WHITE }}>W{eventRow.week_number} {eventRow.name}</div>
                    {eventRow.counts === false && <div style={{ fontSize: 11, color: "#64748b" }}>doesn't count in this pool</div>}
                  </div>
                  <label style={{ fontSize: 12, color: "#94a3b8", display: "flex", gap: 6, alignItems: "center" }}>
                    <input type="checkbox" checked={eventRow.counts !== false} onChange={e => saveEvent(eventRow, { counts: e.target.checked })} />
                    counts for this pool
                  </label>
                  <label style={{ fontSize: 12, color: "#94a3b8", display: "flex", gap: 6, alignItems: "center" }}>
                    <input type="checkbox" checked={!!eventRow.locked} onChange={e => saveEvent(eventRow, { picks_locked: e.target.checked })} />
                    lock
                  </label>
                  <input type="datetime-local" aria-label={`Earlier deadline for ${eventRow.name}`}
                    onChange={e => { if (e.target.value) saveEvent(eventRow, { pick_deadline: new Date(e.target.value).toISOString() }); }}
                    style={{ background: "rgba(255,255,255,0.06)", border: `1px solid ${BORDER}`, borderRadius: 8, color: BILLS_WHITE, fontSize: 12, padding: "4px 8px" }} />
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {tab === "contest" && (
        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          {/* Add new contest member */}
          <div style={{ background: "rgba(0,51,141,0.08)", border: `1px solid ${BORDER}`, borderRadius: 14, overflow: "hidden" }}>
            <div style={{ padding: "12px 18px", borderBottom: showAddForm ? `1px solid ${BORDER}` : "none", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                <div style={{ width: 4, height: 16, background: BILLS_RED, borderRadius: 2 }} />
                <span style={{ fontFamily: "'Playfair Display', serif", fontSize: 14, color: BILLS_WHITE }}>Add New Contest Member</span>
              </div>
              <button onClick={() => { setShowAddForm(!showAddForm); setNewMember({ name: "", email: "", pools: '["main"]' }); }}
                style={{ background: showAddForm ? "rgba(198,12,48,0.15)" : "rgba(255,255,255,0.06)", border: `1px solid ${showAddForm ? "rgba(198,12,48,0.4)" : BORDER}`, borderRadius: 8, padding: "5px 14px", color: showAddForm ? BILLS_RED : "#64748b", fontSize: 12, cursor: "pointer", fontFamily: "'DM Sans', sans-serif", fontWeight: 600 }}>
                {showAddForm ? "✕ Cancel" : "+ Add Member"}
              </button>
            </div>
            {showAddForm && (
              <div style={{ padding: 16, display: "flex", flexDirection: "column", gap: 10 }}>
                <div style={{ display: "grid", gridTemplateColumns: m ? "1fr" : "1fr 1fr", gap: 10 }}>
                  <div>
                    <div style={{ fontSize: 11, color: "#64748b", marginBottom: 4 }}>NAME</div>
                    <input value={newMember.name} onChange={e => setNewMember(p => ({ ...p, name: e.target.value }))} placeholder="Full name" style={inputStyle} />
                  </div>
                  <div>
                    <div style={{ fontSize: 11, color: "#64748b", marginBottom: 4 }}>EMAIL (optional)</div>
                    <input value={newMember.email} onChange={e => setNewMember(p => ({ ...p, email: e.target.value }))} placeholder="email@example.com" type="email" style={inputStyle} />
                  </div>
                </div>
                <button onClick={handleAddContest} disabled={saving}
                  style={{ background: BILLS_RED, border: "none", borderRadius: 10, padding: "10px 20px", color: BILLS_WHITE, fontSize: 13, fontWeight: 700, cursor: "pointer", fontFamily: "'DM Sans', sans-serif", alignSelf: "flex-start" }}>
                  {saving ? "Saving..." : "🏆 Add Member"}
                </button>
              </div>
            )}
          </div>

          {/* Active contest members */}
          <div style={{ background: "rgba(0,51,141,0.08)", border: `1px solid ${BORDER}`, borderRadius: 14, overflow: "hidden" }}>
            <div style={{ padding: "12px 18px", borderBottom: `1px solid ${BORDER}`, display: "flex", alignItems: "center", gap: 10 }}>
              <div style={{ width: 4, height: 16, background: "#22c55e", borderRadius: 2 }} />
              <span style={{ fontFamily: "'Playfair Display', serif", fontSize: 14, color: BILLS_WHITE }}>Active Members</span>
              <span style={{ fontSize: 11, color: "#475569", marginLeft: "auto" }}>{activeContest.length} members</span>
            </div>
            {activeContest.map((member, i) => <ContestRow key={member.id} member={member} i={i} />)}
          </div>

          {/* Inactive contest members — only shown if there are any */}
          {inactiveContest.length > 0 && (
            <div style={{ background: "rgba(0,51,141,0.05)", border: `1px solid rgba(0,51,141,0.15)`, borderRadius: 14, overflow: "hidden" }}>
              <div style={{ padding: "12px 18px", borderBottom: `1px solid rgba(0,51,141,0.1)`, display: "flex", alignItems: "center", gap: 10 }}>
                <div style={{ width: 4, height: 16, background: "#475569", borderRadius: 2 }} />
                <span style={{ fontFamily: "'Playfair Display', serif", fontSize: 14, color: "#64748b" }}>Inactive Members</span>
                <span style={{ fontSize: 11, color: "#334155", marginLeft: "auto" }}>{inactiveContest.length} members</span>
              </div>
              {inactiveContest.map((member, i) => <ContestRow key={member.id} member={member} i={i} />)}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
