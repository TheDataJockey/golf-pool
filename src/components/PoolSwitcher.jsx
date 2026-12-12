// Shown only when the signed-in person is in two or more pools.
// One tap opens the list, one tap switches.
import { useEffect, useRef, useState } from "react";
import { BORDER, BILLS_WHITE } from "../lib/constants.js";
import { showPoolSwitcher } from "../lib/pools.js";

export default function PoolSwitcher({ pools, current, canCreate, onSelect, onStart, fill = false }) {
  const [open, setOpen] = useState(false);
  const [alignRight, setAlignRight] = useState(true);
  const [openUp, setOpenUp] = useState(false);
  const box = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    function close(event) {
      if (!box.current?.contains(event.target)) setOpen(false);
    }
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);

  if (!showPoolSwitcher(pools)) return null;
  return (
    <div ref={box} style={{ position: "relative" }}>
      <button type="button" aria-label="Pool" aria-expanded={open} onClick={() => {
        const rect = box.current?.getBoundingClientRect();
        if (rect) {
          setAlignRight(rect.left > 260);
          setOpenUp(window.innerHeight - rect.bottom < 180);
        }
        setOpen(value => !value);
      }}
        style={{ background: "rgba(255,255,255,0.06)", border: `1px solid ${BORDER}`, borderRadius: 8, color: BILLS_WHITE, fontSize: 13, fontFamily: "'DM Sans', sans-serif", padding: "6px 10px", width: fill ? "100%" : "auto", maxWidth: fill ? "100%" : 160, minWidth: 0, boxSizing: "border-box", cursor: "pointer", textAlign: "left", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
        {current?.name || "Pool"} ▾
      </button>
      {open && (
        <div role="listbox" aria-label="Pools" style={{ position: "absolute", top: openUp ? "auto" : "calc(100% + 6px)", bottom: openUp ? "calc(100% + 6px)" : "auto", left: alignRight ? "auto" : 0, right: alignRight ? 0 : "auto", zIndex: 30, minWidth: 220, background: "#071128", border: `1px solid ${BORDER}`, borderRadius: 10, padding: 6, boxShadow: "0 12px 30px rgba(0,0,0,0.35)" }}>
          {pools.map(pool => (
            <button key={pool.slug} type="button" role="option" aria-selected={pool.slug === current?.slug}
              onClick={() => { setOpen(false); onSelect(pool); }}
              style={{ display: "block", width: "100%", textAlign: "left", background: pool.slug === current?.slug ? "rgba(198,12,48,0.18)" : "transparent", border: "none", borderRadius: 8, color: BILLS_WHITE, fontSize: 13, fontFamily: "'DM Sans', sans-serif", padding: "8px 10px", cursor: "pointer" }}>
              {pool.name}
            </button>
          ))}
          {canCreate && (
            <button type="button" onClick={() => { setOpen(false); onStart(); }}
              style={{ display: "block", width: "100%", textAlign: "left", background: "transparent", border: "none", borderTop: `1px solid ${BORDER}`, borderRadius: 0, color: "#93c5fd", fontSize: 13, fontFamily: "'DM Sans', sans-serif", padding: "8px 10px", cursor: "pointer", marginTop: 4 }}>
              ＋ Start a pool
            </button>
          )}
        </div>
      )}
    </div>
  );
}
