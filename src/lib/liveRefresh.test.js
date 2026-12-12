import { readdirSync, readFileSync, statSync } from "node:fs";
import { describe, expect, it } from "vitest";

function filesUnder(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const path = `${dir}/${name}`;
    if (statSync(path).isDirectory()) filesUnder(path, out);
    else if (/\.(js|jsx)$/.test(name)) out.push(path);
  }
  return out;
}

describe("browser live refresh", () => {
  it("reads stored rows and does not invoke the DataGolf functions", () => {
    const allowed = new Set([
      "src/demo/demo.test.js",
      "src/lib/scoring.js",
      "src/lib/liveRefresh.test.js",
    ]);
    const hits = [];
    for (const path of filesUnder("src")) {
      if (allowed.has(path)) continue;
      const text = readFileSync(path, "utf8");
      if (text.includes("get-live-positions") || text.includes("get-field") || text.includes("functions.invoke")) {
        hits.push(path);
      }
    }
    expect(hits).toEqual(["src/lib/invites.js"]);
    const invites = readFileSync("src/lib/invites.js", "utf8");
    expect(invites).toContain('functions.invoke("send-pool-invites"');
    expect(invites).not.toContain("get-live-positions");
    expect(invites).not.toContain("get-field");
  });
});
