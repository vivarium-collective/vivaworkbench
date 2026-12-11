import { aggregateStudies } from "../../app.js";
import assert from "node:assert";
const repos = [
  {slug:"w",name:"W",published:true,dashboard_url:"https://w.vivaworkbench.org",
   studies:["s1"],investigations:["i1"]},
  {slug:"u",name:"U",published:false,source:"https://github.com/o/u",studies:[],investigations:["i2"]},
];
const a = aggregateStudies(repos);
assert.equal(a.length,3);
const s1 = a.find(x=>x.title==="s1");
assert.equal(s1.kind,"study"); assert.equal(s1.workspace,"W");
assert.equal(s1.href,"https://w.vivaworkbench.org");
const i2 = a.find(x=>x.title==="i2");
assert.equal(i2.kind,"investigation"); assert.equal(i2.href,"https://github.com/o/u");
console.log("ok");
