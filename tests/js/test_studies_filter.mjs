import { aggregateStudies, filterStudies } from "../../app.js";
import assert from "node:assert";
const items = aggregateStudies([
  {slug:"a",name:"Alpha",published:true,dashboard_url:"https://a",studies:["Growth Curve","x2"],investigations:[]},
  {slug:"b",name:"Beta",published:false,source:"https://b",studies:["growth rate"],investigations:["Cross"]},
]);
assert.equal(filterStudies(items,"").length,4);
assert.equal(filterStudies(items,"   ").length,4);
assert.equal(filterStudies(items,"cross").length,1);
assert.equal(filterStudies(items,"growth").length,2);
assert.deepEqual(filterStudies(items," BETA ").map(x=>x.workspace),["Beta","Beta"]);
assert.equal(filterStudies(items,"ALPHA").length,2);
assert.equal(filterStudies(items,"zzz").length,0);
console.log("ok");
