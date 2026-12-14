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

console.log("ok");
