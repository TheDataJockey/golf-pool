// ============================================================
// Members.jsx — the "Members" tab
// ------------------------------------------------------------
// One profile card per active bagger, sorted by season earnings
// (highest first). Each card includes an inline avatar picker
// (choose an emoji or upload a photo) and a couple of season stats.
// ============================================================
import { useState } from "react";
import { BORDER, BILLS_RED, BILLS_WHITE, COLORS, PRESET_AVATARS } from "../../lib/constants.js";
import { fmt, fmtFull } from "../../lib/format.js";
import { computeSeasonTotals } from "../../lib/scoring.js";
import Avatar from "../Avatar.jsx";

// Props:
//   baggers         — every bagger, active or not (season totals count everyone's history)
//   picks           — every pick made all season
//   uploadingAvatar — true while a photo upload is in progress
//   uploadAvatar    — (baggerId, file) => uploads a photo and saves it as the avatar
//   setEmojiAvatar  — (baggerId, emoji) => saves an emoji as the avatar
//   m               — true when viewing on a mobile-sized screen
export default function Members({ baggers, picks, uploadingAvatar, uploadAvatar, setEmojiAvatar, m }) {
  // Which bagger's avatar picker is currently open (their id), or null.
  // Local to this page — nothing outside Members needs to know this.
  const [showAvatarPicker, setShowAvatarPicker] = useState(null);

  const { sorted } = computeSeasonTotals(baggers, picks);

  return (
    <div style={{ display:"grid", gridTemplateColumns: m ? "1fr" : "repeat(auto-fill, minmax(280px, 1fr))", gap:16 }}>
      {sorted.map(([name, total], i) => {
        const bagger = baggers.find(b => b.name === name);
        if (!bagger) return null;
        return (
          <div key={bagger.id} style={{ background:"rgba(0,51,141,0.08)", border:`1px solid ${i === 0 ? "rgba(198,12,48,0.3)" : BORDER}`, borderRadius:16, padding: m ? 16 : 20, borderTop:`3px solid ${COLORS[i % COLORS.length]}` }}>
            <div style={{ display:"flex", alignItems:"center", gap:12, marginBottom:14 }}>
              <div style={{ position:"relative" }}>
                <Avatar bagger={bagger} size={44} i={i} />
                <button onClick={() => setShowAvatarPicker(showAvatarPicker === bagger.id ? null : bagger.id)}
                  style={{ position:"absolute", bottom:-2, right:-2, width:18, height:18, borderRadius:"50%", background:BILLS_RED, border:"none", cursor:"pointer", fontSize:9, display:"flex", alignItems:"center", justifyContent:"center", color:"white" }}>
                  ✏️
                </button>
              </div>
              <div style={{ flex:1 }}>
                <div style={{ fontSize:15, color:BILLS_WHITE, fontWeight:600 }}>{bagger.name}</div>
                {bagger.email && <div style={{ fontSize:11, color:"#475569" }}>{bagger.email}</div>}
              </div>
              <div style={{ fontFamily:"'DM Mono', monospace", fontSize:14, color: i === 0 ? BILLS_RED : "#475569", fontWeight:700 }}>#{i+1}</div>
            </div>

            {/* Inline avatar picker */}
            {showAvatarPicker === bagger.id && (
              <div style={{ background:"rgba(0,0,0,0.3)", border:`1px solid ${BORDER}`, borderRadius:12, padding:12, marginBottom:14 }}>
                <div style={{ fontSize:11, color:"#64748b", marginBottom:8 }}>PICK AN AVATAR</div>
                <div style={{ display:"flex", flexWrap:"wrap", gap:6, marginBottom:10 }}>
                  {PRESET_AVATARS.map(emoji => (
                    <button key={emoji} onClick={async () => { await setEmojiAvatar(bagger.id, emoji); setShowAvatarPicker(null); }}
                      style={{ width:34, height:34, borderRadius:8, background: bagger.avatar_url === emoji ? "rgba(198,12,48,0.2)" : "rgba(255,255,255,0.05)", border:`1px solid ${bagger.avatar_url === emoji ? "rgba(198,12,48,0.4)" : BORDER}`, cursor:"pointer", fontSize:16 }}>
                      {emoji}
                    </button>
                  ))}
                </div>
                <div style={{ borderTop:`1px solid ${BORDER}`, paddingTop:10 }}>
                  <div style={{ fontSize:11, color:"#64748b", marginBottom:6 }}>OR UPLOAD A PHOTO</div>
                  <input type="file" accept="image/*" onChange={async (e) => {
                    const file = e.target.files?.[0];
                    if (file) { await uploadAvatar(bagger.id, file); setShowAvatarPicker(null); }
                  }} style={{ fontSize:11, color:"#64748b", width:"100%" }} />
                  {uploadingAvatar && <div style={{ fontSize:11, color:"#f59e0b", marginTop:4 }}>Uploading...</div>}
                </div>
              </div>
            )}

            <div style={{ display:"flex", justifyContent:"space-between", padding:"10px 0", borderTop:`1px solid ${BORDER}` }}>
              <div style={{ fontSize:12, color:"#64748b" }}>Season Total</div>
              <div style={{ fontFamily:"'DM Mono', monospace", fontSize:13, color:BILLS_WHITE, fontWeight:600 }}>{m ? fmt(total) : fmtFull(total)}</div>
            </div>
            <div style={{ display:"flex", justifyContent:"space-between", padding:"8px 0" }}>
              <div style={{ fontSize:12, color:"#64748b" }}>Weeks Played</div>
              <div style={{ fontFamily:"'DM Mono', monospace", fontSize:13, color:"#94a3b8" }}>{picks.filter(p => p.profiles?.name === name).length}</div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
