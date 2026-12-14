import { contributeHtml, routeFromHash } from "../../app.js";
import assert from "node:assert";

// The nav relabels Build -> Contribute, but the route id (and #/build links) stay.
assert.equal(routeFromHash("#/build"), "build", "#/build still resolves (back-compat)");

const html = contributeHtml();
// Balanced coverage: BOTH running an existing workspace locally AND publishing your own.
assert.ok(/run a workspace locally/i.test(html), "has a 'run a workspace locally' section");
assert.ok(/publish/i.test(html), "has a publish section");
assert.ok(/git clone/i.test(html), "shows a clone command for running one locally");
assert.ok(/vivarium-workbench serve/i.test(html), "shows the serve command");
assert.ok(/add the github topic|--add-topic viva/i.test(html), "shows how to appear in the catalog");

// Prerequisites are stated up front — a uv-less newcomer otherwise hits "command not found".
assert.ok(/prerequisites/i.test(html) && /astral\.sh\/uv|brew install uv/i.test(html),
  "states the uv prerequisite with an install hint");
// The install step matches the template's own post-init guidance (reproducible, from the lock),
// not a second, divergent recipe.
assert.ok(/uv sync --extra dev/.test(html), "uses the lockfile-based install (uv sync --extra dev)");
assert.ok(!/uv pip install -e/.test(html), "does not also show a divergent pip-install recipe");
// Path B's command is the real skill invocation: /viva:workspace (colon), not /viva-workspace.
assert.ok(/\/viva:workspace\b/.test(html), "Path B uses the real /viva:workspace command");
assert.ok(!/\/viva-workspace\b/.test(html), "no stale hyphenated /viva-workspace command");
// The publish example edits the user's OWN repo, not a vivarium-collective one they can't touch.
assert.ok(!/gh repo edit vivarium-collective\/<your-repo>/.test(html),
  "publish example does not hardcode the vivarium-collective org for a user's own repo");

console.log("ok");
