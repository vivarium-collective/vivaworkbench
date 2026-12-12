import { renderPlugins, loadData } from "../../app.js";
import assert from "node:assert";
const plugins = [
  { name: "viva-parsimony", display_name: "Parsimony 3D", description: "3D viewer <b>",
    adds: ["panel", "viewer"], requires: ["viva-core"], repo: "https://github.com/vivarium-collective/viva-parsimony" },
  { name: "bare", adds: [], requires: [], repo: "" },
];
const host = { innerHTML: "" };
renderPlugins(host, plugins);
const h = host.innerHTML;
assert.equal((h.match(/class="pl-card"/g) || []).length, 2);      // card per plugin
assert.ok(h.includes("Parsimony 3D"));
assert.ok(h.includes("3D viewer &lt;b&gt;"));                      // escaped description
assert.ok(h.includes("panel, viewer"));                            // adds joined, not String(array)
assert.ok(h.includes("viva-core"));
assert.ok(h.includes('href="https://github.com/vivarium-collective/viva-parsimony"'));
assert.ok(h.includes(">bare<"));                                   // falls back to name
assert.ok(!/button/i.test(h));                                     // browse-only
for (const empty of [null, []]) {
  const e = { innerHTML: "x" };
  renderPlugins(e, empty);
  assert.equal(e.innerHTML, "");                                   // hidden/empty state
}
// loadData tolerates a rejected plugins.json
const f = (u) => u.includes("plugins.json") ? Promise.reject(new Error("net"))
  : Promise.resolve({ json: () => Promise.resolve(u.includes("workspaces") ? { workspaces: [{ slug: "w" }] } : { repos: [] }) });
const d = await loadData(f);
assert.equal(d.plugins, null);
assert.deepEqual(d.workspaces, [{ slug: "w" }]);
assert.deepEqual(d.ecosystem, { repos: [] });
// success path unwraps the ledger
const ok = await loadData((u) => Promise.resolve({ json: () => Promise.resolve(u.includes("plugins.json") ? { plugins } : { workspaces: [] }) }));
assert.equal(ok.plugins.length, 2);
console.log("ok");
