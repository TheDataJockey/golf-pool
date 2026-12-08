// One dropdown. Shown only when the signed-in person is in two
// or more pools. One tap opens it, one tap switches.
import { BORDER, BILLS_WHITE } from "../lib/constants.js";
import { showPoolSwitcher } from "../lib/pools.js";

export default function PoolSwitcher({ pools, current, canCreate, onSelect, onStart }) {
  if (!showPoolSwitcher(pools)) return null;
  return (
    <select
      aria-label="Pool"
      value={current?.slug || ""}
      onChange={event => {
        if (event.target.value === "__start__") {
          onStart();
          return;
        }
        const next = pools.find(pool => pool.slug === event.target.value);
        if (next) onSelect(next);
      }}
      style={{
        background: "rgba(255,255,255,0.06)",
        border: `1px solid ${BORDER}`,
        borderRadius: 8,
        color: BILLS_WHITE,
        fontSize: 13,
        fontFamily: "'DM Sans', sans-serif",
        padding: "6px 10px",
        maxWidth: 220,
      }}
    >
      {pools.map(pool => (
        <option key={pool.slug} value={pool.slug}>{pool.name}</option>
      ))}
      {canCreate && <option value="__start__">＋ Start a pool</option>}
    </select>
  );
}
