// ============================================================
// main.jsx
// ------------------------------------------------------------
// The very first file that runs when the site loads. Its only
// job is to decide which of the app's TWO top-level screens to
// show, based on the page's URL:
//
//   .../?bagger=123&week=5   -> PickSubmission (an emailed link
//                                for one bagger to submit a pick;
//                                saving it requires that bagger
//                                to be signed in)
//   anything else            -> App (the full site: dashboard,
//                                admin tabs, everything else)
//
// These two screens don't share any state — PickSubmission
// fetches its own data straight from Supabase (see that file).
// ============================================================
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import { installDemoRuntime } from './demo/runtime.js'
import App from './App.jsx'
import PickSubmission from './PickSubmission.jsx'

// Demo builds freeze the clock and refuse live-service requests
// before any screen renders. A normal build skips this entirely.
if (import.meta.env.VITE_DEMO_MODE === "true") {
  installDemoRuntime();
}

// window.location.pathname is the part of the URL after the
// domain (e.g. "/pick" in "https://baggersgolf.com/pick").
const path = window.location.pathname

// StrictMode is a React development helper — it doesn't render
// anything itself, it just makes React double-check your
// components for common mistakes while you're developing. It has
// no effect on the production build users actually see.
createRoot(document.getElementById('root')).render(
  <StrictMode>
    {path.includes('pick') ? <PickSubmission /> : <App />}
  </StrictMode>
)
