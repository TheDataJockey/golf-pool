// ============================================================
// Board.jsx — the "Board" tab (bulletin board)
// ------------------------------------------------------------
// A simple message board where members can post trash talk,
// pick alerts, or news. Supports:
//   - @mention autocomplete (emails the tagged person via the
//     send-tag-notification Edge Function)
//   - photo attachments (uploaded to Supabase Storage)
//   - emoji reactions
//   - a full-screen "lightbox" view when you click a post's photo
// ============================================================
import { useState } from "react";
import { BORDER, BILLS_RED, BILLS_WHITE, BG2 } from "../../lib/constants.js";
import Avatar from "../Avatar.jsx";

// Props:
//   baggers        — full bagger list (for avatars + @mention search)
//   posts          — every bulletin board post, newest first
//   setPosts       — updates the posts list after posting/deleting/reacting
//                    (posts are simple enough that App.jsx lets this page
//                    update them directly instead of a full re-fetch)
//   currentBagger  — the logged-in bagger's NAME (used as the post author)
//   loggedInBagger — the logged-in bagger's full record (for their avatar)
//   supabase       — the shared Supabase client
//   m              — true when viewing on a mobile-sized screen
export default function Board({ baggers, posts, setPosts, currentBagger, loggedInBagger, supabase, m }) {
  // The text currently being typed into the composer
  const [newPost, setNewPost] = useState("");
  // A selected photo file (before upload) and its local preview URL
  const [postImage,        setPostImage]        = useState(null);
  const [postImagePreview, setPostImagePreview] = useState(null);
  const [uploadingPost,    setUploadingPost]     = useState(false);
  // Which category button is selected: banter / pick / announcement
  const [postCategory, setPostCategory] = useState("banter");
  // @mention autocomplete: what's typed after the "@", the matching
  // baggers, and whether to show the dropdown
  const [mentionMatches,      setMentionMatches]      = useState([]);
  const [showMentionDropdown, setShowMentionDropdown] = useState(false);
  // Which post's photo (if any) is currently shown full-screen
  const [expandedImage, setExpandedImage] = useState(null);

  // Uploads a photo to the "Post Images" Supabase Storage bucket
  // and returns its public URL (or null if the upload failed).
  async function uploadPostImage(file) {
    setUploadingPost(true);
    const ext  = file.name.split(".").pop();
    // A random, timestamped filename avoids collisions between uploads.
    const path = `public/${Date.now()}-${Math.random().toString(36).substring(7)}.${ext}`;
    const { error } = await supabase.storage.from("Post Images").upload(path, file, { upsert: false });
    if (error) { console.error("Post image upload error:", error); setUploadingPost(false); return null; }
    const { data: { publicUrl } } = supabase.storage.from("Post Images").getPublicUrl(path);
    setUploadingPost(false);
    return publicUrl;
  }

  async function handleSubmitPost() {
    if (!newPost.trim() || !currentBagger) return;
    let imageUrl = null;
    if (postImage) { imageUrl = await uploadPostImage(postImage); }
    const { data } = await supabase.from("posts")
      .insert({ bagger_name: currentBagger, content: newPost.trim(), category: postCategory, reactions: {}, image_url: imageUrl })
      .select();
    if (data) { setPosts(prev => [data[0], ...prev]); setNewPost(""); setPostImage(null); setPostImagePreview(null); }
  }

  return (
    <div style={{ display:"flex", flexDirection:"column", gap:16 }}>

      {/* Post composer */}
      <div style={{ background:"rgba(0,51,141,0.08)", border:`1px solid ${BORDER}`, borderRadius:16, padding: m ? 16 : 24 }}>
        <div style={{ display:"flex", alignItems:"center", gap:10, marginBottom:14 }}>
          <div style={{ width:4, height:18, background:BILLS_RED, borderRadius:2 }} />
          <span style={{ fontFamily:"'Playfair Display', serif", fontSize:15, color:BILLS_WHITE }}>Post to the Board</span>
        </div>
        {/* Who's posting */}
        <div style={{ display:"flex", alignItems:"center", gap:10, marginBottom:12, background:"rgba(0,51,141,0.12)", border:`1px solid ${BORDER}`, borderRadius:12, padding:"10px 16px" }}>
          {loggedInBagger && <Avatar bagger={loggedInBagger} size={32} i={baggers.findIndex(b => b.name === loggedInBagger.name)} />}
          <div>
            <div style={{ fontSize:11, color:"#64748b" }}>Posting as</div>
            <div style={{ fontSize:15, color:BILLS_WHITE, fontWeight:600 }}>{loggedInBagger?.name || "Unknown"}</div>
          </div>
        </div>
        {/* Category selector */}
        <div style={{ display:"flex", gap:6, marginBottom:12, flexWrap:"wrap" }}>
          {[
            { id:"banter",       label:"🗣️ Trash Talk" },
            { id:"pick",         label:"⛳ Pick Alert" },
            { id:"announcement", label:"📢 News" },
          ].map(c => (
            <button key={c.id} onClick={() => setPostCategory(c.id)}
              style={{ background: postCategory === c.id ? "rgba(0,51,141,0.3)" : "rgba(255,255,255,0.03)", border:`1px solid ${postCategory === c.id ? "rgba(0,51,141,0.5)" : BORDER}`, borderRadius:8, padding:"5px 12px", color: postCategory === c.id ? "#93c5fd" : "#475569", fontSize:12, cursor:"pointer" }}>
              {c.label}
            </button>
          ))}
        </div>
        {/* Text area with @mention autocomplete */}
        <div style={{ position:"relative" }}>
          <textarea value={newPost} onChange={e => {
            const val = e.target.value;
            setNewPost(val);
            // Look for the LAST "@" the user typed, and treat whatever
            // comes after it as a name search. lastIndexOf finds that
            // position (or -1 if there's no "@" at all).
            const lastAtIndex = val.lastIndexOf("@");
            if (lastAtIndex !== -1) {
              const query  = val.slice(lastAtIndex + 1).toLowerCase();
              const matches = baggers.filter(b => b.name.toLowerCase().startsWith(query) && b.name !== currentBagger);
              setMentionMatches(matches);
              setShowMentionDropdown(matches.length > 0);
            } else {
              setShowMentionDropdown(false);
            }
          }} placeholder="Trash talk welcome... type @ to tag someone 🏌️" rows={3}
            style={{ width:"100%", background:"rgba(255,255,255,0.04)", border:`1px solid ${BORDER}`, borderRadius:10, padding:"10px 14px", color:BILLS_WHITE, fontSize:14, fontFamily:"'DM Sans', sans-serif", outline:"none", resize:"vertical", boxSizing:"border-box" }} />

          {/* @mention dropdown */}
          {showMentionDropdown && (
            <div style={{ position:"absolute", top:"100%", left:0, right:0, background:BG2, border:`1px solid ${BORDER}`, borderRadius:10, zIndex:100, overflow:"hidden", marginTop:4 }}>
              {mentionMatches.map(b => (
                <div key={b.name} onClick={async () => {
                  // Replace the partial "@quer" the user typed with the
                  // full "@FullName " in the textarea.
                  const lastAtIndex = newPost.lastIndexOf("@");
                  const newText = newPost.slice(0, lastAtIndex) + `@${b.name} `;
                  setNewPost(newText);
                  setShowMentionDropdown(false);
                  // Email the tagged person via a Supabase Edge Function
                  // (fire-and-forget — we don't wait on or check the result).
                  // Demo builds skip it: the sample must not send mail.
                  if (import.meta.env.VITE_DEMO_MODE !== "true") {
                    await fetch("https://iijfldracspwgezcwhtg.supabase.co/functions/v1/send-tag-notification", {
                      method: "POST",
                      headers: {
                        "Authorization": `Bearer ${import.meta.env.VITE_SUPABASE_ANON_KEY}`,
                        "Content-Type": "application/json",
                      },
                      body: JSON.stringify({
                        tagged_name: b.name,
                        posted_by:   currentBagger,
                        content:     newText,
                      }),
                    });
                  }
                }}
                  style={{ padding:"10px 16px", cursor:"pointer", display:"flex", alignItems:"center", gap:10, borderBottom:`1px solid ${BORDER}` }}
                  onMouseEnter={e => e.currentTarget.style.background = "rgba(198,12,48,0.1)"}
                  onMouseLeave={e => e.currentTarget.style.background = "transparent"}>
                  <Avatar bagger={b} size={24} i={baggers.findIndex(x => x.name === b.name)} />
                  <span style={{ fontSize:13, color:BILLS_WHITE }}>{b.name}</span>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Photo attachment */}
        <div style={{ display:"flex", alignItems:"center", gap:10, marginTop:8 }}>
          <label style={{ display:"flex", alignItems:"center", gap:6, background:"rgba(255,255,255,0.04)", border:`1px solid ${BORDER}`, borderRadius:8, padding:"6px 12px", cursor:"pointer", fontSize:12, color:"#64748b" }}>
            📷 Add Photo
            <input type="file" accept="image/*" capture="environment" onChange={e => {
              const file = e.target.files?.[0];
              if (file) { setPostImage(file); setPostImagePreview(URL.createObjectURL(file)); }
            }} style={{ display:"none" }} />
          </label>
          {uploadingPost && <span style={{ fontSize:12, color:"#f59e0b" }}>Uploading...</span>}
        </div>
        {postImagePreview && (
          <div style={{ marginTop:10, position:"relative", display:"inline-block" }}>
            <img src={postImagePreview} alt="Preview" style={{ maxWidth:"100%", maxHeight:200, borderRadius:10, border:`1px solid ${BORDER}` }} />
            <button onClick={() => { setPostImage(null); setPostImagePreview(null); }}
              style={{ position:"absolute", top:6, right:6, background:"rgba(0,0,0,0.6)", border:"none", borderRadius:"50%", width:24, height:24, color:"white", cursor:"pointer", fontSize:14, display:"flex", alignItems:"center", justifyContent:"center" }}>✕</button>
          </div>
        )}

        {/* Submit post */}
        <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", marginTop:10 }}>
          <div style={{ fontSize:11, color:"#475569" }}>{currentBagger ? `As ${currentBagger}` : "Pick your name"}</div>
          <button onClick={handleSubmitPost}
            style={{ background: currentBagger && newPost.trim() ? BILLS_RED : "rgba(255,255,255,0.06)", border:"none", borderRadius:10, padding:"9px 20px", color: currentBagger && newPost.trim() ? BILLS_WHITE : "#475569", fontFamily:"'DM Sans', sans-serif", fontSize:13, fontWeight:600, cursor:"pointer" }}>
            Post 📌
          </button>
        </div>
      </div>

      {posts.length === 0 && (
        <div style={{ padding:40, textAlign:"center", color:"#475569", fontSize:14 }}>No posts yet — be the first! 🏌️</div>
      )}

      {/* Post feed */}
      {posts.map(post => {
        const cats = {
          banter:       { bg:"rgba(198,12,48,0.06)",   border:"rgba(198,12,48,0.2)",   label:"🗣️ Trash Talk", color:BILLS_RED },
          pick:         { bg:"rgba(0,51,141,0.08)",    border:"rgba(0,51,141,0.25)",   label:"⛳ Pick Alert",  color:"#4a90d9" },
          announcement: { bg:"rgba(255,255,255,0.04)", border:"rgba(255,255,255,0.1)", label:"📢 News",        color:"#f59e0b" },
        };
        const cat    = cats[post.category] || cats.banter;
        const bagger = baggers.find(bg => bg.name === post.bagger_name);
        const bi     = baggers.findIndex(bg => bg.name === post.bagger_name);
        return (
          <div key={post.id} style={{ background:cat.bg, border:`1px solid ${cat.border}`, borderRadius:14, padding: m ? 14 : 20 }}>
            <div style={{ display:"flex", justifyContent:"space-between", alignItems:"flex-start", marginBottom:10 }}>
              <div style={{ display:"flex", alignItems:"center", gap:10 }}>
                {bagger && <Avatar bagger={bagger} size={34} i={bi} />}
                <div>
                  <div style={{ fontSize:13, color:BILLS_WHITE, fontWeight:600 }}>{post.bagger_name}</div>
                  <div style={{ fontSize:10, color:"#475569" }}>{new Date(post.created_at).toLocaleDateString("en-US", { month:"short", day:"numeric", hour:"2-digit", minute:"2-digit" })}</div>
                </div>
                <span style={{ fontSize:10, background:`${cat.color}22`, color:cat.color, borderRadius:20, padding:"2px 8px", fontWeight:600 }}>{cat.label}</span>
              </div>
              <button onClick={async () => {
                await supabase.from("posts").delete().eq("id", post.id);
                setPosts(prev => prev.filter(p => p.id !== post.id));
              }} style={{ background:"transparent", border:"none", color:"#334155", cursor:"pointer", fontSize:14 }}>✕</button>
            </div>
            <p style={{ fontSize:13, color:"#e2e8f0", lineHeight:1.6, margin:"0 0 12px" }}>{post.content}</p>
            {post.image_url && (
              <div style={{ marginBottom:12 }}>
                <img src={post.image_url} alt="Post image" onClick={() => setExpandedImage(post.image_url)}
                  style={{ maxWidth:"100%", maxHeight:300, borderRadius:10, border:`1px solid ${BORDER}`, cursor:"pointer", objectFit:"cover" }} />
                <div style={{ fontSize:10, color:"#475569", marginTop:4 }}>Click to expand</div>
              </div>
            )}
            {/* Emoji reactions */}
            <div style={{ display:"flex", gap:6, flexWrap:"wrap" }}>
              {["🔥","😂","💀","👏","🏌️","⛳"].map(emoji => {
                const count = post.reactions?.[emoji] || 0;
                return (
                  <button key={emoji} onClick={async () => {
                    const updated = { ...post.reactions, [emoji]: (post.reactions?.[emoji] || 0) + 1 };
                    await supabase.from("posts").update({ reactions: updated }).eq("id", post.id);
                    setPosts(prev => prev.map(p => p.id === post.id ? { ...p, reactions: updated } : p));
                  }}
                    style={{ background: count > 0 ? "rgba(255,255,255,0.08)" : "rgba(255,255,255,0.03)", border:`1px solid ${count > 0 ? "rgba(255,255,255,0.15)" : BORDER}`, borderRadius:20, padding:"3px 8px", cursor:"pointer", fontSize:12, color:"#94a3b8", display:"flex", alignItems:"center", gap:3 }}>
                    {emoji}{count > 0 && <span style={{ fontSize:10 }}>{count}</span>}
                  </button>
                );
              })}
            </div>
          </div>
        );
      })}

      {/* Full-screen image viewer — shown when a post's photo is clicked */}
      {expandedImage && (
        <div
          onClick={() => setExpandedImage(null)}
          style={{ position:"fixed", inset:0, background:"rgba(0,0,0,0.9)", zIndex:2000, display:"flex", alignItems:"center", justifyContent:"center", padding:20, cursor:"pointer" }}>
          <img src={expandedImage} alt="Expanded" style={{ maxWidth:"100%", maxHeight:"90vh", borderRadius:12, objectFit:"contain" }} />
          <button onClick={() => setExpandedImage(null)}
            style={{ position:"absolute", top:20, right:20, background:"rgba(255,255,255,0.1)", border:"none", borderRadius:"50%", width:40, height:40, color:"white", cursor:"pointer", fontSize:20 }}>
            ✕
          </button>
        </div>
      )}
    </div>
  );
}
