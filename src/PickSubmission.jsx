// ============================================================
// PickSubmission.jsx
// ------------------------------------------------------------
// A standalone page opened from an emailed link. It lets ONE bagger
// submit (or change) their weekly golfer pick. Anyone with the link
// can look at the field; saving the pick requires that bagger to be
// signed in (or the admin, who can enter a pick for them).
//
// It never touches App.jsx's data or state — see main.jsx for
// how the browser decides whether to show this page or the main
// App at all. This page fetches everything it needs on its own,
// straight from Supabase, using two pieces of info baked into
// the URL:
//   ?bagger=<bagger id>&week=<tournament week number>
//
// (Those two values are what "send-pick-request" — a Supabase
// Edge Function — puts into the emailed link for each bagger.)
// ============================================================
import { useState, useEffect } from "react";
import { supabase } from "./supabase.js";
import { BILLS_RED, BILLS_WHITE, BG, BORDER } from "./lib/constants.js";
import { DemoBanner, DemoSignIn } from "./demo/DemoChrome.jsx";
import { isCommissioner, normalizePool, selectCurrentPick, selectPoolPicks, slugFromUrl, upsertPick } from "./lib/pools.js";
import { publicErrorMessage } from "./lib/publicCopy.js";

export default function PickSubmission() {
  // Who's picking, and for which tournament — filled in by loadData below
  const [bagger, setBagger] = useState(null);
  const [tournament, setTournament] = useState(null);
  // The full list of golfers available to pick this week
  const [field, setField] = useState([]);
  // The golfer currently highlighted (not yet submitted)
  const [selectedGolfer, setSelectedGolfer] = useState("");
  // Golfer names (lowercased) this bagger has already used in prior weeks
  const [existingPicks, setExistingPicks] = useState([]);
  // This bagger's pick for the CURRENT week, if they already made one
  const [currentPick, setCurrentPick] = useState(null);
  // What the page is currently showing: "loading" | "error" | "locked" | "open" | "submitting" | "submitted"
  const [status, setStatus] = useState("loading");
  const [message, setMessage] = useState("");
  const [search, setSearch] = useState("");
  // Signed-in email, if any. Saving a pick requires this to be the
  // bagger on the link, or the admin.
  const [sessionEmail, setSessionEmail] = useState(null);
  const [myProfile, setMyProfile] = useState(null);
  const [pool, setPool] = useState(null);
  const [authEmail, setAuthEmail] = useState("");
  const [authPassword, setAuthPassword] = useState("");
  const [authError, setAuthError] = useState("");

  // Loads everything this page needs: the tournament, the bagger,
  // this week's field, and the bagger's pick history — then decides
  // whether picking should be open or locked.
  async function loadData(baggerId, weekNum, poolSlug) {
    try {
      if (!baggerId || !weekNum || !poolSlug) { setStatus("error"); return; }

      const { data: t, error: tErr } = await supabase
        .from("tournaments")
        .select("*")
        .eq("week_number", weekNum)
        .single();
      if (tErr || !t) { setStatus("error"); return; }

      const { data: sessionData } = await supabase.auth.getSession();
      const signedIn = !!sessionData.session?.user?.email;
      // The link is often opened before sign-in. Membership can only be
      // checked after that, so a signed-out visitor still sees the week.
      if (!signedIn) {
        setTournament(t);
        setBagger({ id: baggerId, name: "" });
        setPool(null);
        setMyProfile(null);
        const { data: f } = await supabase.from("weekly_field").select("*").order("owgr_rank", { ascending: true, nullsFirst: false });
        setField(f || []);
        const closed = t.picks_locked || (t.pick_deadline && new Date() > new Date(t.pick_deadline));
        setStatus(closed ? "locked" : "open");
        return;
      }

      await supabase.rpc("claim_profile", { p_name: null });
      const { data: profileRows } = await supabase.from("my_profile").select("*");
      const me = Array.isArray(profileRows) ? profileRows[0] : profileRows;
      setMyProfile(me || null);

      const { data: poolRows } = await supabase.from("v_my_pools").select("*");
      let found = (poolRows || []).map(normalizePool).find(row => row.slug === poolSlug);
      if (!found && me?.is_platform_admin && poolSlug) {
        const { data: extra } = await supabase.from("pools").select("id, name, slug, season, status").eq("slug", poolSlug).single();
        if (extra) found = normalizePool({ ...extra, pool_id: extra.id, pool_status: extra.status, role: "commissioner", membership_status: "active" });
      }
      if (!found) { setStatus("outsider"); return; }
      const activeHere = found.membership_status === "active" || isCommissioner(found) || !!me?.is_platform_admin;
      if (!activeHere) { setStatus("outsider"); return; }
      setPool(found);

      const { data: events } = await supabase.from("v_pool_events").select("*").eq("pool_id", found.id).eq("week_number", Number(weekNum));
      const view = (events || [])[0];
      const merged = {
        ...t,
        counts: view ? view.counts !== false : t.is_pool_event !== false,
        pick_deadline: view?.pick_deadline ?? t.pick_deadline,
        picks_locked: view ? !!view.locked : !!t.picks_locked,
        is_open: view ? view.is_open : null,
      };
      setTournament(merged);

      const { data: b, error: bErr } = await supabase
        .from("profiles_safe")
        .select("id, name, email")
        .eq("id", baggerId)
        .single();

      if (bErr || !b) { setStatus("error"); return; }
      setBagger(b);

      const [{ data: f }, { data: p }, { data: cp }] = await Promise.all([
        supabase.from("weekly_field").select("*").order("owgr_rank", { ascending: true, nullsFirst: false }),
        selectPoolPicks(supabase, found.id, baggerId),
        selectCurrentPick(supabase, found.id, baggerId, t.id),
      ]);

      setField(f || []);
      setExistingPicks(p?.map(pick => pick.golfer_name.toLowerCase()) || []);
      if (cp?.[0]) setCurrentPick(cp[0]);

      const open = typeof merged.is_open === "boolean"
        ? merged.is_open
        : !(merged.picks_locked || (merged.pick_deadline && new Date() > new Date(merged.pick_deadline)));
      setStatus(open ? "open" : "locked");

    } catch (err) {
      console.error("loadData error:", err);
      setStatus("error");
    }
  }

  // useEffect runs code after the page first renders — here, it's
  // used to read the "?bagger=...&week=..." values out of the URL
  // and kick off loadData() exactly once when the page opens (the
  // empty `[]` at the end means "only run this once, not on every
  // re-render").
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const baggerId = params.get("bagger");
    const weekNum = params.get("week");
    const poolSlug = slugFromUrl(window.location.search);
    async function start() {
      const { data } = await supabase.auth.getSession();
      setSessionEmail(data.session?.user?.email?.toLowerCase() || null);
      if (baggerId && weekNum && poolSlug) await loadData(baggerId, weekNum, poolSlug);
      else setStatus("error");
    }
    start();
  }, []);

  const isAdmin = !!myProfile?.is_platform_admin || isCommissioner(pool);
  const isOwnBagger = !!(sessionEmail && bagger?.email && sessionEmail === bagger.email.toLowerCase());
  const canSubmit = isAdmin || isOwnBagger;

  async function handleLogin(e) {
    e.preventDefault();
    setAuthError("");
    const { data, error } = await supabase.auth.signInWithPassword({
      email: authEmail,
      password: authPassword,
    });
    if (error) {
      setAuthError(publicErrorMessage(error.message, "Couldn't sign in. Please try again."));
      return;
    }
    setSessionEmail(data.user?.email?.toLowerCase() || null);
    const params = new URLSearchParams(window.location.search);
    await loadData(params.get("bagger"), params.get("week"), slugFromUrl(window.location.search));
  }

  // Saves the selected golfer as this bagger's pick for this
  // tournament. `upsert` with `onConflict` means: create a new pick
  // row, but if one already exists for this bagger+tournament,
  // overwrite it instead of making a duplicate — this is what lets
  // someone change their mind before the deadline.
  async function submitPick() {
    if (!selectedGolfer || !bagger || !tournament || !canSubmit) return;
    setStatus("submitting");

    const { error } = await upsertPick(supabase, pool.id, {
      bagger_id: bagger.id,
      tournament_id: tournament.id,
      golfer_name: selectedGolfer,
      earnings: 0,
    });

    if (error) {
      setMessage("Something went wrong. Please try again.");
      setStatus("open");
    } else {
      setStatus("submitted");
      setMessage(`Your pick of ${selectedGolfer} has been saved! Good luck! 🏌️`);
    }
  }

  // The golfer list shown to pick from: matches the search box text,
  // and excludes any golfer already used in a prior week this season.
  const filteredField = field.filter(p =>
    p.player_name.toLowerCase().includes(search.toLowerCase()) &&
    !existingPicks.includes(p.player_name.toLowerCase())
  );

  const deadline = tournament?.pick_deadline ? new Date(tournament.pick_deadline) : null;
  const timeLeft = deadline ? deadline - new Date() : null;
  const hoursLeft = timeLeft ? Math.floor(timeLeft / (1000 * 60 * 60)) : null;

  // Each `status` value gets its own full-page view below — these
  // early `return`s mean once one matches, none of the code after
  // it runs for this render.
  if (status === "loading") return (
    <div style={{ minHeight: "100vh", background: BG, display: "flex", alignItems: "center", justifyContent: "center", color: "#64748b", fontFamily: "'DM Sans', sans-serif" }}>
      <DemoBanner />
      Loading...
    </div>
  );

  if (status === "outsider") return (
    <div style={{ minHeight: "100vh", background: BG, display: "flex", alignItems: "center", justifyContent: "center", flexDirection: "column", gap: 16, padding: 24 }}>
      <DemoBanner />
      <div style={{ color: BILLS_WHITE, fontSize: 16, fontFamily: "'DM Sans', sans-serif" }}>You're not in this pool</div>
      <a href="/" style={{ color: "#94a3b8", fontSize: 14 }}>Back to the app</a>
    </div>
  );

  if (status === "error") return (
    <div style={{ minHeight: "100vh", background: BG, display: "flex", alignItems: "center", justifyContent: "center", flexDirection: "column", gap: 16, padding: 24 }}>
      <DemoBanner />
      <link href="https://fonts.googleapis.com/css2?family=Playfair+Display:wght@600;700&family=DM+Sans:wght@400;500;600&display=swap" rel="stylesheet" />
      <img src="/Baggers_Logo.png" alt="Baggers Golf Pool" style={{ width: 140 }} />
      <div style={{ color: "#f87171", fontSize: 14, fontFamily: "'DM Sans', sans-serif" }}>Invalid link. Please use the link from your email.</div>
    </div>
  );
  return (
    <div style={{ minHeight: "100vh", background: BG, color: BILLS_WHITE, fontFamily: "'DM Sans', sans-serif", padding: import.meta.env.VITE_DEMO_MODE === "true" ? "66px 20px 32px" : "32px 20px" }}>
      <DemoBanner />
      <link href="https://fonts.googleapis.com/css2?family=Playfair+Display:wght@600;700&family=DM+Sans:wght@400;500;600&family=DM+Mono:wght@400&display=swap" rel="stylesheet" />
      <div style={{ maxWidth: 520, margin: "0 auto" }}>

        <div style={{ textAlign: "center", marginBottom: 28 }}>
          <img src="/Baggers_Logo.png" alt="Baggers Golf Pool" style={{ width: 120, marginBottom: 16 }} />
          <div style={{ fontFamily: "'Playfair Display', serif", fontSize: 24, color: BILLS_WHITE, marginBottom: 4 }}>Week {tournament?.week_number} Pick</div>
          <div style={{ fontSize: 14, color: "#64748b" }}>{tournament?.name}</div>
          <div style={{ fontSize: 12, color: "#475569", marginTop: 4 }}>{tournament?.course}</div>
        </div>

        <div style={{ background: "rgba(0,51,141,0.12)", border: `1px solid ${BORDER}`, borderRadius: 14, padding: "16px 20px", marginBottom: 20, display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <div>
            <div style={{ fontSize: 12, color: "#64748b", marginBottom: 4 }}>Submitting as</div>
            <div style={{ fontSize: 18, color: BILLS_WHITE, fontWeight: 700, fontFamily: "'Playfair Display', serif" }}>{bagger?.name || "Sign in to submit"}</div>
          </div>
          <div style={{ textAlign: "right" }}>
            <div style={{ fontSize: 11, color: "#64748b", marginBottom: 4 }}>Deadline</div>
            <div style={{ fontFamily: "'DM Mono', monospace", fontSize: 12, color: hoursLeft && hoursLeft < 24 ? BILLS_RED : "#94a3b8" }}>
              {deadline ? deadline.toLocaleDateString("en-US", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }) : "TBD"}
            </div>
            {hoursLeft && hoursLeft > 0 && hoursLeft < 48 && (
              <div style={{ fontSize: 11, color: BILLS_RED, marginTop: 2 }}>{hoursLeft}h remaining</div>
            )}
          </div>
        </div>

        {existingPicks.length > 0 && (
          <div style={{ background: "rgba(0,51,141,0.08)", border: `1px solid ${BORDER}`, borderRadius: 12, padding: "12px 16px", marginBottom: 16 }}>
            <div style={{ fontSize: 11, color: "#64748b", marginBottom: 8, letterSpacing: "0.08em" }}>ALREADY USED THIS SEASON</div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
              {existingPicks.map(pick => (
                <span key={pick} style={{ fontSize: 12, color: "#475569", background: "rgba(255,255,255,0.05)", borderRadius: 20, padding: "3px 10px", textDecoration: "line-through" }}>{pick}</span>
              ))}
            </div>
          </div>
        )}

        {currentPick && status !== "submitted" && (
          <div style={{ background: "rgba(34,197,94,0.08)", border: "1px solid rgba(34,197,94,0.25)", borderRadius: 12, padding: "12px 16px", marginBottom: 16 }}>
            <div style={{ fontSize: 11, color: "#22c55e", marginBottom: 4 }}>YOUR CURRENT PICK</div>
            <div style={{ fontSize: 15, color: BILLS_WHITE, fontWeight: 600 }}>{currentPick.golfer_name}</div>
            <div style={{ fontSize: 12, color: "#64748b", marginTop: 2 }}>You can change this until the deadline</div>
          </div>
        )}

        {status === "locked" && (
          <div style={{ background: "rgba(198,12,48,0.08)", border: "1px solid rgba(198,12,48,0.25)", borderRadius: 14, padding: 24, textAlign: "center" }}>
            <div style={{ fontSize: 32, marginBottom: 12 }}>🔒</div>
            <div style={{ fontFamily: "'Playfair Display', serif", fontSize: 18, color: BILLS_WHITE, marginBottom: 8 }}>Picks are locked</div>
            <div style={{ fontSize: 13, color: "#64748b" }}>The deadline has passed for Week {tournament?.week_number}.</div>
            {currentPick && <div style={{ fontSize: 14, color: "#94a3b8", marginTop: 12 }}>Your pick: <strong style={{ color: BILLS_WHITE }}>{currentPick.golfer_name}</strong></div>}
          </div>
        )}

        {status === "submitted" && (
          <div style={{ background: "rgba(34,197,94,0.08)", border: "1px solid rgba(34,197,94,0.25)", borderRadius: 14, padding: 24, textAlign: "center" }}>
            <div style={{ fontSize: 40, marginBottom: 12 }}>⛳</div>
            <div style={{ fontFamily: "'Playfair Display', serif", fontSize: 20, color: BILLS_WHITE, marginBottom: 8 }}>Pick Submitted!</div>
            <div style={{ fontSize: 14, color: "#94a3b8" }}>{message}</div>
            <a href="https://baggersgolf.com" style={{ display: "inline-block", marginTop: 20, background: BILLS_RED, color: BILLS_WHITE, padding: "10px 24px", borderRadius: 10, textDecoration: "none", fontSize: 14, fontWeight: 600 }}>View Leaderboard →</a>
          </div>
        )}

        {status === "open" && (
          <div style={{ background: "rgba(0,51,141,0.08)", border: `1px solid ${BORDER}`, borderRadius: 16, padding: 20 }}>
            <div style={{ fontFamily: "'Playfair Display', serif", fontSize: 16, color: BILLS_WHITE, marginBottom: 16 }}>Select Your Golfer</div>
            <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search golfers..."
              style={{ width: "100%", background: "rgba(255,255,255,0.06)", border: `1px solid ${BORDER}`, borderRadius: 10, padding: "10px 14px", color: BILLS_WHITE, fontSize: 14, fontFamily: "'DM Sans', sans-serif", outline: "none", marginBottom: 12, boxSizing: "border-box" }} />
            <div style={{ display: "flex", gap: 16, marginBottom: 16, flexWrap: "wrap" }}>
              <div style={{ fontSize: 12, color: "#64748b" }}>💰 Purse: <span style={{ color: "#4a90d9" }}>${(tournament?.purse/1000000).toFixed(1)}M</span></div>
              <div style={{ fontSize: 12, color: "#64748b" }}>👥 Field: <span style={{ color: "#94a3b8" }}>{field.length} players</span></div>
              <div style={{ fontSize: 12, color: "#64748b" }}>🚫 Used: <span style={{ color: "#94a3b8" }}>{existingPicks.length} golfers</span></div>
            </div>
            <div style={{ maxHeight: 320, overflowY: "auto", border: `1px solid ${BORDER}`, borderRadius: 10, marginBottom: 16 }}>
              {filteredField.length === 0 ? (
                <div style={{ padding: 20, textAlign: "center", color: "#475569", fontSize: 13 }}>No golfers found</div>
              ) : (
                filteredField.map((player, i) => (
                  <div key={player.id} onClick={() => setSelectedGolfer(player.player_name)}
                    style={{ display: "flex", alignItems: "center", padding: "10px 14px", borderBottom: `1px solid rgba(0,51,141,0.1)`, cursor: "pointer", background: selectedGolfer === player.player_name ? "rgba(198,12,48,0.15)" : i % 2 === 0 ? "rgba(255,255,255,0.01)" : "transparent", borderLeft: selectedGolfer === player.player_name ? `3px solid ${BILLS_RED}` : "3px solid transparent" }}>
                    <div style={{ width: 40, fontFamily: "'DM Mono', monospace", fontSize: 11, color: player.owgr_rank <= 10 ? BILLS_RED : player.owgr_rank <= 50 ? "#4a90d9" : "#475569" }}>
                      {player.owgr_rank ? `#${player.owgr_rank}` : "—"}
                    </div>
                    <div style={{ flex: 1, fontSize: 13, color: selectedGolfer === player.player_name ? BILLS_WHITE : "#94a3b8", fontWeight: selectedGolfer === player.player_name ? 600 : 400 }}>
                      {player.player_name}
                    </div>
                    {selectedGolfer === player.player_name && <div style={{ fontSize: 16 }}>✅</div>}
                  </div>
                ))
              )}
            </div>
            {selectedGolfer && (
              <div style={{ background: "rgba(198,12,48,0.08)", border: "1px solid rgba(198,12,48,0.2)", borderRadius: 10, padding: "12px 16px", marginBottom: 16, display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <div>
                  <div style={{ fontSize: 11, color: BILLS_RED, marginBottom: 2 }}>YOUR PICK</div>
                  <div style={{ fontSize: 16, color: BILLS_WHITE, fontWeight: 700 }}>{selectedGolfer}</div>
                </div>
                <button onClick={() => setSelectedGolfer("")} style={{ background: "transparent", border: "none", color: "#475569", cursor: "pointer", fontSize: 18 }}>✕</button>
              </div>
            )}
            {canSubmit ? (
              <button onClick={submitPick} disabled={!selectedGolfer}
                style={{ width: "100%", background: selectedGolfer ? BILLS_RED : "rgba(255,255,255,0.06)", border: "none", borderRadius: 12, padding: "14px", color: selectedGolfer ? BILLS_WHITE : "#475569", fontFamily: "'DM Sans', sans-serif", fontSize: 15, fontWeight: 700, cursor: selectedGolfer ? "pointer" : "default", letterSpacing: "0.04em" }}>
                {selectedGolfer ? `Submit ${selectedGolfer} →` : "Select a golfer first"}
              </button>
            ) : import.meta.env.VITE_DEMO_MODE === "true" ? (
              <DemoSignIn
                authError={authError}
                onEnter={async (nextEmail) => {
                  setAuthError("");
                  const { data, error } = await supabase.auth.signInWithPassword({ email: nextEmail, password: "demo" });
                  if (error) { setAuthError(publicErrorMessage(error.message, "Couldn't sign in. Please try again.")); return; }
                  setSessionEmail(data.user?.email?.toLowerCase() || null);
                  const params = new URLSearchParams(window.location.search);
                  await loadData(params.get("bagger"), params.get("week"), slugFromUrl(window.location.search));
                }}
              />
            ) : (
              <form onSubmit={handleLogin} style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                <div style={{ fontSize: 13, color: "#94a3b8" }}>
                  {sessionEmail
                    ? `You're signed in as ${sessionEmail}. Sign in as ${bagger?.name || "this bagger"} to save this pick.`
                    : `Sign in as ${bagger?.name || "this bagger"} to save this pick.`}
                </div>
                {authError && <div style={{ fontSize: 13, color: "#f87171" }}>{authError}</div>}
                <input value={authEmail} onChange={e => setAuthEmail(e.target.value)} placeholder="Email" type="email" required
                  style={{ width: "100%", background: "rgba(255,255,255,0.06)", border: `1px solid ${BORDER}`, borderRadius: 10, padding: "10px 14px", color: BILLS_WHITE, fontSize: 14, fontFamily: "'DM Sans', sans-serif", outline: "none", boxSizing: "border-box" }} />
                <input value={authPassword} onChange={e => setAuthPassword(e.target.value)} placeholder="Password" type="password" required
                  style={{ width: "100%", background: "rgba(255,255,255,0.06)", border: `1px solid ${BORDER}`, borderRadius: 10, padding: "10px 14px", color: BILLS_WHITE, fontSize: 14, fontFamily: "'DM Sans', sans-serif", outline: "none", boxSizing: "border-box" }} />
                <button type="submit"
                  style={{ width: "100%", background: BILLS_RED, border: "none", borderRadius: 12, padding: "14px", color: BILLS_WHITE, fontFamily: "'DM Sans', sans-serif", fontSize: 15, fontWeight: 700, cursor: "pointer" }}>
                  Sign in to submit
                </button>
              </form>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
