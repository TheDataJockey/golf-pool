// ============================================================
// Avatar.jsx
// ------------------------------------------------------------
// Renders one circular avatar bubble. Used all over the app
// (Members tab, leaderboard rows, admin panels, bulletin board
// posts) anywhere we show who a bagger is.
//
// A bagger's avatar can be one of three things, checked in order:
//   1. A photo — bagger.avatar_url is a real image link (starts with "http")
//   2. An emoji — bagger.avatar_url is one of the PRESET_AVATARS emoji characters
//   3. A fallback initial — just the first letter of their name, if they
//      haven't picked either of the above
// ============================================================
import { COLORS } from "../lib/constants.js";

// Props:
//   bagger — the bagger (or contest member) object to show an avatar for
//   size   — diameter in pixels (defaults to 40)
//   i      — the bagger's position in whatever list is rendering them,
//            used to pick a color from COLORS so avatars in a list cycle
//            through different colors instead of all looking the same
export default function Avatar({ bagger, size = 40, i = 0 }) {
  // The `?.` here is "optional chaining" — it means "read
  // avatar_url off of bagger, but if bagger itself is null or
  // undefined, don't crash, just give me undefined instead."
  // http(s) covers stored photos. data: and blob: cover a photo the
  // demo keeps in memory for the current page load.
  const isPhoto = bagger?.avatar_url && (
    bagger.avatar_url.startsWith("http") ||
    bagger.avatar_url.startsWith("data:") ||
    bagger.avatar_url.startsWith("blob:")
  );
  const isEmoji = bagger?.avatar_url && !isPhoto;

  return (
    <div style={{
      width: size, height: size, borderRadius: "50%",
      background: `${COLORS[i % COLORS.length]}22`,
      border: `2px solid ${COLORS[i % COLORS.length]}66`,
      display: "flex", alignItems: "center", justifyContent: "center",
      overflow: "hidden", flexShrink: 0
    }}>
      {isPhoto
        ? <img src={bagger.avatar_url} alt={bagger.name} style={{ width: "100%", height: "100%", objectFit: "cover" }} />
        : isEmoji
          ? <span style={{ fontSize: size * 0.5 }}>{bagger.avatar_url}</span>
          : <span style={{ fontFamily: "'Playfair Display', serif", fontSize: size * 0.45, color: COLORS[i % COLORS.length], fontWeight: 700 }}>{bagger?.name?.[0]}</span>
      }
    </div>
  );
}
