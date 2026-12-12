// Tests for router.js — the hub's pretty-path (404.html) resolver.
//
// A pretty path /<ws>[/...] must resolve to the hosted app's deep-link at /app/.
// The data-origin choice mirrors the directory (app.js hrefOf): a HUB-LIVE
// workspace (registered `data` IS its <slug>.vivaworkbench.org subdomain) keeps
// the clean ?ws=<slug> form; a workspace whose `data` is a github.io subpath
// bundle has no live subdomain, so ?ws= would dead-end in "Load failed" — it must
// resolve to the working origin via ?data=<url>. An unknown slug (or no registry)
// falls back to ?ws= (prior behavior).
import { resolveRoute, dataParamFor } from "../../router.js";
import assert from "node:assert";

const GH = "https://vivarium-collective.github.io/viva-bbe-systems/workbench";
const reg = {
  "viva-bbe-systems": { slug: "viva-bbe-systems", data: GH },                 // github.io bundle, NO subdomain
  "viva-genesis":     { slug: "viva-genesis", data: "https://viva-genesis.vivaworkbench.org" }, // hub-live
};

// --- dataParamFor ----------------------------------------------------------
assert.equal(dataParamFor("viva-bbe-systems", reg), "data=" + encodeURIComponent(GH)); // working origin
assert.equal(dataParamFor("viva-genesis", reg), "ws=viva-genesis");                     // clean subdomain form
assert.equal(dataParamFor("unknown-ws", reg), "ws=unknown-ws");                         // no entry → ?ws=
assert.equal(dataParamFor("viva-bbe-systems", {}), "ws=viva-bbe-systems");              // no registry → ?ws=

// --- resolveRoute: the reported break --------------------------------------
// /viva-bbe-systems used to map to /app/?ws=... → dead viva-bbe-systems.vivaworkbench.org
// subdomain → "TypeError: Load failed". It must now map to the working ?data= origin.
assert.equal(resolveRoute("/viva-bbe-systems", reg), "/app/?data=" + encodeURIComponent(GH));
assert.equal(resolveRoute("/viva-bbe-systems/", reg), "/app/?data=" + encodeURIComponent(GH));

// Sections + deep links carry through, on the resolved data param.
assert.equal(resolveRoute("/viva-bbe-systems/studies", reg), "/app/?data=" + encodeURIComponent(GH) + "#studies");
assert.equal(resolveRoute("/viva-bbe-systems/catalog", reg), "/app/?data=" + encodeURIComponent(GH) + "#market");
assert.equal(resolveRoute("/viva-bbe-systems/investigations/forage", reg),
  "/app/?data=" + encodeURIComponent(GH) + "&investigation=forage");
assert.equal(resolveRoute("/viva-bbe-systems/studies/monod", reg),
  "/app/?data=" + encodeURIComponent(GH) + "&study=monod");

// --- resolveRoute: hub-live workspace keeps the clean ?ws= form -------------
assert.equal(resolveRoute("/viva-genesis", reg), "/app/?ws=viva-genesis");
assert.equal(resolveRoute("/viva-genesis/studies/monod", reg), "/app/?ws=viva-genesis&study=monod");
assert.equal(resolveRoute("/viva-genesis/branches", reg), "/app/?ws=viva-genesis#github");

// --- resolveRoute: unknown slug / no registry → prior ?ws= behavior ---------
assert.equal(resolveRoute("/mystery-ws", reg), "/app/?ws=mystery-ws");
assert.equal(resolveRoute("/viva-bbe-systems", {}), "/app/?ws=viva-bbe-systems");
assert.equal(resolveRoute("/viva-bbe-systems", null), "/app/?ws=viva-bbe-systems");

// --- resolveRoute: root + garbage → the directory --------------------------
assert.equal(resolveRoute("/", reg), "/");
assert.equal(resolveRoute("", reg), "/");
assert.equal(resolveRoute("/bad slug!", reg), "/");  // fails the ws charset guard

console.log("ok");
