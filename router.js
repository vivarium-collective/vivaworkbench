// router.js — pure pretty-path resolver for the hub's 404.html router.
//
// GitHub Pages serves 404.html for any path that isn't a real file. We map the
// clean, shareable pretty paths
//
//     /<ws>
//     /<ws>/<section>
//     /<ws>/investigations/<slug>
//     /<ws>/studies/<slug>
//
// onto the hosted app's EXISTING deep-links at /app/ (the single always-latest
// frontend).
//
// Data-origin choice mirrors the directory (app.js `hrefOf`): the pretty path
// /<ws> would naively go to /app/?ws=<ws>, which makes the app build
// basePath = https://<ws>.vivaworkbench.org. That is only correct for a HUB-LIVE
// workspace — one actually published at its subdomain (build_registry sets its
// `data` to that subdomain). A workspace whose registered `data` is a github.io
// subpath bundle has NO live subdomain, so ?ws= dead-ends in "TypeError: Load
// failed"; it must resolve to its working data origin via ?data=<url> instead.
// A working link beats a shareable-but-broken one.
//
// The registry is the hub's workspaces.json, keyed by slug: { slug, data, ... }.
// An unknown slug (or no registry at all — offline / first deploy) falls back to
// ?ws=<ws>, preserving the prior behavior.

// Clean section name -> the app's internal hash route.
const SECTION = {
  investigations: "investigations",
  studies: "studies",
  simulations: "simulations",
  visualizations: "visualizations",
  resources: "resources",
  references: "resources",
  composites: "modules",
  modules: "modules",
  catalog: "market",
  market: "market",
  audit: "audit",
  about: "about",
  // The Branch page (repo / branch / commit + GitHub links) is the SPA's
  // #github route. `/<ws>/branches` is its shareable pretty form.
  branches: "github",
  branch: "github",
  source: "github",
};

// The ?... data param that points the app at a workspace's data origin:
//   "ws=<slug>"   for a hub-live subdomain workspace (or when unknown — the app
//                 builds https://<slug>.vivaworkbench.org, the prior behavior)
//   "data=<url>"  for a workspace whose registered data origin is NOT its own
//                 subdomain (a github.io subpath bundle / any external origin)
export function dataParamFor(ws, registry) {
  const entry = registry && registry[ws];
  const data = entry && typeof entry.data === "string" ? entry.data.replace(/\/+$/, "") : "";
  if (data && data.indexOf("//" + ws + ".vivaworkbench.org") < 0) {
    return "data=" + encodeURIComponent(data); // working non-subdomain origin
  }
  return "ws=" + encodeURIComponent(ws); // hub-live subdomain, or unknown → prior behavior
}

// Resolve a pretty pathname to the hosted app's deep-link, consulting `registry`
// (slug -> entry) for the data origin. Returns "/" (the directory) for the root
// path or a slug that fails the charset guard.
export function resolveRoute(pathname, registry) {
  const parts = String(pathname || "/")
    .replace(/^\/+|\/+$/g, "")
    .split("/")
    .filter(Boolean);

  if (!parts.length) return "/";

  const ws = parts[0];
  if (!/^[A-Za-z0-9._-]+$/.test(ws)) return "/";

  const base = "/app/?" + dataParamFor(ws, registry || {});

  // /<ws>  -> workspace home
  if (parts.length === 1) return base;

  const section = parts[1];

  // /<ws>/investigations/<slug>  -> open that investigation in place
  if (section === "investigations" && parts[2]) {
    return base + "&investigation=" + encodeURIComponent(parts[2]);
  }
  // /<ws>/studies/<slug>  -> open that study in place (?study= boot handler)
  if (section === "studies" && parts[2]) {
    return base + "&study=" + encodeURIComponent(parts[2]);
  }
  // /<ws>/<section>  -> that section's list (hash route)
  const hash = SECTION[section];
  if (hash) return base + "#" + hash;

  // Unknown section -> workspace home.
  return base;
}
