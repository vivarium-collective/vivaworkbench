import { simulatorRows, filterPlugins, routeFromHash, ROUTES } from "../../app.js";
import assert from "node:assert";

// --- simulatorRows: simulators only, searchable ---
const repos = [
  { slug: "viva-amici", name: "viva-amici", kind: "simulator", description: "AMICI ODE wrapper", methods: { formalism: ["ode"] } },
  { slug: "genesis", name: "Genesis", kind: "hybrid", description: "origins of life" },
  { slug: "w", name: "W", kind: "workspace", description: "a workspace" },
  { slug: "viva-cobra", name: "viva-cobra", kind: "simulator", description: "FBA solver", methods: { formalism: ["fba"] } },
];
// No query: only the two simulators, in input order; workspaces/hybrids excluded.
assert.deepEqual(simulatorRows(repos, "").map(r => r.slug), ["viva-amici", "viva-cobra"]);
// Method-tag search.
assert.deepEqual(simulatorRows(repos, "ode").map(r => r.slug), ["viva-amici"]);
assert.deepEqual(simulatorRows(repos, "fba").map(r => r.slug), ["viva-cobra"]);
// Name search.
assert.deepEqual(simulatorRows(repos, "cobra").map(r => r.slug), ["viva-cobra"]);
// Description search, case-insensitive.
assert.deepEqual(simulatorRows(repos, "SOLVER").map(r => r.slug), ["viva-cobra"]);
// A hybrid/workspace is never shown even if its text matches.
assert.deepEqual(simulatorRows(repos, "origins"), []);
assert.deepEqual(simulatorRows(null, ""), []);

// --- filterPlugins ---
const plugins = [
  { name: "a", display_name: "Parsimony 3D", description: "viewer", adds: ["panel"], requires: ["core"] },
  { name: "b", description: "network reactions" },
];
assert.deepEqual(filterPlugins(plugins, "").map(p => p.name), ["a", "b"]);
assert.deepEqual(filterPlugins(plugins, "parsimony").map(p => p.name), ["a"]);
assert.deepEqual(filterPlugins(plugins, "panel").map(p => p.name), ["a"]);   // adds
assert.deepEqual(filterPlugins(plugins, "core").map(p => p.name), ["a"]);    // requires
assert.deepEqual(filterPlugins(plugins, "network").map(p => p.name), ["b"]);
assert.deepEqual(filterPlugins(null, "x"), []);

// --- routes: Explore replaced by Simulators + Plugins; legacy #/explore redirects ---
assert.deepEqual(ROUTES, ["workspaces", "simulators", "plugins", "methods", "build"]);
assert.equal(routeFromHash("#/simulators"), "simulators");
assert.equal(routeFromHash("#/plugins"), "plugins");
assert.equal(routeFromHash("#/explore"), "simulators");   // legacy alias
assert.equal(routeFromHash(""), "workspaces");            // default

console.log("ok");
