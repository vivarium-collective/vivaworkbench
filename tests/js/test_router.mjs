import { routeFromHash, loadData } from "../../app.js";
import assert from "node:assert";
assert.equal(routeFromHash("#/methods"), "simulators");   // Methods merged into Simulators
assert.equal(routeFromHash("#/simulators"), "simulators");
assert.equal(routeFromHash("#/plugins"), "plugins");
assert.equal(routeFromHash("#/explore"), "simulators");   // legacy alias → renamed tab
assert.equal(routeFromHash("#/workspaces"), "workspaces");
assert.equal(routeFromHash("#/studies"), "studies");     // Studies & Investigations has its own tab
assert.equal(routeFromHash(""), "workspaces");       // default-safe
assert.equal(routeFromHash("#/nonsense"), "workspaces");
// loadData tolerates a failed ecosystem.json fetch (first-deploy / offline)
const fakeFetch = (u) => u.includes("ecosystem")
  ? Promise.reject(new Error("404"))
  : Promise.resolve({ json: () => Promise.resolve({ workspaces: [{slug:"w"}] }) });
const d = await loadData(fakeFetch);
assert.equal(d.ecosystem, null);                     // degraded, not thrown
assert.deepEqual(d.workspaces, [{slug:"w"}]);        // directory still usable
console.log("ok");
