// ============================================================
// ProfileModal.jsx
// ------------------------------------------------------------
// The "My Profile" pop-up, opened from the header/sidebar user
// button. Lets the logged-in person update their display name,
// email, birthday, GHIN handicap number, golf equipment, and
// apparel brand preferences — plus change their avatar and
// request a password reset email.
//
// Works for BOTH kinds of logged-in user: a `baggers` row
// (main pool) or a `contest_members`-only row (Mookie's Pool
// only) — whichever one is present decides which Supabase table
// gets updated when "Save Profile" is clicked.
// ============================================================
import { useState, useEffect } from "react";
import { BORDER, BILLS_RED, BILLS_WHITE } from "../lib/constants.js";
import { publicErrorMessage } from "../lib/publicCopy.js";
import Avatar from "./Avatar.jsx";

const EQUIPMENT_BRANDS = ["Titleist","TaylorMade","Callaway","Ping","Cobra","Cleveland","Mizuno","Srixon","Wilson","PXG","Honma","Ben Hogan","Tour Edge","Adams","Bridgestone","Acushnet","Other"];
const APPAREL_BRANDS   = ["Nike","Adidas","Under Armour","Puma","FootJoy","G/FORE","Malbon","Polo Ralph Lauren","Lacoste","Peter Millar","Lululemon","Patagonia","Galvin Green","Sun Ice","Oakley","Travis Mathew","Johnnie-O","Criquet","Greyson","Other"];

// Props:
//   loggedInBagger, loggedInMember — exactly one of these is set,
//     depending on which kind of account is logged in
//   baggers        — full bagger list, used to pick this person's avatar color
//   supabase       — the shared Supabase client
//   fetchData      — re-fetches all app data after saving (baggers path only)
//   onClose        — closes the modal
//   uploadingAvatar, setUploadingAvatar — shared with the Members page,
//     since both places can trigger a photo upload
//   uploadAvatar   — (baggerId, file) => uploads + saves a photo avatar
//                    (only used for the `baggers` case — contest-only
//                    members use a slightly different storage path,
//                    handled directly in this file below)
//   setEmojiAvatar — (baggerId, emoji) => saves an emoji as the avatar
//   setLoggedInMember, setContestMembers — updaters used only when a
//     contest-only member changes their photo (see below)
export default function ProfileModal({
  loggedInBagger, loggedInMember, baggers, supabase, fetchData, onClose,
  uploadingAvatar, setUploadingAvatar, uploadAvatar, setEmojiAvatar,
  setLoggedInMember, setContestMembers, onRemindersChange,
}) {
  const [profileData,   setProfileData]   = useState({});
  const [profileSaving, setProfileSaving] = useState(false);
  const [reminderSaving, setReminderSaving] = useState(false);

  // Every time the modal opens (or the logged-in person changes),
  // start the form fields from their current saved data. This runs
  // once on mount rather than being passed in from outside, so the
  // parent doesn't need to know anything about this modal's form state.
  useEffect(() => {
    setProfileData({ ...(loggedInBagger || loggedInMember) });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function setPickReminders(enabled) {
    if (!loggedInBagger?.id) return;
    setReminderSaving(true);
    const { error } = await supabase.rpc("set_pick_reminders", { p_enabled: enabled });
    setReminderSaving(false);
    if (error) { alert(publicErrorMessage(error.message)); return; }
    setProfileData(prev => ({ ...prev, pick_reminders: enabled }));
    onRemindersChange?.(enabled);
  }

  async function handleSave() {
    setProfileSaving(true);
    if (loggedInBagger) {
      const { error } = await supabase.from("profiles").update({
        username:            profileData.username,
        dob:                 profileData.dob || null,
        ghin_number:         profileData.ghin_number,
        driver:              profileData.driver,
        fairway_wood:        profileData.fairway_wood,
        irons:               profileData.irons,
        putter:              profileData.putter,
        golf_ball:           profileData.golf_ball,
        shirt_brands:        profileData.shirt_brands        || [],
        pant_brands:         profileData.pant_brands         || [],
        shoe_brands:         profileData.shoe_brands         || [],
        weather_gear_brands: profileData.weather_gear_brands || [],
        custom_shirt:        profileData.custom_shirt,
        custom_pant:         profileData.custom_pant,
        custom_shoe:         profileData.custom_shoe,
        custom_weather:      profileData.custom_weather,
      }).eq("id", loggedInBagger?.id);
      if (!error) { await fetchData(); setProfileSaving(false); onClose(); }
      else { alert("Error saving profile: " + publicErrorMessage(error.message)); setProfileSaving(false); }
    } else if (loggedInMember) {
      const { error } = await supabase.from("contest_members").update({
        name:                profileData.name,
        username:            profileData.username,
        email:               profileData.email,
        avatar_url:          profileData.avatar_url,
        dob:                 profileData.dob || null,
        ghin_number:         profileData.ghin_number,
        driver:              profileData.driver,
        fairway_wood:        profileData.fairway_wood,
        irons:               profileData.irons,
        putter:              profileData.putter,
        golf_ball:           profileData.golf_ball,
        shirt_brands:        profileData.shirt_brands        || [],
        pant_brands:         profileData.pant_brands         || [],
        shoe_brands:         profileData.shoe_brands         || [],
        weather_gear_brands: profileData.weather_gear_brands || [],
        custom_shirt:        profileData.custom_shirt,
        custom_pant:         profileData.custom_pant,
        custom_shoe:         profileData.custom_shoe,
        custom_weather:      profileData.custom_weather,
      }).eq("id", loggedInMember.id);
      if (!error) { await fetchData(); setProfileSaving(false); onClose(); }
      else { alert("Error saving profile: " + publicErrorMessage(error.message)); setProfileSaving(false); }
    }
  }

  return (
    <div
      style={{ position:"fixed", inset:0, background:"rgba(0,0,0,0.7)", zIndex:1000, display:"flex", alignItems:"center", justifyContent:"center", padding:20 }}
      onClick={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div style={{ background:"#071128", border:`1px solid ${BORDER}`, borderRadius:20, width:"100%", maxWidth:560, maxHeight:"90vh", overflowY:"auto" }}>
        <div style={{ padding:"20px 24px", borderBottom:`1px solid ${BORDER}`, display:"flex", justifyContent:"space-between", alignItems:"center", position:"sticky", top:0, background:"#071128", zIndex:1 }}>
          <div style={{ fontFamily:"'Playfair Display', serif", fontSize:20, color:BILLS_WHITE }}>My Profile</div>
          <button onClick={onClose} style={{ background:"transparent", border:"none", color:"#475569", cursor:"pointer", fontSize:20 }}>✕</button>
        </div>
        <div style={{ padding:24, display:"flex", flexDirection:"column", gap:20 }}>

          {/* Avatar section */}
          <div style={{ display:"flex", alignItems:"center", gap:16, background:"rgba(0,51,141,0.1)", border:`1px solid ${BORDER}`, borderRadius:14, padding:16 }}>
            <div style={{ position:"relative" }}>
              <Avatar bagger={loggedInBagger} size={64} i={baggers.findIndex(b => b.name === loggedInBagger?.name)} />
            </div>
            <div style={{ flex:1 }}>
              <div style={{ fontSize:16, color:BILLS_WHITE, fontWeight:700, marginBottom:4 }}>{(loggedInBagger || loggedInMember)?.name}</div>
              <div style={{ fontSize:12, color:"#64748b", marginBottom:10 }}>{(loggedInBagger || loggedInMember)?.email}</div>
              {/* Emoji avatar quick-picker */}
              <div style={{ display:"flex", gap:8, flexWrap:"wrap" }}>
                {["🏌️","🦬","⛳","🏆","🦅","💪","🎯","🔥","😎","🤠","👑","💰"].map(emoji => (
                  <button key={emoji} onClick={async () => {
                    await setEmojiAvatar(loggedInBagger.id, emoji);
                    setProfileData(prev => ({ ...prev, avatar_url: emoji }));
                  }}
                    style={{ width:32, height:32, borderRadius:8, background: loggedInBagger?.avatar_url === emoji ? "rgba(198,12,48,0.2)" : "rgba(255,255,255,0.05)", border:`1px solid ${loggedInBagger?.avatar_url === emoji ? "rgba(198,12,48,0.4)" : BORDER}`, cursor:"pointer", fontSize:16 }}>
                    {emoji}
                  </button>
                ))}
              </div>
              {/* Photo upload */}
              <div style={{ marginTop:10 }}>
                <input type="file" accept="image/*" onChange={async (e) => {
                  const file = e.target.files?.[0];
                  if (!file) return;
                  if (loggedInBagger) {
                    await uploadAvatar(loggedInBagger.id, file);
                  } else if (loggedInMember) {
                    // Contest-only member: upload to the avatars bucket
                    // under a "contest-" prefix so it can't collide with
                    // a bagger's own avatar path, then save the URL
                    // straight onto contest_members (this account has no
                    // baggers row for uploadAvatar's normal path to update).
                    setUploadingAvatar(true);
                    const ext  = file.name.split(".").pop();
                    const path = `public/contest-${loggedInMember.id}.${ext}`;
                    const { error } = await supabase.storage.from("avatars").upload(path, file, { upsert: true });
                    if (!error) {
                      const { data: { publicUrl } } = supabase.storage.from("avatars").getPublicUrl(path);
                      await supabase.from("contest_members").update({ avatar_url: publicUrl }).eq("id", loggedInMember.id);
                      setLoggedInMember(prev => ({ ...prev, avatar_url: publicUrl }));
                      setContestMembers(prev => prev.map(m => m.id === loggedInMember.id ? { ...m, avatar_url: publicUrl } : m));
                    }
                    setUploadingAvatar(false);
                  }
                }} style={{ fontSize:11, color:"#64748b" }} />
                {uploadingAvatar && <div style={{ fontSize:11, color:"#f59e0b", marginTop:4 }}>Uploading...</div>}
              </div>
            </div>
          </div>

          {loggedInBagger && typeof profileData.pick_reminders === "boolean" && (
            <div style={{ background: "rgba(0,51,141,0.1)", border: `1px solid ${BORDER}`, borderRadius: 14, padding: 16 }}>
              <div style={{ fontSize: 13, color: BILLS_WHITE, fontWeight: 700, marginBottom: 4 }}>Pick reminders</div>
              <div style={{ fontSize: 12, color: "#94a3b8", marginBottom: 10 }}>
                {profileData.pick_reminders
                  ? "On. A note when the field is set, then reminders if you haven't picked. This covers every pool. One click turns them off."
                  : "Off for every pool. One click turns them back on."}
              </div>
              <button type="button" onClick={() => setPickReminders(!profileData.pick_reminders)} disabled={reminderSaving}
                style={{ background: profileData.pick_reminders ? "rgba(255,255,255,0.06)" : BILLS_RED, border: `1px solid ${BORDER}`, borderRadius: 8, padding: "8px 14px", color: BILLS_WHITE, fontSize: 12, fontWeight: 700, cursor: "pointer", fontFamily: "'DM Sans', sans-serif" }}>
                {reminderSaving ? "Saving..." : profileData.pick_reminders ? "Stop these emails" : "Turn reminders on"}
              </button>
            </div>
          )}

          {/* Basic info fields */}
          <div style={{ display:"flex", flexDirection:"column", gap:12 }}>
            <div style={{ fontSize:11, color:BILLS_RED, letterSpacing:"0.1em", fontWeight:600 }}>BASIC INFO</div>
            {[
              { label:"Display Name", key:"username",    placeholder:"How you appear in the app" },
              { label:"Email Address", key:"email",       placeholder:"your@email.com", readOnly: !!loggedInBagger },
              { label:"Date of Birth", key:"dob",         placeholder:"YYYY-MM-DD", type:"date" },
              { label:"GHIN Number",   key:"ghin_number", placeholder:"Your handicap index number" },
            ].map(f => (
              <div key={f.key}>
                <div style={{ fontSize:11, color:"#64748b", marginBottom:4 }}>{f.label}</div>
                <input type={f.type || "text"} value={profileData[f.key] || ""} readOnly={f.readOnly} onChange={e => setProfileData(prev => ({ ...prev, [f.key]: e.target.value }))} placeholder={f.placeholder}
                  style={{ width:"100%", background:"rgba(255,255,255,0.06)", border:`1px solid ${BORDER}`, borderRadius:8, padding:"10px 14px", color:BILLS_WHITE, fontSize:13, fontFamily:"'DM Sans', sans-serif", outline:"none", boxSizing:"border-box" }} />
              </div>
            ))}
          </div>

          {/* Equipment fields */}
          <div style={{ display:"flex", flexDirection:"column", gap:12 }}>
            <div style={{ fontSize:11, color:BILLS_RED, letterSpacing:"0.1em", fontWeight:600 }}>⛳ EQUIPMENT</div>
            {[
              { label:"Driver",      key:"driver" },
              { label:"Fairway Wood",key:"fairway_wood" },
              { label:"Irons",       key:"irons" },
              { label:"Putter",      key:"putter" },
              { label:"Golf Ball",   key:"golf_ball" },
            ].map(f => (
              <div key={f.key}>
                <div style={{ fontSize:11, color:"#64748b", marginBottom:4 }}>{f.label}</div>
                <select value={profileData[f.key] || ""} onChange={e => setProfileData(prev => ({ ...prev, [f.key]: e.target.value }))}
                  style={{ width:"100%", background:"#071128", border:`1px solid ${BORDER}`, borderRadius:8, padding:"10px 14px", color: profileData[f.key] ? BILLS_WHITE : "#475569", fontSize:13, fontFamily:"'DM Sans', sans-serif", outline:"none", boxSizing:"border-box" }}>
                  <option value="">Select brand...</option>
                  {EQUIPMENT_BRANDS.map(brand => (
                    <option key={brand} value={brand}>{brand}</option>
                  ))}
                </select>
              </div>
            ))}
          </div>

          {/* Apparel preferences (multi-select chips) */}
          <div style={{ display:"flex", flexDirection:"column", gap:12 }}>
            <div style={{ fontSize:11, color:BILLS_RED, letterSpacing:"0.1em", fontWeight:600 }}>👕 APPAREL PREFERENCES</div>
            {[
              { label:"Shirt Brands",   key:"shirt_brands",        customKey:"custom_shirt" },
              { label:"Pant Brands",    key:"pant_brands",         customKey:"custom_pant" },
              { label:"Shoe Brands",    key:"shoe_brands",         customKey:"custom_shoe" },
              { label:"Weather Gear",   key:"weather_gear_brands", customKey:"custom_weather" },
            ].map(f => {
              const selected = profileData[f.key] || [];
              return (
                <div key={f.key}>
                  <div style={{ fontSize:11, color:"#64748b", marginBottom:6 }}>{f.label}</div>
                  <div style={{ display:"flex", flexWrap:"wrap", gap:6, marginBottom: selected.includes("Other") ? 8 : 0 }}>
                    {APPAREL_BRANDS.map(brand => {
                      const isSelected = selected.includes(brand);
                      return (
                        <button key={brand}
                          onClick={() => {
                            const next = isSelected ? selected.filter(b => b !== brand) : [...selected, brand];
                            setProfileData(prev => ({ ...prev, [f.key]: next }));
                          }}
                          style={{ background: isSelected ? "rgba(198,12,48,0.15)" : "rgba(255,255,255,0.04)", border:`1px solid ${isSelected ? "rgba(198,12,48,0.4)" : BORDER}`, borderRadius:20, padding:"4px 12px", color: isSelected ? BILLS_RED : "#64748b", fontSize:11, cursor:"pointer", fontWeight: isSelected ? 600 : 400 }}>
                          {brand}
                        </button>
                      );
                    })}
                  </div>
                  {/* Custom brand text input for "Other" */}
                  {selected.includes("Other") && (
                    <input value={profileData[f.customKey] || ""} onChange={e => setProfileData(prev => ({ ...prev, [f.customKey]: e.target.value }))} placeholder="Enter brand name..."
                      style={{ width:"100%", background:"rgba(255,255,255,0.06)", border:`1px solid ${BORDER}`, borderRadius:8, padding:"8px 12px", color:BILLS_WHITE, fontSize:12, fontFamily:"'DM Sans', sans-serif", outline:"none", boxSizing:"border-box" }} />
                  )}
                </div>
              );
            })}
          </div>

          {/* Password reset section */}
          <div style={{ display:"flex", flexDirection:"column", gap:12 }}>
            <div style={{ fontSize:11, color:BILLS_RED, letterSpacing:"0.1em", fontWeight:600 }}>🔐 CHANGE PASSWORD</div>
            <button onClick={async () => {
              const { error } = await supabase.auth.resetPasswordForEmail(loggedInBagger?.email, { redirectTo: "https://baggersgolf.com/#recovery" });
              if (!error) alert(`Password reset email sent to ${loggedInBagger?.email}!`);
            }}
              style={{ background:"rgba(0,51,141,0.15)", border:`1px solid ${BORDER}`, borderRadius:10, padding:"10px 16px", color:"#94a3b8", fontSize:13, cursor:"pointer", fontFamily:"'DM Sans', sans-serif", textAlign:"left" }}>
              📧 Send Password Reset Email
            </button>
          </div>

          {/* Save profile button — updates either baggers or contest_members */}
          <button onClick={handleSave}
            style={{ width:"100%", background:BILLS_RED, border:"none", borderRadius:12, padding:"14px", color:BILLS_WHITE, fontFamily:"'DM Sans', sans-serif", fontSize:15, fontWeight:700, cursor:"pointer", letterSpacing:"0.04em" }}>
            {profileSaving ? "Saving..." : "Save Profile"}
          </button>
        </div>
      </div>
    </div>
  );
}
