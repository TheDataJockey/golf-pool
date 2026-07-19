// ============================================================
// constants.js
// ------------------------------------------------------------
// Shared values used all over the app: brand colors, the list
// of navigation tabs, and a couple of static lookup tables.
// Keeping these in one file means changing a color or adding a
// nav tab only has to happen in ONE place instead of being
// copy-pasted into every component that needs it.
//
// "export const" makes a value available to other files —
// any file can write `import { BILLS_RED } from "./constants.js"`
// to use it.
// ============================================================

// ── Brand colors (Buffalo Bills palette) ──────────────────
// The whole app is styled with plain inline `style={{ ... }}`
// objects (no CSS framework) built from these color constants,
// so changing a color here changes it everywhere it's used.
export const BILLS_BLUE  = "#00338D";
export const BILLS_RED   = "#C60C30";
export const BILLS_WHITE = "#FFFFFF";
export const BG          = "#040d1f";   // page background
export const BG2         = "#071128";   // sidebar / card background
export const BORDER      = "rgba(0,51,141,0.25)";

// Per-bagger color rotation used in charts and avatars — each
// bagger gets a color from this list based on their position in
// the array (using `COLORS[i % COLORS.length]`, which cycles
// back to the start once you run out of colors).
export const COLORS = ["#C60C30","#00338D","#E8193C","#1A4FAD","#FF6B81","#4A7FD4","#FFFFFF"];

// ── Static map: tournament name → 2025 previous winner ────
// Used on the Schedule tab. "TBD" for tournaments not yet played.
// This has to be updated by hand each time a tournament finishes
// (there's no live "who won" data source wired up for this list).
export const PREVIOUS_WINNERS = {
  'WM Phoenix Open': 'Chris Gotterup',
  'AT&T Pebble Beach Pro-Am': 'Collin Morikawa',
  'Cognizant Classic': 'Nico Echavarria',
  'Arnold Palmer Invitational pres. by Mastercard': 'Akshay Bhatia',
  'THE PLAYERS Championship': 'Cameron Young',
  'Valspar Championship': 'Matt Fitzpatrick',
  "Texas Children's Houston Open": 'Gary Woodland',
  'Valero Texas Open': 'J.J. Spaun',
  'Masters Tournament': 'TBD',
  'RBC Heritage': 'TBD',
  'Zurich Classic of New Orleans': 'TBD',
  'Cadillac Championship': 'TBD',
  'Truist Championship': 'TBD',
  'ONEflight Myrtle Beach Classic': 'TBD',
  'PGA Championship': 'TBD',
  'THE CJ CUP Byron Nelson': 'TBD',
  'Charles Schwab Challenge': 'TBD',
  'the Memorial Tournament pres. by Workday': 'TBD',
  'RBC Canadian Open': 'TBD',
  'U.S. Open': 'TBD',
  'Travelers Championship': 'TBD',
  'John Deere Classic': 'TBD',
  'Genesis Scottish Open': 'TBD',
  'ISCO Championship': 'TBD',
  'The Open': 'TBD',
  'Corales Puntacana Championship': 'TBD',
  '3M Open': 'TBD',
  'Rocket Classic': 'TBD',
  'Wyndham Championship': 'TBD',
  'FedEx St. Jude Championship': 'TBD',
  'BMW Championship': 'TBD',
  'TOUR Championship': 'TBD',
};

// Emoji options shown in the avatar picker (Members tab + Profile modal)
export const PRESET_AVATARS = [
  "🏌️","🦬","⛳","🏆","🦅","💪","🎯","🔥","😎","🤠",
  "👑","💰","🎱","🦁","🐯","🦊","🐻","🤑","😤","🏅"
];

// ── Navigation items ───────────────────────────────────────
// This one array drives the whole nav sidebar/header AND which
// page component renders for a given `page` value in App.jsx —
// adding a new tab starts here.
//   id       — matches the `page` state value that shows this tab
//   pools    — which pool types can see this tab:
//                "main"    = Baggers golf pool members
//                "contest" = Mookie's Pool (contest_members) only
//   adminOnly — if true, only visible when logged in as ADMIN_EMAIL (below)
export const NAV = [
  { id: "dashboard", label: "Dashboard",     icon: "📊", pools: ["main"] },
  { id: "thisweek",  label: "This Week",      icon: "⛳", pools: ["main"] },
  { id: "mypick",    label: "My Pick",        icon: "🎯", pools: ["main"] },
  { id: "picks",     label: "Picks by Week",  icon: "🏌️", pools: ["main"] },
  { id: "board",     label: "Board",          icon: "📌", pools: ["main","contest"] },
  { id: "schedule",  label: "Schedule",       icon: "📅", pools: ["main","contest"] },
  { id: "members",   label: "Members",        icon: "👥", pools: ["main"] },
  { id: "contest",   label: "Mookie's Pool",  icon: "🏆", pools: ["main","contest"] },
  { id: "admin",        label: "Admin Picks",    icon: "🔧", pools: ["main"], adminOnly: true },
  { id: "admincontest", label: "Admin Contest",  icon: "🎲", pools: ["main"], adminOnly: true },
  { id: "adminmembers", label: "Admin Members", icon: "👤", pools: ["main"], adminOnly: true },
];

// Kyle's email — the only account that can see the 3 admin tabs.
// This is a FRONT-END-ONLY check (it just hides the tabs in the
// browser). Supabase's own Row Level Security rules are the real
// security boundary that stops other accounts from writing admin
// data even if they somehow got to an admin screen.
export const ADMIN_EMAIL = "kjbialek@gmail.com";
