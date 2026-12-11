import { groupByKind, neighborsOf } from "../../app.js";
import assert from "node:assert";
const repos = [
  {slug:"a",kind:"simulator",reuses:[]},
  {slug:"b",kind:"hybrid",reuses:["a"]},
  {slug:"c",kind:"workspace",simulator_refs:["a"]},     // untagged: no methods
];
const g = groupByKind(repos);
assert.deepEqual(g.simulator.map(r=>r.slug),["a"]);
assert.deepEqual(g.hybrid.map(r=>r.slug),["b"]);
// test_group_by_kind_untagged: a repo without methods is still placed
assert.equal(g.workspace.length,1);
// edges
assert.deepEqual(neighborsOf(repos,"a").usedBy.sort(),["b"]);       // b reuses a
assert.deepEqual(neighborsOf(repos,"b").reuses,["a"]);
// test_neighbors_empty
assert.deepEqual(neighborsOf(repos,"a").reuses,[]);
assert.deepEqual(neighborsOf(repos,"zzz"),{reuses:[],usedBy:[],simRefs:[]});
console.log("ok");
