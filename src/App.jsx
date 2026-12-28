// ============================================================
// App.jsx — Baggers Golf Pool
// ------------------------------------------------------------
// The main application shell. This file is intentionally kept
// small: it owns only the things that are truly shared across
// the whole app — login/auth, the data fetched from Supabase,
// which tab ("page") is showing, and the persistent header/
// sidebar. Each tab's actual content lives in its own file under
// components/pages/ and gets the data it needs passed in as props.
//
// If you're looking for a specific screen's code:
//   components/pages/Dashboard.jsx   — Dashboard tab
//   components/pages/ThisWeek.jsx    — This Week tab
//   components/pages/MyPick.jsx      — My Pick tab
//   components/pages/PicksByWeek.jsx — Picks by Week tab
//   components/pages/Board.jsx       — Board (bulletin board) tab
//   components/pages/Schedule.jsx    — Schedule tab
//   components/pages/Members.jsx     — Members tab
//   components/pages/MookiesPool.jsx — Mookie's Pool tab
//   components/Admin*.jsx            — the 3 admin-only tabs
//   components/ProfileModal.jsx      — the "My Profile" popup
//   lib/scoring.js                   — all the pool scoring math
//
// Tech stack: React + Vite, Supabase (DB + Auth + Storage),
// Datagolf API (golf data via Edge Functions), Resend (email
// via Edge Functions).
// ============================================================

import { useState, useEffect, useRef } from "react";
import { supabase } from "./supabase.js";
import { BG, BG2, BORDER, BILLS_RED, BILLS_WHITE, NAV } from "./lib/constants.js";
import { DemoBanner, DemoSignIn } from "./demo/DemoChrome.jsx";
import { tournamentEnd } from "./lib/scoring.js";
import { canManagePool, confirmJoin, membersForPool, mergePoolEvents, navItemsForPool, normalizePool, pickCurrentPool, selectPicks, selectPosts, slugFromUrl, withEventCounts } from "./lib/pools.js";
import { clearJoinCode, POOL_STORAGE_KEY, readJoinAuto, readJoinCode } from "./lib/route.js";
import { authErrorFromHash, nameFromUser } from "./lib/accounts.js";
import { publicErrorMessage } from "./lib/publicCopy.js";

import Avatar from "./components/Avatar.jsx";
import PoolSwitcher from "./components/PoolSwitcher.jsx";
import JoinPool from "./components/JoinPool.jsx";
import CreateAccount from "./components/CreateAccount.jsx";
import InviteNotice from "./components/InviteNotice.jsx";
import CreatePoolWizard from "./components/CreatePoolWizard.jsx";
import NoPoolHome from "./components/NoPoolHome.jsx";
import HelpLink from "./components/HelpLink.jsx";
import ProfileModal from "./components/ProfileModal.jsx";
import AdminPicksPanel from "./components/AdminPicksPanel.jsx";
import AdminContestPanel from "./components/AdminContestPanel.jsx";
import AdminMembersPanel from "./components/AdminMembersPanel.jsx";

import Dashboard from "./components/pages/Dashboard.jsx";
import ThisWeek from "./components/pages/ThisWeek.jsx";
import MyPick from "./components/pages/MyPick.jsx";
import PicksByWeek from "./components/pages/PicksByWeek.jsx";
import Board from "./components/pages/Board.jsx";
import Schedule from "./components/pages/Schedule.jsx";
import PastSeasons from "./components/pages/PastSeasons.jsx";
import Members from "./components/pages/Members.jsx";
import MookiesPool from "./components/pages/MookiesPool.jsx";
import TierPool from "./components/pages/TierPool.jsx";

export default function App() {

  // ── Auth state ─────────────────────────────────────────
  const [session,     setSession]     = useState(null);   // Supabase auth session
  const [isResetting, setIsResetting] = useState(false);  // true during password-reset flow
  const [email,       setEmail]       = useState("");
  const [password,    setPassword]    = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [authError,   setAuthError]   = useState(() => authErrorFromHash(window.location.hash));
  const [showPassword,setShowPassword]= useState(false);
  const [resetMessage,setResetMessage]= useState("");
  const [loading,     setLoading]     = useState(true);

  // ── Navigation / layout ────────────────────────────────
  const [page,    setPage]    = useState("dashboard");
  const [isMobile,setIsMobile]= useState(window.innerWidth <= 768);
  const mobileHeader = useRef(null);
  const [mobileHeaderHeight, setMobileHeaderHeight] = useState(0);

  // ── Core data from Supabase ────────────────────────────
  // baggers       — pool members (baggers table)
  // picks         — weekly golfer picks (picks table, joined)
  // tournaments   — full 2026 PGA Tour schedule (tournaments table)
  // field         — this week's field with live scoring (weekly_field table)
  // posts         — bulletin board posts (posts table)
  const [baggers,     setBaggers]     = useState([]);
  const [picks,       setPicks]       = useState([]);
  const [tournaments, setTournaments] = useState([]);
  const [field,       setField]       = useState([]);
  const [posts,       setPosts]       = useState([]);
  const [golfEvents,  setGolfEvents]  = useState([]);

  // ── User identity ──────────────────────────────────────
  // loggedInBagger  — baggers row for main pool members
  // loggedInMember  — could be baggers OR contest_members row
  // currentBagger   — display name string for the active user
  const [currentBagger,  setCurrentBagger]  = useState(null);
  const [loggedInBagger, setLoggedInBagger] = useState(null);
  const [loggedInMember, setLoggedInMember] = useState(null);

  // ── Profile modal ───────────────────────────────────────
  // Just whether it's open — the form's own data lives inside
  // ProfileModal itself (see that file).
  const [showProfile, setShowProfile] = useState(false);

  // ── Avatar upload state ────────────────────────────────
  // Shared across two places (Members tab + Profile modal), since
  // either one can trigger an upload — kept here so both can see
  // the same "Uploading..." indicator.
  const [uploadingAvatar, setUploadingAvatar] = useState(false);

  // ── Mookie's Pool (contest) data ───────────────────────
  // contestMembers — rows from contest_members table
  // contestPicks   — rows from contest_picks table (joined)
  const [contestMembers, setContestMembers] = useState([]);
  const [contestPicks,   setContestPicks]   = useState([]);

  // Which pool this login is looking at. The switcher is hidden
  // until they belong to two or more.
  const [myProfile,   setMyProfile]   = useState(null);
  const [pools,       setPools]       = useState([]);
  const [currentPool, setCurrentPool] = useState(null);
  const [poolEvents,  setPoolEvents]  = useState([]);
  const [roster,      setRoster]      = useState([]);
  const [dataReady,   setDataReady]   = useState(false);
  const [contestOnly, setContestOnly] = useState(false);
  const [joinCode,    setJoinCode]    = useState(() => readJoinCode());
  // "signin" or "create". People who arrive from an invite link start on create.
  const [authMode,    setAuthMode]    = useState(() => {
    const saved = readJoinCode();
    return saved && saved !== "enter" ? "create" : "signin";
  });
  const [showStart,   setShowStart]   = useState(false);

  // ── Responsive listener ────────────────────────────────
  useEffect(() => {
    const handleResize = () => setIsMobile(window.innerWidth <= 768);
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, []);

  useEffect(() => {
    const node = mobileHeader.current;
    if (!isMobile || !node) return undefined;
    const measure = () => setMobileHeaderHeight(node.offsetHeight);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, [isMobile, session?.user?.id]);

  // ── Auth initialization ────────────────────────────────
  // Handles three scenarios:
  //   1. Password-reset link (URL contains #recovery + access_token)
  //   2. Normal session restore on page load
  //   3. Auth state changes (login, logout, password update)
  // Also signs out the user when the browser tab is closed.
  useEffect(() => {
    const rawHash   = window.location.hash;
    const cleanHash = rawHash.replace("#recovery#", "#").replace("recovery#", "");
    const hashParams   = new URLSearchParams(cleanHash.substring(1));
    const accessToken  = hashParams.get("access_token");
    const refreshToken = hashParams.get("refresh_token");
    const type         = hashParams.get("type");

    // Scenario 1: password-reset deep link
    if (type === "recovery" && accessToken) {
      supabase.auth.setSession({
        access_token:  accessToken,
        refresh_token: refreshToken || "",
      }).then(({ error }) => {
        if (!error) { setIsResetting(true); setSession(null); }
        setLoading(false);
      });
      return;
    }

    // Scenario 2: restore existing session
    supabase.auth.getSession().then(({ data: { session } }) => {
      setSession(session);
      setLoading(false);
    });

    // Scenario 3: listen for future auth events
    supabase.auth.onAuthStateChange((_event, session) => {
      if (_event === "PASSWORD_RECOVERY") {
        setIsResetting(true); setSession(null); setLoading(false);
        return;
      }
      if (_event === "USER_UPDATED") {
        setIsResetting(false); setSession(session);
        return;
      }
      if (!isResetting) setSession(session);
    });

    // Sign out on tab/window close to prevent stale sessions
    const handleUnload = () => { try { supabase.auth.signOut(); } catch { /* best-effort on unload */ } };
    window.addEventListener("beforeunload", handleUnload);
    return () => window.removeEventListener("beforeunload", handleUnload);
  }, []);

  // Claim the profile, then load this person's pools. Pool-scoped
  // rows load in the effect below so a switch cannot mix two pools.
  useEffect(() => {
    if (session) bootstrap();
    else setDataReady(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session]);

  useEffect(() => {
    if (session && currentPool?.id) loadPool(currentPool);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session, currentPool?.id]);

  useEffect(() => {
    if (!currentPool?.id) return;
    if (currentPool.pool_type === "tier") setPage("tier");
    else setPage(current => (current === "tier" ? "dashboard" : current));
  }, [currentPool?.id, currentPool?.pool_type]);

  async function bootstrap() {
    // The name typed at sign-up rides on the login (user_metadata.name).
    // claim_profile only uses it when it has to create a brand-new profile.
    const { error: claimError } = await supabase.rpc("claim_profile", { p_name: nameFromUser(session?.user) });
    if (claimError) console.error(claimError);

    // Someone who just confirmed a new account from an invite joins that pool now.
    const savedCode = readJoinCode();
    if (!claimError && savedCode && savedCode !== "enter" && readJoinAuto()) {
      const { error: joinError } = await confirmJoin(supabase, savedCode);
      if (joinError) console.error(joinError);
      else { clearJoinCode(); setJoinCode(null); }
    }

    const [{ data: profileRows }, { data: poolRows }, shared] = await Promise.all([
      supabase.from("my_profile").select("*"),
      supabase.from("v_my_pools").select("*"),
      loadShared(),
    ]);
    const me = Array.isArray(profileRows) ? profileRows[0] : profileRows;
    setMyProfile(me || null);
    const mine = (poolRows || []).map(normalizePool);
    setPools(mine);
    const chosen = pickCurrentPool(
      mine,
      window.localStorage.getItem(POOL_STORAGE_KEY),
      slugFromUrl(window.location.search),
    );
    if (chosen) window.localStorage.setItem(POOL_STORAGE_KEY, chosen.slug);
    setCurrentPool(chosen);

    if (!chosen) {
      const userEmail = session?.user?.email;
      let contestMember = null;
      if (userEmail) {
        const { data } = await supabase.from("contest_members_safe").select("*").eq("email", userEmail.toLowerCase()).single();
        contestMember = data;
      }
      if (contestMember) {
        setContestOnly(true);
        setLoggedInMember(contestMember);
        setLoggedInBagger(null);
        setCurrentBagger(contestMember.name);
        setPage("contest");
      } else {
        setContestOnly(false);
      }
    } else {
      setContestOnly(false);
    }
    if (shared) { /* shared tables already stored */ }
    setDataReady(true);
  }

  async function loadShared() {
    const [t, f, cm, cp, events] = await Promise.all([
      supabase.from("tournaments").select("*").order("week_number"),
      supabase.from("weekly_field").select("*").order("owgr_rank", { ascending: true, nullsFirst: false }),
      supabase.from("contest_members_safe").select("*"),
      supabase.from("contest_picks").select("*, contest_members(name), tournaments(week_number, name)"),
      supabase.from("golf_events").select("id,datagolf_event_id,name,season,calendar_year,course,winner_name,start_date"),
    ]);
    if (t.data) setTournaments(t.data);
    if (f.data) setField(f.data);
    if (cm.data) setContestMembers(cm.data);
    if (cp.data) setContestPicks(cp.data);
    if (events.data) setGolfEvents(events.data);
    return true;
  }

  async function loadPool(pool) {
    const poolId = pool.id;
    const tier = pool.pool_type === "tier";
    const [picksRes, postsRes, memberRes, eventsRes, profilesRes] = await Promise.all([
      tier ? Promise.resolve({ data: [] }) : selectPicks(supabase, poolId),
      selectPosts(supabase, poolId),
      supabase.from("pool_memberships").select("profile_id, role, status").eq("pool_id", poolId),
      tier ? Promise.resolve({ data: [] }) : supabase.from("v_pool_events").select("*").eq("pool_id", poolId),
      supabase.from("profiles_safe").select("*"),
    ]);
    const schedule = tier ? null : (await supabase.from("tournaments").select("*").order("week_number")).data;
    const merged = tier ? [] : mergePoolEvents(schedule || tournaments, eventsRes.data || []);
    setPoolEvents(merged);
    if (schedule) setTournaments(schedule);
    setPicks(tier ? [] : withEventCounts(picksRes.data || [], merged));
    setPosts(postsRes.data || []);

    const manage = canManagePool(myProfile, pool);
    const profiles = profilesRes.data || [];
    const memberships = memberRes.data || [];
    const byId = new Map(profiles.map(profile => [profile.id, profile]));
    const full = memberships.map(membership => ({
      ...(byId.get(membership.profile_id) || {}),
      id: membership.profile_id,
      role: membership.role,
      membership_status: membership.status,
      is_active: membership.status === "active",
    }));
    setRoster(full);
    setBaggers(membersForPool(profiles, memberships, { includeInactive: manage }));

    const self = profiles.find(profile => profile.id === myProfile?.id) || myProfile;
    if (self) {
      const inContest = (contestMembers || []).some(member =>
        member.email && myProfile?.email && member.email.toLowerCase() === myProfile.email.toLowerCase()
      );
      const person = {
        ...self,
        ...myProfile,
        pools: inContest ? ["main", "contest"] : ["main"],
      };
      setLoggedInBagger(person);
      setLoggedInMember(person);
      setCurrentBagger(person.name);
    }
  }

  async function fetchData() {
    if (currentPool?.id) {
      await loadShared();
      await loadPool(currentPool);
    } else if (session) {
      await bootstrap();
    }
  }

  function selectPool(pool) {
    const next = normalizePool(pool);
    setCurrentPool(next);
    window.localStorage.setItem(POOL_STORAGE_KEY, next.slug);
    const url = new URL(window.location.href);
    url.searchParams.set("pool", next.slug);
    window.history.replaceState({}, "", `${url.pathname}${url.search}`);
  }

  async function onJoined() {
    clearJoinCode();
    setJoinCode(null);
    await bootstrap();
  }

  async function onPoolCreated(newId) {
    setShowStart(false);
    const { data: poolRows } = await supabase.from("v_my_pools").select("*");
    const mine = (poolRows || []).map(normalizePool);
    setPools(mine);
    const created = mine.find(pool => pool.id === newId) || mine[mine.length - 1];
    if (created) selectPool(created);
    setPage(created?.pool_type === "tier" ? "tier" : "adminmembers");
  }

  // Re-reads the stored leaderboard while a tournament is on.
  // DataGolf runs on the server schedule, not from the browser.
  async function refreshLivePositions() {
    const now     = new Date();
    const current = tournaments.find(t => {
      if (!t.start_date || !t.end_date) return false;
      const s = new Date(t.start_date + 'T00:00:00');
      const e = tournamentEnd(t);
      return now >= s && now <= e;
    });
    if (current) await fetchData();
  }

  // ── handleLogin ────────────────────────────────────────
  async function handleLogin(e) {
    e.preventDefault();
    setAuthError("");
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) setAuthError(publicErrorMessage(error.message, "Couldn't sign in. Please try again."));
  }

  // Sends the password-reset email (also used from the create-account screen
  // when the email already has an account).
  async function sendReset(address) {
    const to = (address || "").trim();
    if (!to) { alert("Enter your email address first then click Forgot Password."); return; }
    const { error } = await supabase.auth.resetPasswordForEmail(to, { redirectTo: "https://baggersgolf.com/#recovery" });
    if (error) { alert("Error sending reset email: " + publicErrorMessage(error.message, "Please try again.")); }
    else { alert(`Password reset email sent to ${to}! Check your inbox and click the link within 10 minutes.`); }
  }

  // ── handleLogout ───────────────────────────────────────
  // Signs out and clears all client-side state
  async function handleLogout() {
    try { await supabase.auth.signOut(); } catch (e) { console.log("Logout error:", e); }
    setSession(null);
    setLoggedInBagger(null);
    setLoggedInMember(null);
    setPicks([]);
    setContestPicks([]);
    setPools([]);
    setCurrentPool(null);
    setMyProfile(null);
    setDataReady(false);
    // Switching sample accounts in the demo should not leave the
    // visitor on an admin tab they can no longer see.
    if (import.meta.env.VITE_DEMO_MODE === "true") setPage("dashboard");
  }

  // ── uploadAvatar ───────────────────────────────────────
  // Uploads a photo to the "avatars" storage bucket at
  // public/{baggerId}.{ext}, then updates the baggers row.
  async function uploadAvatar(baggerId, file) {
    setUploadingAvatar(true);
    const ext  = file.name.split(".").pop();
    const path = `public/${baggerId}.${ext}`;
    const { error } = await supabase.storage.from("avatars").upload(path, file, { upsert: true });
    if (error) { console.error("Upload error:", error); setUploadingAvatar(false); return; }
    const { data: { publicUrl } } = supabase.storage.from("avatars").getPublicUrl(path);
    await supabase.from("profiles").update({ avatar_url: publicUrl }).eq("id", baggerId);
    setBaggers(prev => prev.map(b => b.id === baggerId ? { ...b, avatar_url: publicUrl } : b));
    setUploadingAvatar(false);
  }

  // ── setEmojiAvatar ─────────────────────────────────────
  // Stores a single emoji string as the avatar_url for a bagger
  async function setEmojiAvatar(baggerId, emoji) {
    await supabase.from("profiles").update({ avatar_url: emoji }).eq("id", baggerId);
    setBaggers(prev => prev.map(b => b.id === baggerId ? { ...b, avatar_url: emoji } : b));
  }

  // ── Loading / auth screens ─────────────────────────────
  if (loading) return (
    <div style={{ minHeight:"100vh", background:BG, display:"flex", alignItems:"center", justifyContent:"center", color:"#64748b", fontFamily:"'DM Sans', sans-serif" }}>
      Loading...
    </div>
  );

  // Password-reset screen (shown after clicking email link)
  if (isResetting) return (
    <div style={{ minHeight:"100vh", background:BG, display:"flex", alignItems:"center", justifyContent:"center", flexDirection:"column", gap:24, padding:20 }}>
      <link href="https://fonts.googleapis.com/css2?family=Playfair+Display:wght@600;700&family=DM+Sans:wght@400;500;600&display=swap" rel="stylesheet" />
      <img src="/Baggers_Logo.png" alt="Baggers Golf Pool" style={{ width:140 }} />
      <div style={{ width:"100%", maxWidth:360, background:"rgba(0,51,141,0.15)", border:`1px solid ${BORDER}`, borderRadius:20, padding:40 }}>
        <div style={{ fontFamily:"'Playfair Display', serif", fontSize:22, color:BILLS_WHITE, marginBottom:4, textAlign:"center" }}>Set New Password</div>
        <div style={{ fontSize:13, color:"#64748b", marginBottom:28, textAlign:"center" }}>Enter your new password below</div>
        {resetMessage && (
          <div style={{ background:"rgba(34,197,94,0.1)", border:"1px solid rgba(34,197,94,0.3)", borderRadius:8, padding:"10px 14px", color:"#22c55e", fontSize:13, marginBottom:16 }}>{resetMessage}</div>
        )}
        <div style={{ display:"flex", flexDirection:"column", gap:12 }}>
          <div style={{ position:"relative" }}>
            <input value={newPassword} onChange={e => setNewPassword(e.target.value)} placeholder="New password (min 6 characters)" type={showPassword ? "text" : "password"}
              style={{ width:"100%", background:"rgba(255,255,255,0.06)", border:`1px solid ${BORDER}`, borderRadius:10, padding:"12px 16px", paddingRight:44, color:BILLS_WHITE, fontSize:14, fontFamily:"'DM Sans', sans-serif", outline:"none", boxSizing:"border-box" }} />
            <button onClick={() => setShowPassword(!showPassword)} type="button"
              style={{ position:"absolute", right:12, top:"50%", transform:"translateY(-50%)", background:"transparent", border:"none", color:"#64748b", cursor:"pointer", fontSize:16 }}>
              {showPassword ? "🙈" : "👁️"}
            </button>
          </div>
          <button onClick={async () => {
            if (!newPassword || newPassword.length < 6) { alert("Password must be at least 6 characters."); return; }
            const { error } = await supabase.auth.updateUser({ password: newPassword });
            if (error) {
              if (error.message.includes("different from the old password")) { alert("Please choose a different password than your current one."); }
              else { alert("Error updating password: " + publicErrorMessage(error.message, "Please try again.")); }
            } else {
              setResetMessage("Password updated successfully! Redirecting...");
              setTimeout(() => { setIsResetting(false); setNewPassword(""); window.location.href = "https://baggersgolf.com"; }, 2000);
            }
          }}
            style={{ background:BILLS_RED, border:"none", borderRadius:10, padding:"12px", color:BILLS_WHITE, fontSize:14, fontWeight:700, cursor:"pointer", fontFamily:"'DM Sans', sans-serif" }}>
            UPDATE PASSWORD
          </button>
        </div>
      </div>
    </div>
  );

  if (!session) return (
    <div style={{ minHeight:"100vh", background:BG, display:"flex", alignItems:"center", justifyContent:"center", flexDirection:"column", gap:24, padding: import.meta.env.VITE_DEMO_MODE === "true" ? "54px 20px 20px" : 20 }}>
      <DemoBanner />
      <link href="https://fonts.googleapis.com/css2?family=Playfair+Display:wght@600;700&family=DM+Sans:wght@400;500;600&family=DM+Mono:wght@400&display=swap" rel="stylesheet" />
      <img src="/Baggers_Logo.png" alt="Baggers Golf Pool" style={{ width: isMobile ? 140 : 180 }} />
      <div style={{ width:"100%", maxWidth:360, background:"rgba(0,51,141,0.15)", border:`1px solid ${BORDER}`, borderRadius:20, padding: isMobile ? 24 : 40 }}>
        <div style={{ fontFamily:"'Playfair Display', serif", fontSize:22, color:BILLS_WHITE, marginBottom:4, textAlign:"center" }}>{authMode === "create" ? "Create your account" : "Welcome Back"}</div>
        <div style={{ fontSize:13, color:"#64748b", marginBottom:28, textAlign:"center" }}>{authMode === "create" ? "One account works for every pool you join" : import.meta.env.VITE_DEMO_MODE === "true" ? "Sample pool — pick who to view as" : "Sign in to access the pool"}</div>
        {import.meta.env.VITE_DEMO_MODE !== "true" && <InviteNotice supabase={supabase} code={joinCode} />}
        {authMode === "create" ? (
          <>
          {authError && <div style={{ background:"rgba(198,12,48,0.1)", border:"1px solid rgba(198,12,48,0.3)", borderRadius:8, padding:"10px 14px", color:"#f87171", fontSize:13, marginBottom:16 }}>{authError}</div>}
          <CreateAccount supabase={supabase} code={joinCode} initialEmail={email}
            onSignIn={() => { setAuthError(""); setAuthMode("signin"); }} onForgot={sendReset} />
          </>
        ) : import.meta.env.VITE_DEMO_MODE === "true" ? (
          <>
          <DemoSignIn
            authError={authError}
            onEnter={async (nextEmail) => {
              setAuthError("");
              const { error } = await supabase.auth.signInWithPassword({ email: nextEmail, password: "demo" });
              if (error) setAuthError(publicErrorMessage(error.message, "Couldn't sign in. Please try again."));
            }}
          />
          <div style={{ textAlign:"center", marginTop:16 }}>
            <button onClick={() => setAuthMode("create")}
              style={{ background:"transparent", border:"none", color:"#94a3b8", fontSize:13, cursor:"pointer", fontFamily:"'DM Sans', sans-serif", textDecoration:"underline" }}>
              Create account
            </button>
          </div>
          </>
        ) : (
        <>
        {authError && <div style={{ background:"rgba(198,12,48,0.1)", border:"1px solid rgba(198,12,48,0.3)", borderRadius:8, padding:"10px 14px", color:"#f87171", fontSize:13, marginBottom:16 }}>{authError}</div>}
        <form onSubmit={handleLogin} style={{ display:"flex", flexDirection:"column", gap:12 }}>
          <input value={email} onChange={e => setEmail(e.target.value)} placeholder="Email" type="email" required
            style={{ background:"rgba(255,255,255,0.06)", border:`1px solid ${BORDER}`, borderRadius:10, padding:"12px 16px", color:BILLS_WHITE, fontSize:14, fontFamily:"'DM Sans', sans-serif", outline:"none" }} />
          <div style={{ position:"relative" }}>
            <input value={password} onChange={e => setPassword(e.target.value)} placeholder="Password" type={showPassword ? "text" : "password"} required
              style={{ width:"100%", background:"rgba(255,255,255,0.06)", border:`1px solid ${BORDER}`, borderRadius:10, padding:"12px 16px", paddingRight:44, color:BILLS_WHITE, fontSize:14, fontFamily:"'DM Sans', sans-serif", outline:"none", boxSizing:"border-box" }} />
            <button onClick={() => setShowPassword(!showPassword)} type="button"
              style={{ position:"absolute", right:12, top:"50%", transform:"translateY(-50%)", background:"transparent", border:"none", color:"#64748b", cursor:"pointer", fontSize:16 }}>
              {showPassword ? "🙈" : "👁️"}
            </button>
          </div>
          <button type="submit" style={{ background:BILLS_RED, border:"none", borderRadius:10, padding:"12px", color:BILLS_WHITE, fontSize:14, fontWeight:700, cursor:"pointer", fontFamily:"'DM Sans', sans-serif", marginTop:4 }}>SIGN IN</button>
        </form>
        <div style={{ textAlign:"center", marginTop:12, fontSize:12, color:"#475569" }}>
          Already a member but no password yet? Enter your email above and click Forgot Password.
        </div>
        <div style={{ textAlign:"center", marginTop:8, display:"flex", gap:16, justifyContent:"center" }}>
          <button onClick={() => sendReset(email)}
            style={{ background:"transparent", border:"none", color:"#64748b", fontSize:13, cursor:"pointer", fontFamily:"'DM Sans', sans-serif", textDecoration:"underline" }}>
            Forgot Password?
          </button>
          <button onClick={() => { setAuthError(""); setAuthMode("create"); }}
            style={{ background:"transparent", border:"none", color:"#94a3b8", fontSize:13, cursor:"pointer", fontFamily:"'DM Sans', sans-serif", textDecoration:"underline" }}>
            New here? Create account
          </button>
        </div>
        </>
        )}
        <div style={{ textAlign: "center", marginTop: 16 }}>
          <HelpLink email={email} poolName="" page={authMode === "create" ? "create-account" : "sign-in"} style={{ fontSize: 13 }} />
        </div>
      </div>
    </div>
  );

  if (!dataReady) return (
    <div style={{ minHeight:"100vh", background:BG, display:"flex", alignItems:"center", justifyContent:"center", color:"#64748b", fontFamily:"'DM Sans', sans-serif" }}>
      Loading...
    </div>
  );

  if (joinCode && joinCode !== "enter") return (
    <JoinPool
      supabase={supabase}
      code={joinCode}
      onJoined={onJoined}
      onCancel={() => { clearJoinCode(); setJoinCode(null); }}
    />
  );

  if (!currentPool && !contestOnly) return (
    <NoPoolHome
      supabase={supabase}
      email={session?.user?.email || ""}
      onJoined={onJoined}
      onCreated={onPoolCreated}
    />
  );

  if (joinCode === "enter") return (
    <JoinPool
      supabase={supabase}
      code=""
      onJoined={onJoined}
      onCancel={() => { clearJoinCode(); setJoinCode(null); }}
    />
  );

  // Any signed-in person can start a pool. The database caps how many they own.
  const canCreate = !!myProfile;
  const managesPool = canManagePool(myProfile, currentPool);

  // ── Derived data shared by more than one screen ────────
  // activeBaggers: baggers who haven't been marked inactive by
  // Kyle (see AdminMembersPanel) — used wherever a list of
  // "current" baggers should be shown (e.g. Dashboard's trend
  // chart) without dropping anyone's PAST history.
  const activeBaggers = baggers.filter(b => b.is_active !== false);

  // weekNums: sorted list of week numbers that have any picks —
  // needed by both the persistent sidebar/header ("X/32 weeks")
  // and the Dashboard page, so it's computed once here.
  const weekNums = [...new Set(picks.filter(p => p.counts !== false).map(p => p.tournaments?.week_number))]
    .filter(Boolean)
    .sort((a, b) => a - b);

  const m = isMobile; // shorthand used throughout the JSX below
  const demoOffset = import.meta.env.VITE_DEMO_MODE === "true" ? 34 : 0;
  const seasonEvents = poolEvents.length ? poolEvents : tournaments;

  // "main" on a nav item means the season-pool screens. It is not a pool id.
  const userPools = loggedInBagger?.pools || loggedInMember?.pools || (contestOnly ? ["contest"] : []);
  const visibleNav = navItemsForPool(NAV, {
    pool: currentPool,
    userPools,
    isPlatformAdmin: !!myProfile?.is_platform_admin,
    canManage: managesPool,
  });
  const tierPool = currentPool?.pool_type === "tier";
  const tierSignature = currentPool?.settings?.event_set === "signature";
  function navLabel(item) {
    if (item.id !== "tier") return item.label;
    return tierSignature ? "Signature" : "Majors";
  }
  function navIcon(item) {
    if (item.id === "tier" && tierSignature) return "✨";
    return item.icon;
  }

  // ══════════════════════════════════════════════════════
  // RENDER
  // ══════════════════════════════════════════════════════
  return (
    <div style={{ minHeight:"100vh", background:BG, color:BILLS_WHITE, fontFamily:"'DM Sans', sans-serif" }}>
      <DemoBanner />
      <link href="https://fonts.googleapis.com/css2?family=Playfair+Display:wght@600;700&family=DM+Sans:wght@400;500;600&family=DM+Mono:wght@400&display=swap" rel="stylesheet" />

      {/* ── MOBILE HEADER ── */}
      {m && (
        <div ref={mobileHeader} style={{ position:"fixed", top:demoOffset, left:0, right:0, zIndex:100, background:BG2, borderBottom:`1px solid ${BORDER}` }}>
          <div style={{ display:"flex", flexWrap:"wrap", alignItems:"center", gap:8, padding:"8px 12px" }}>
            <img src="/Baggers_Logo.png" alt="Baggers Golf Pool" style={{ height:36, width:"auto", maxWidth:100, flex:"0 0 auto" }} />
            <div style={{ flex:"1 1 72px", minWidth:0, maxWidth:160 }}>
              <PoolSwitcher fill pools={pools} current={currentPool} canCreate={canCreate} onSelect={selectPool} onStart={() => setShowStart(true)} />
            </div>
            <div style={{ display:"flex", alignItems:"center", gap:8, marginLeft:"auto", flex:"0 0 auto" }}>
              <HelpLink email={session?.user?.email || ""} poolName={currentPool?.name || ""} page={page} style={{ fontSize: 12, padding: "8px 2px" }} />
              <button onClick={handleLogout} style={{ background:"rgba(198,12,48,0.15)", border:`1px solid rgba(198,12,48,0.3)`, borderRadius:8, padding:"8px 10px", color:BILLS_RED, fontSize:12, cursor:"pointer", fontFamily:"'DM Sans', sans-serif", fontWeight:600 }}>Out</button>
            </div>
            <div style={{ flex:"1 1 100%", display:"flex", alignItems:"center", gap:8, minWidth:0 }}>
              <button onClick={() => setJoinCode("enter")} style={{ background:"transparent", border:"none", color:"#64748b", fontSize:12, cursor:"pointer", textDecoration:"underline", flex:"0 0 auto", padding:"6px 0" }}>Join</button>
              <div style={{ fontSize:11, color:"#64748b", flex:"0 0 auto" }}>{tierPool ? (tierSignature ? "Signature" : "Majors") : `${weekNums.length}/32 wks`}</div>
              {(loggedInBagger || loggedInMember) && (
                <button onClick={() => setShowProfile(true)}
                  style={{ background:"rgba(255,255,255,0.04)", border:`1px solid ${BORDER}`, borderRadius:20, padding:"4px 10px 4px 4px", cursor:"pointer", display:"flex", alignItems:"center", gap:6, minWidth:0, maxWidth:"100%" }}>
                  <Avatar bagger={loggedInBagger || loggedInMember} size={24} i={baggers.findIndex(b => b.name === (loggedInBagger || loggedInMember)?.name)} />
                  <span style={{ fontSize:12, color:BILLS_WHITE, fontWeight:600, overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap" }}>{(loggedInBagger || loggedInMember)?.username || (loggedInBagger || loggedInMember)?.name}</span>
                </button>
              )}
            </div>
          </div>
          {/* Mobile tab bar */}
          <div style={{ display:"flex", overflowX:"auto", borderTop:`1px solid ${BORDER}` }}>
            {visibleNav.map(item => (
              <button key={item.id} onClick={() => setPage(item.id)}
                style={{ flex:"0 0 auto", background:"transparent", border:"none", borderBottom: page === item.id ? `2px solid ${BILLS_RED}` : "2px solid transparent", padding:"8px 14px", color: page === item.id ? BILLS_RED : "#64748b", fontFamily:"'DM Sans', sans-serif", fontSize:10, cursor:"pointer", display:"flex", flexDirection:"column", alignItems:"center", gap:2, minWidth:56, fontWeight: page === item.id ? 600 : 400 }}>
                <span style={{ fontSize:16 }}>{navIcon(item)}</span>
                <span style={{ whiteSpace:"nowrap" }}>{navLabel(item)}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* ── DESKTOP SIDEBAR ── */}
      {!m && (
        <div style={{ position:"fixed", left:0, top:demoOffset, bottom:0, width:210, background:BG2, borderRight:`1px solid ${BORDER}`, display:"flex", flexDirection:"column", padding:"24px 14px", zIndex:10, overflowY:"auto" }}>
          <div style={{ marginBottom:24, paddingBottom:20, borderBottom:`1px solid ${BORDER}` }}>
            <div style={{ display:"flex", justifyContent:"center", marginBottom:16 }}>
              <img src="/Baggers_Logo.png" alt="Baggers Golf Pool" style={{ width:120 }} />
            </div>
            {(loggedInBagger || loggedInMember) && (
              <button onClick={() => setShowProfile(true)}
                style={{ width:"100%", background:"rgba(255,255,255,0.04)", border:`1px solid ${BORDER}`, borderRadius:12, padding:"10px 12px", cursor:"pointer", display:"flex", alignItems:"center", gap:10 }}>
                <Avatar bagger={loggedInBagger || loggedInMember} size={32} i={baggers.findIndex(b => b.name === (loggedInBagger || loggedInMember)?.name)} />
                <div style={{ textAlign:"left", flex:1, minWidth:0 }}>
                  <div style={{ fontSize:13, color:BILLS_WHITE, fontWeight:600, overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap" }}>{(loggedInBagger || loggedInMember)?.username || (loggedInBagger || loggedInMember)?.name}</div>
                  <div style={{ fontSize:10, color:"#475569" }}>Edit Profile</div>
                </div>
                <div style={{ fontSize:12, color:"#475569" }}>⚙️</div>
              </button>
            )}
          </div>
          {/* Desktop nav */}
          <nav style={{ display:"flex", flexDirection:"column", gap:4, flex:1 }}>
            {visibleNav.map(item => (
              <button key={item.id} onClick={() => setPage(item.id)}
                style={{ background: page === item.id ? "rgba(198,12,48,0.15)" : "transparent", border: page === item.id ? "1px solid rgba(198,12,48,0.4)" : "1px solid transparent", borderRadius:10, padding:"10px 14px", color: page === item.id ? "#ff6b6b" : "#64748b", fontFamily:"'DM Sans', sans-serif", fontSize:14, cursor:"pointer", textAlign:"left", display:"flex", alignItems:"center", gap:10 }}>
                {navIcon(item)} {navLabel(item)}
              </button>
            ))}
          </nav>
            <div style={{ background:"rgba(0,51,141,0.2)", border:`1px solid ${BORDER}`, borderRadius:10, padding:"12px 14px", marginBottom:12 }}>
            <div style={{ fontSize:10, color:BILLS_RED, letterSpacing:"0.1em", fontWeight:600, marginBottom:4 }}>{tierPool ? (tierSignature ? "SIGNATURE" : "MAJORS") : `${currentPool?.season || 2026} SEASON`}</div>
            <div style={{ fontSize:12, color:"#94a3b8" }}>{tierPool ? "Best finishes count" : `${weekNums.length} of 32 weeks complete`}</div>
            <div style={{ marginTop:8 }}>
              <PoolSwitcher pools={pools} current={currentPool} canCreate={canCreate} onSelect={selectPool} onStart={() => setShowStart(true)} />
            </div>
          </div>
          <button onClick={() => setJoinCode("enter")} style={{ background:"transparent", border:"none", color:"#64748b", fontSize:12, cursor:"pointer", fontFamily:"'DM Sans', sans-serif", textDecoration:"underline", marginBottom:8, textAlign:"left" }}>Join with a code</button>
          {canCreate && (
            <button onClick={() => setShowStart(true)} style={{ background:"transparent", border:"none", color:"#64748b", fontSize:12, cursor:"pointer", fontFamily:"'DM Sans', sans-serif", textDecoration:"underline", marginBottom:8, textAlign:"left" }}>＋ Start a pool</button>
          )}
          <div style={{ marginBottom: 8 }}>
            <HelpLink email={session?.user?.email || ""} poolName={currentPool?.name || ""} page={page} />
          </div>
          <button onClick={handleLogout} style={{ background:"transparent", border:`1px solid ${BORDER}`, borderRadius:10, padding:"9px 14px", color:"#475569", fontSize:13, cursor:"pointer", fontFamily:"'DM Sans', sans-serif" }}>Sign Out</button>
        </div>
      )}

      {/* ── MAIN CONTENT AREA ── */}
      <div style={{ marginLeft: m ? 0 : 210, padding: m ? `${(mobileHeaderHeight || 168) + demoOffset}px 16px 24px` : `${32 + demoOffset}px 36px` }}>

        {/* Page heading (desktop only) */}
        {!m && (
          <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", marginBottom:28, paddingBottom:20, borderBottom:`1px solid ${BORDER}` }}>
            <h1 style={{ fontFamily:"'Playfair Display', serif", fontSize:26, color:BILLS_WHITE, margin:0 }}>
              {navIcon(NAV.find(n => n.id === page) || {})} {navLabel(NAV.find(n => n.id === page) || { id: page, label: "" })}
            </h1>
            <div style={{ display:"flex", alignItems:"center", gap:8 }}>
              <PoolSwitcher pools={pools} current={currentPool} canCreate={canCreate} onSelect={selectPool} onStart={() => setShowStart(true)} />
              <button onClick={() => setJoinCode("enter")} style={{ background:"transparent", border:"none", color:"#64748b", fontSize:12, cursor:"pointer", textDecoration:"underline" }}>Join with a code</button>
              {canCreate && (
                <button onClick={() => setShowStart(true)} style={{ background:"transparent", border:"none", color:"#64748b", fontSize:12, cursor:"pointer", textDecoration:"underline" }}>＋ Start a pool</button>
              )}
              <div style={{ width:8, height:8, borderRadius:"50%", background:BILLS_RED }} />
              <span style={{ fontSize:12, color:"#64748b" }}>{tierPool ? "Tier pool" : "Season Active"}</span>
            </div>
          </div>
        )}

        {page === "dashboard" && (
          <Dashboard baggers={baggers} activeBaggers={activeBaggers} picks={picks} tournaments={seasonEvents} weekNums={weekNums} m={m} />
        )}

        {page === "thisweek" && (
          <ThisWeek tournaments={seasonEvents} field={field} picks={picks} m={m} />
        )}

        {page === "mypick" && (
          <MyPick tournaments={seasonEvents} field={field} picks={picks} baggers={baggers} loggedInBagger={loggedInBagger} currentPool={currentPool} supabase={supabase} fetchData={fetchData} m={m} />
        )}

        {page === "picks" && (
          <PicksByWeek tournaments={seasonEvents} picks={picks} baggers={baggers} m={m} />
        )}

        {page === "board" && (
          <Board baggers={baggers} posts={posts} setPosts={setPosts} currentBagger={currentBagger} loggedInBagger={loggedInBagger} currentPool={currentPool} supabase={supabase} m={m} />
        )}

        {page === "schedule" && (
          <Schedule tournaments={seasonEvents} picks={picks} golfEvents={golfEvents} m={m} />
        )}

        {page === "history" && (
          <PastSeasons currentPool={currentPool} loggedInBagger={loggedInBagger} supabase={supabase} m={m} />
        )}

        {page === "tier" && tierPool && (
          <TierPool
            supabase={supabase}
            pool={currentPool}
            me={loggedInBagger}
            members={baggers}
            canManage={managesPool}
            platformAdmin={!!myProfile?.is_platform_admin}
            m={m}
          />
        )}

        {page === "members" && (
          <Members baggers={baggers} picks={picks} uploadingAvatar={uploadingAvatar} uploadAvatar={uploadAvatar} setEmojiAvatar={setEmojiAvatar} m={m} />
        )}

        {page === "contest" && (
          <MookiesPool
            tournaments={tournaments} contestMembers={contestMembers} contestPicks={contestPicks} field={field}
            session={session} supabase={supabase} fetchData={fetchData} refreshLivePositions={refreshLivePositions} m={m}
          />
        )}

        {/* ══════════════════════════════════════════════
            ADMIN PICKS PAGE (Kyle only)
            Lets Kyle enter picks on behalf of any bagger
            for the current or upcoming tournament.
            Only visible when logged in as kjbialek@gmail.com.
        ══════════════════════════════════════════════ */}
        {page === "admin" && managesPool && (
          <div style={{ display:"flex", flexDirection:"column", gap:16 }}>

            <div style={{ background:"rgba(198,12,48,0.08)", border:"1px solid rgba(198,12,48,0.25)", borderRadius:14, padding:"14px 20px", display:"flex", alignItems:"center", gap:12 }}>
              <div style={{ fontSize:20 }}>🔧</div>
              <div>
                <div style={{ fontSize:13, color:BILLS_WHITE, fontWeight:600 }}>Admin Picks Entry</div>
                <div style={{ fontSize:11, color:"#64748b" }}>Enter or update picks on behalf of baggers. Only visible to you.</div>
              </div>
            </div>

            {(() => {
              // Find the active or upcoming tournament — same logic as My Pick page,
              // plus a fallback to any is_pool_event tournament in progress.
              const now = new Date();
              const activeTournament = tournaments.find(t => {
                if (!t.start_date || !t.end_date) return false;
                const s = new Date(t.start_date + 'T00:00:00');
                const e = tournamentEnd(t);
                return now >= s && now <= e;
              });
              const nextPickableTournament = tournaments.find(t => {
                if (!t.start_date || !t.pick_deadline) return false;
                const s        = new Date(t.start_date + 'T00:00:00');
                const deadline = new Date(t.pick_deadline);
                const monday   = new Date(s); monday.setDate(s.getDate() - 3); monday.setHours(11,0,0,0);
                return now >= monday && now < deadline;
              });
              const currentTournament = activeTournament || nextPickableTournament || tournaments.find(t => {
                const s = new Date(t.start_date + 'T00:00:00');
                const e = tournamentEnd(t);
                return now >= s && now <= e && t.is_pool_event !== false;
              });

              if (!currentTournament) return (
                <div style={{ background:"rgba(0,51,141,0.08)", border:`1px solid ${BORDER}`, borderRadius:14, padding:32, textAlign:"center", color:"#64748b" }}>
                  No active or upcoming tournament found.
                </div>
              );

              return (
                <AdminPicksPanel
                  tournament={currentTournament}
                  baggers={baggers}
                  picks={picks}
                  field={field}
                  currentPool={currentPool}
                  supabase={supabase}
                  onPickSaved={fetchData}
                  m={m}
                />
              );
            })()}
          </div>
        )}

        {/* ══════════════════════════════════════════════
            ADMIN CONTEST PAGE (Kyle only)
            Lets Kyle enter Mookie's Pool picks and
            tiebreakers on behalf of any contest member.
        ══════════════════════════════════════════════ */}
        {page === "admincontest" && !!myProfile?.is_platform_admin && (
          <div style={{ display:"flex", flexDirection:"column", gap:16 }}>

            <div style={{ background:"rgba(198,12,48,0.08)", border:"1px solid rgba(198,12,48,0.25)", borderRadius:14, padding:"14px 20px", display:"flex", alignItems:"center", gap:12 }}>
              <div style={{ fontSize:20 }}>🎲</div>
              <div>
                <div style={{ fontSize:13, color:BILLS_WHITE, fontWeight:600 }}>Admin — Mookie's Pool Entry</div>
                <div style={{ fontSize:11, color:"#64748b" }}>Enter picks and tiebreakers on behalf of contest members.</div>
              </div>
            </div>

            {(() => {
              const now = new Date();
              const activeTournament =
                tournaments.find(t => {
                  const s = new Date(t.start_date + 'T00:00:00');
                  const e = tournamentEnd(t);
                  return now >= s && now <= e;
                }) ||
                tournaments.find(t => {
                  if (!t.start_date || !t.pick_deadline) return false;
                  const s        = new Date(t.start_date + 'T00:00:00');
                  const deadline = new Date(t.pick_deadline);
                  const monday   = new Date(s); monday.setDate(s.getDate() - 3); monday.setHours(11,0,0,0);
                  return now >= monday && now < deadline;
                });

              if (!activeTournament) return (
                <div style={{ background:"rgba(0,51,141,0.08)", border:`1px solid ${BORDER}`, borderRadius:14, padding:32, textAlign:"center", color:"#64748b" }}>
                  No active or upcoming tournament found.
                </div>
              );

              return (
                <AdminContestPanel
                  tournament={activeTournament}
                  contestMembers={contestMembers}
                  contestPicks={contestPicks}
                  field={field}
                  supabase={supabase}
                  onSaved={fetchData}
                />
              );
            })()}
          </div>
        )}

        {/* ══════════════════════════════════════════════
            ADMIN MEMBERS PAGE (Kyle only)
            Manage baggers (main pool) and contest members.
            Toggle active/inactive, add new members.
        ══════════════════════════════════════════════ */}
        {page === "adminmembers" && managesPool && (
          <AdminMembersPanel
            baggers={roster}
            contestMembers={contestMembers}
            supabase={supabase}
            onSaved={fetchData}
            m={m}
            currentPool={currentPool}
            poolEvents={seasonEvents}
            onPoolPatch={patch => {
              setCurrentPool(prev => prev ? { ...prev, ...patch } : prev);
              setPools(list => list.map(pool => pool.id === currentPool?.id ? { ...pool, ...patch } : pool));
            }}
          />
        )}

        {showStart && (
          <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.7)", zIndex: 1000, display: "flex", alignItems: "center", justifyContent: "center", padding: 20 }}
            onClick={event => { if (event.target === event.currentTarget) setShowStart(false); }}>
            <div style={{ width: "100%", maxWidth: 420, background: "#071128", border: `1px solid ${BORDER}`, borderRadius: 20, padding: 28 }}>
              <CreatePoolWizard supabase={supabase} onCreated={(id) => { setShowStart(false); onPoolCreated(id); }} onCancel={() => setShowStart(false)} />
            </div>
          </div>
        )}

        {/* ── PROFILE MODAL ── */}
        {showProfile && (
          <ProfileModal
            loggedInBagger={loggedInBagger}
            loggedInMember={loggedInMember}
            baggers={baggers}
            supabase={supabase}
            fetchData={fetchData}
            onClose={() => setShowProfile(false)}
            uploadingAvatar={uploadingAvatar}
            setUploadingAvatar={setUploadingAvatar}
            uploadAvatar={uploadAvatar}
            setEmojiAvatar={setEmojiAvatar}
            setLoggedInMember={setLoggedInMember}
            setContestMembers={setContestMembers}
            onRemindersChange={enabled => {
              setMyProfile(prev => prev ? { ...prev, pick_reminders: enabled } : prev);
              setLoggedInBagger(prev => prev ? { ...prev, pick_reminders: enabled } : prev);
            }}
          />
        )}
      </div>
    </div>
  );
}
