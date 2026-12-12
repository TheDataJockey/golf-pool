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
//   adminOnly — commissioner of the current pool, or the platform admin
//   platformOnly — platform admin only (Mookie's Pool admin stays on hold)
export const NAV = [
  { id: "dashboard", label: "Dashboard",     icon: "📊", pools: ["main"] },
  { id: "thisweek",  label: "This Week",      icon: "⛳", pools: ["main"] },
  { id: "mypick",    label: "My Pick",        icon: "🎯", pools: ["main"] },
  { id: "picks",     label: "Picks by Week",  icon: "🏌️", pools: ["main"] },
  { id: "tier",      label: "Majors",         icon: "🥇", pools: ["tier"] },
  { id: "board",     label: "Board",          icon: "📌", pools: ["main","contest","tier"] },
  { id: "schedule",  label: "Schedule",       icon: "📅", pools: ["main","contest"] },
  { id: "history",   label: "Past seasons",   icon: "📜", pools: ["main"] },
  { id: "members",   label: "Members",        icon: "👥", pools: ["main","tier"] },
  { id: "contest",   label: "Mookie's Pool",  icon: "🏆", pools: ["main","contest"] },
  { id: "admin",        label: "Admin Picks",    icon: "🔧", pools: ["main"], adminOnly: true },
  { id: "admincontest", label: "Admin Contest",  icon: "🎲", pools: ["main"], adminOnly: true, platformOnly: true },
  { id: "adminmembers", label: "Admin Members", icon: "👤", pools: ["main","tier"], adminOnly: true },
];
