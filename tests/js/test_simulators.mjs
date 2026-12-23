import { simulatorRows, simulatorsByMethod, filterPlugins, routeFromHash, ROUTES } from "../../app.js";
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

// --- simulatorsByMethod: the Simulators list organized by modeling formalism ---
const axes = { formalism: { order: ["ode", "fba"], labels: { ode: "ODE", fba: "FBA" } } };
const mrepos = [
  { slug: "amici", kind: "simulator", methods: { formalism: ["ode"] } },
  { slug: "cobra", kind: "simulator", methods: { formalism: ["fba"] } },
  { slug: "hybrid-sim", kind: "simulator", methods: { formalism: ["ode", "fba"] } },  // in both groups
  { slug: "bare", kind: "simulator" },                                                 // untagged
  { slug: "ws", kind: "workspace", methods: { formalism: ["ode"] } },                  // not a simulator
];
const by = simulatorsByMethod(mrepos, axes, "");
// Groups follow the axis order; only simulators; a multi-formalism sim appears in each.
assert.deepEqual(by.groups.map(g => g.key), ["ode", "fba"]);
assert.equal(by.groups[0].label, "ODE");
assert.deepEqual(by.groups.find(g => g.key === "ode").sims.map(r => r.slug), ["amici", "hybrid-sim"]);
assert.deepEqual(by.groups.find(g => g.key === "fba").sims.map(r => r.slug), ["cobra", "hybrid-sim"]);
// Untagged simulators collected separately; workspaces excluded entirely.
assert.deepEqual(by.untagged.map(r => r.slug), ["bare"]);
// Search filters before grouping; empty groups are dropped.
const byQ = simulatorsByMethod(mrepos, axes, "cobra");
assert.deepEqual(byQ.groups.map(g => g.key), ["fba"]);
assert.deepEqual(byQ.untagged, []);
assert.deepEqual(simulatorsByMethod(null, axes, ""), { groups: [], untagged: [] });

// --- routes: Methods merged into Simulators; legacy #/explore and #/methods redirect ---
assert.deepEqual(ROUTES, ["workspaces", "studies", "simulators", "plugins", "build"]);
assert.equal(routeFromHash("#/simulators"), "simulators");
assert.equal(routeFromHash("#/plugins"), "plugins");
assert.equal(routeFromHash("#/explore"), "simulators");   // legacy alias
assert.equal(routeFromHash("#/methods"), "simulators");   // Methods merged in
assert.equal(routeFromHash(""), "workspaces");            // default

console.log("ok");
