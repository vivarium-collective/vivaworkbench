import { directoryReadonlyNote, runLocallyHtml } from "../../app.js";
import assert from "node:assert";

// The directory frames the site as a read-only mirror with BOTH actions:
// run a workspace locally AND publish your own.
const note = directoryReadonlyNote();
assert.ok(/read-only/i.test(note), "note mentions read-only");
assert.ok(/run/i.test(note), "note has a run-locally affordance");
assert.ok(/publish/i.test(note), "note has a publish affordance");
assert.ok(/#\/build/.test(note), "note links to the Contribute view");

// Per-card run-locally: with a repo, renders the exact clone + serve commands and a
// View-source link to that repo.
const repo = "https://github.com/vivarium-collective/viva-genesis";
const withRepo = runLocallyHtml({ slug: "viva-genesis", repo });
assert.ok(new RegExp("git clone " + repo.replace(/[.]/g, "\\.")).test(withRepo), "clone command for the repo");
assert.ok(/vivarium-workbench serve/.test(withRepo), "serve command present");
// Install step matches the #/build page + the template's NEXT_STEPS (reproducible, from lock).
assert.ok(/uv sync --extra dev/.test(withRepo), "uses uv sync --extra dev (consistent with #/build)");
assert.ok(!/uv pip install -e/.test(withRepo), "no stale divergent pip-install recipe");
assert.ok(withRepo.indexOf('href="' + repo + '"') !== -1, "View-source link to the repo");

// Without a repo: empty block, no throw (edge case: a pin/entry with no repo).
assert.strictEqual(runLocallyHtml({ slug: "x" }), "", "no repo -> no block");
assert.strictEqual(runLocallyHtml(null), "", "null-safe");

// Escapes a hostile repo value (no raw markup injection).
const hostile = runLocallyHtml({ slug: "x", repo: '"><script>alert(1)</script>' });
assert.ok(!/<script>/.test(hostile), "repo escaped");

console.log("ok");
