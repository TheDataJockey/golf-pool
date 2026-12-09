import { helpMailto } from "../lib/help.js";

const base = {
  background: "transparent",
  border: "none",
  color: "#64748b",
  fontSize: 12,
  cursor: "pointer",
  fontFamily: "'DM Sans', sans-serif",
  textDecoration: "underline",
  textAlign: "left",
  padding: 0,
};

export default function HelpLink({ email, poolName, page, style }) {
  return (
    <a href={helpMailto({ email, poolName, page })} style={{ ...base, ...style }}>
      Help
    </a>
  );
}
