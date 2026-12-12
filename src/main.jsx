// ============================================================
// main.jsx
// ------------------------------------------------------------
// The very first file that runs when the site loads. Its only
// job is to decide which screen to show, based on the exact path:
//
//   /pick or /pick/          -> PickSubmission (the emailed link)
//   /reminders/off           -> turn off pick reminders, no login
//   /join/<code>             -> App, and the code is kept so it
//                                survives the sign-in screen
//   anything else            -> App
//
// A slug that merely contains the letters "pick" stays in the app.
//
// These two screens don't share any state — PickSubmission
// fetches its own data straight from Supabase (see that file).
// ============================================================
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import { installDemoRuntime } from './demo/runtime.js'
import { resolveRoute, storeJoinCode } from './lib/route.js'
import App from './App.jsx'
import PickSubmission from './PickSubmission.jsx'
import RemindersOff from './components/RemindersOff.jsx'

// Demo builds freeze the clock and refuse live-service requests
// before any screen renders. A normal build skips this entirely.
if (import.meta.env.VITE_DEMO_MODE === "true") {
  installDemoRuntime();
}

// Exact paths only. "/my-pickle" and "/join/pickens" stay in the app.
const route = resolveRoute(window.location.pathname, window.location.hash)
if (route.kind === "join") storeJoinCode(route.code, { auto: route.fromSignup })

// StrictMode is a React development helper — it doesn't render
// anything itself, it just makes React double-check your
// components for common mistakes while you're developing. It has
// no effect on the production build users actually see.
createRoot(document.getElementById('root')).render(
  <StrictMode>
    {route.kind === "pick" ? <PickSubmission /> : route.kind === "reminders" ? <RemindersOff /> : <App />}
  </StrictMode>
)
