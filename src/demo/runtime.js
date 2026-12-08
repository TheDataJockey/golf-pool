// ============================================================
// runtime.js
// ------------------------------------------------------------
// Installed once, before the app renders, and only when the
// demo build flag is on. Freezes the clock on the sample week
// and blocks calls to the live services.
// ============================================================

import { DEMO_NOW } from "./identity.js";
import { installDemoFetchGuard } from "./networkGuard.js";

export function installDemoClock(iso = DEMO_NOW) {
  const RealDate = Date;
  const frozen = new RealDate(iso).getTime();

  function DemoDate(...args) {
    if (!new.target) return new RealDate(frozen).toString();
    if (args.length === 0) return new RealDate(frozen);
    return new RealDate(...args);
  }

  DemoDate.now = () => frozen;
  DemoDate.parse = RealDate.parse.bind(RealDate);
  DemoDate.UTC = RealDate.UTC.bind(RealDate);
  DemoDate.prototype = RealDate.prototype;
  globalThis.Date = DemoDate;
}

export function installDemoRuntime() {
  installDemoClock(DEMO_NOW);
  installDemoFetchGuard();
  if (typeof document !== "undefined") {
    document.title = "Baggers Golf Pool (Demo)";
  }
}
