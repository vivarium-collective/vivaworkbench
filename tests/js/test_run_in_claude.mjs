import { runInClaudeHtml, syncTarget } from "../../app.js";
import assert from "node:assert";

// syncTarget: published-bundle origin wins
assert.equal(
  syncTarget({ data: "https://viva-lumenoid.vivaworkbench.org/" }),
  "https://viva-lumenoid.vivaworkbench.org",                 // trailing slash trimmed
);
// else derive github.com/org/repo@main from the repo url
assert.equal(
  syncTarget({ repo: "https://github.com/vivarium-collective/viva-genesis" }),
  "github.com/vivarium-collective/viva-genesis@main",
);
assert.equal(
  syncTarget({ repo: "https://github.com/vivarium-collective/viva-genesis.git" }),
  "github.com/vivarium-collective/viva-genesis@main",        // .git stripped
);
// neither → empty (so the block is skipped)
assert.equal(syncTarget({}), "");

// runInClaudeHtml: renders the sync command, the hosted viva-mcp connector link,
// and the desktop deep link; names the workspace in the prefilled prompt.
const html = runInClaudeHtml({ slug: "viva-lumenoid", name: "viva-lumenoid", data: "https://viva-lumenoid.vivaworkbench.org" });
assert.ok(html.includes("vwb sync https://viva-lumenoid.vivaworkbench.org"), "shows the sync command");
assert.ok(html.includes("compose.cam.uchc.edu%2Fmcp"), "offers the hosted viva-mcp connector");
assert.ok(html.includes("claude://claude.ai/new?q="), "uses the supported desktop deep link");
assert.ok(html.includes("use-with-claude"), "links the guide");
assert.ok(/Run%20the%20viva-lumenoid/.test(html), "names the workspace in the prompt");

// no repo and no data → no block (don't render a broken affordance)
assert.equal(runInClaudeHtml({ slug: "x", name: "x" }), "");

console.log("ok");
