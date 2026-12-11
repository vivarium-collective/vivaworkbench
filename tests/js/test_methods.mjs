import { methodsGrid } from "../../app.js";
import assert from "node:assert";
const axes = {formalism:{order:["ode","fba"],labels:{ode:"ODE",fba:"FBA"}}};
const repos = [
  {slug:"a",methods:{formalism:["fba"]}},
  {slug:"b",methods:{formalism:["ode","fba"]}},
  {slug:"c"},                                   // untagged
];
const g = methodsGrid(repos, axes);
assert.deepEqual(g.rows.map(r=>r.key),["ode","fba"]);      // axis order preserved
assert.deepEqual(g.rows.find(r=>r.key==="fba").repos.sort(),["a","b"]);
assert.equal(g.rows.find(r=>r.key==="ode").label,"ODE");
// test_methods_grid_tolerates_untagged
assert.deepEqual(g.untagged,["c"]);
console.log("ok");
