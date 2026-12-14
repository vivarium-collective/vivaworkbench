/* Vivarium Workbench hub shell: hash router + one data-load + per-view renderers.
   Routes: #/workspaces (default) · #/simulators · #/plugins · #/build.
   (Legacy #/methods redirects to #/simulators, which can group its list by method.)
   (Legacy #/explore redirects to #/simulators.)
   The Workspaces view is the published-workspaces directory (unchanged behavior):
   search, tag filter, expandable rows, lazy per-workspace detail fetch. A row links
   to the clean shareable pretty path /<slug> (resolved by 404.html → /app/?ws=<slug>);
   a slug-less external CORS bundle falls back to /app/?data=<url>. Adding a workspace
   = one entry in workspaces.json; no change here.
   Pure functions are exported so they can be tested in node without a DOM. */

export const ROUTES = ["workspaces", "simulators", "plugins", "build"];

export function routeFromHash(hash) {
  var m = /^#\/?([a-z]+)/.exec(String(hash || ""));
  var r = m && m[1];
  if (r === "explore") return "simulators";   // legacy #/explore → the Simulators list
  if (r === "methods") return "simulators";   // Methods merged into Simulators (group-by-method)
  return r && ROUTES.indexOf(r) >= 0 ? r : "workspaces";
}

export var PLUGINS_URL = "https://vivarium-collective.github.io/viva-catalog/plugins.json";

// One load of both data files. ecosystem.json is optional (first deploy / offline):
// a failure degrades to ecosystem:null so the directory still works.
export function loadData(fetchFn) {
  var getJSON = function (u) {
    return fetchFn(u, { headers: { Accept: "application/json" } })
      .then(function (r) { return r && r.ok !== false ? r.json() : null; });
  };
  var eco = getJSON("ecosystem.json").catch(function () { return null; });
  var ws = getJSON("workspaces.json")
    .then(function (d) { return (d && d.workspaces) || []; })
    .catch(function () { return null; });   // null = could not load (distinct from empty)
  // plugins.json (viva-catalog ledger) is optional + cross-origin: failure → plugins:null.
  var pl = getJSON(PLUGINS_URL)
    .then(function (d) { return Array.isArray(d) ? d : (d && Array.isArray(d.plugins) ? d.plugins : null); })
    .catch(function () { return null; });
  return Promise.all([eco, ws, pl]).then(function (r) { return { ecosystem: r[0], workspaces: r[1], plugins: r[2] }; });
}

function esc(s){return String(s).replace(/[&<>"]/g,function(c){return {"&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;"}[c];});}
function trim(u){ return String(u||"").replace(/\/+$/, ""); }

/* The directory row's leading badge: a workspace's hub avatar (real image) with a
   monogram beneath as the fallback — same initials + name-derived hue as the /app/
   shell's workspace picker, so a listed workspace and its opened dashboard match.
   The monogram is always rendered under the <img>; a failed image is removed in
   paint() so the monogram shows through. Pure + exported for node tests. */
export function workspaceAvatarHtml(w){
  var name = String((w && (w.name || w.slug)) || "");
  var toks = name.trim().split(/[-_ /.]+/).filter(Boolean);
  var initials = (((toks[0] || name).charAt(0) + ((toks[1] || "").charAt(0))).toUpperCase()) || "?";
  var h = 0; for (var i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0;
  var mono = '<span class="ws-mono" style="background:hsl(' + (h % 360) + ',50%,52%)">' + esc(initials) + '</span>';
  var av = (w && w.avatar) ? String(w.avatar) : "";
  if (av) {
    // The monogram beneath is the fallback. The error handler is wired INLINE so
    // it cannot be missed by load timing: the <img> starts fetching the instant
    // this HTML is parsed, and if that fetch fails (a deploy blip where the SVG
    // 404s, a CDN miss, a browser negative-cache entry) the error fires before any
    // JS attached in a later pass could catch it — leaving a broken-image "?" box
    // instead of the monogram. Inline onerror fires regardless of timing: it marks
    // the box mono and removes the broken img so the monogram shows through.
    var onerr = "var b=this.closest('.ws-avatar');if(b)b.classList.add('ws-avatar-mono');this.remove()";
    return '<span class="ws-avatar" data-ws-name="' + esc(name) + '">'
      + '<img class="ws-avatar-img" src="' + esc(av) + '" alt="" loading="lazy" onerror="' + esc(onerr) + '">'
      + mono + '</span>';
  }
  return '<span class="ws-avatar ws-avatar-mono" data-ws-name="' + esc(name) + '">' + mono + '</span>';
}

/* Compact "last updated" label from an ISO timestamp (the repo's GitHub pushed_at,
   baked into workspaces.json by build_registry.py). "today", "1d ago", "3w ago",
   "5mo ago", "2y ago"; "" for a missing/unparseable value. Pure + exported. */
export function relativeUpdated(iso, now){
  if (!iso) return "";
  var t = Date.parse(iso); if (isNaN(t)) return "";
  var days = Math.floor(((now || Date.now()) - t) / 86400000);
  if (days <= 0) return "today";
  if (days === 1) return "1d ago";
  if (days < 7) return days + "d ago";
  if (days < 30) return Math.floor(days / 7) + "w ago";
  if (days < 365) return Math.floor(days / 30) + "mo ago";
  return Math.floor(days / 365) + "y ago";
}

/* Order the directory most-recently-updated first. Entries with no (or bad)
   `updated` sort last, keeping their incoming order. Stable, non-mutating,
   exported for tests. */
export function sortByUpdated(list){
  var ts = function(w){ var t = Date.parse((w && w.updated) || ""); return isNaN(t) ? -Infinity : t; };
  return (list || []).slice().sort(function(a, b){ return ts(b) - ts(a); });
}

/* The directory's read-only framing: one line saying the listed workspaces are
   read-only snapshots, each runnable locally, and that anyone can publish their own.
   Both links jump to the Contribute view. Pure + exported for node tests. */
export function directoryReadonlyNote(){
  return '<p class="ws-ro-note">'
    + 'These are <strong>read-only snapshots</strong> of the ecosystem’s workspaces. '
    + 'Each one <a href="#/build">runs on your machine</a> — and you can '
    + '<a href="#/build">publish your own</a>.'
    + '</p>';
}

/* The per-workspace "run this locally" block for an expanded card: the exact clone +
   serve commands for that workspace's own repo, plus a View-source link. Empty when
   the entry carries no repo. Pure + exported for node tests. */
export function runLocallyHtml(w){
  var repo = (w && w.repo) ? String(w.repo) : "";
  if (!repo) return "";
  var cmds = "git clone " + repo + " my-workspace\n"
    + "cd my-workspace\n"
    + "uv venv .venv && source .venv/bin/activate\n"
    + "uv pip install -e \".[dev]\"\n"
    + "vivarium-workbench serve --workspace .";
  return '<div class="ws-runlocal">'
    + '<div class="ws-runlocal-head">Run this workspace locally</div>'
    + '<pre><code>' + esc(cmds) + '</code></pre>'
    + '<a class="ws-src-link" href="' + esc(repo) + '" target="_blank" rel="noopener">View source ↗</a>'
    + '</div>';
}

/* A `vwb sync` target for a directory entry: the published-bundle origin when the
   entry has one (any published workbench URL syncs), else the `github.com/org/repo@main`
   form derived from its repo. Empty when neither is known. */
export function syncTarget(w){
  var data = trim((w && w.data) || "");
  if (data) return data;
  var repo = trim((w && w.repo) || "");
  var m = repo.match(/github\.com\/([^/]+\/[^/]+?)(?:\.git)?$/i);
  return m ? "github.com/" + m[1] + "@main" : "";
}

/* "Run in Claude": the MCP on-ramp for a single directory entry. `vwb sync <target>`
   pulls the published workspace locally and registers it with the viva-local MCP
   connector, so Claude (Code, or a chat with a package tool) can run it. The copy-able
   prompt + command work everywhere; the `claude://` link is the supported desktop
   deep link (prefills, does not auto-send); the connector link is the hosted viva-mcp
   path for plain chat. Pure + exported for node tests. */
export function runInClaudeHtml(w){
  var target = syncTarget(w);
  if (!target) return "";
  var name = String((w && (w.name || w.slug)) || "this workspace");
  var cmd = "vwb sync " + target;
  var prompt = "Run the " + name + " Vivarium workspace in Claude: sync it with `"
    + cmd + "`, then run its main composite for a quick smoke and show me what it emits. "
    + "New to Vivarium in Claude? https://vivarium-collective.github.io/viva-docs/use-with-claude/";
  var VIVA_MCP = "https://claude.ai/customize/connectors?modal=add-custom-connector"
    + "&connectorName=" + encodeURIComponent("Vivarium (viva-mcp)")
    + "&connectorUrl=" + encodeURIComponent("https://compose.cam.uchc.edu/mcp");
  var GUIDE = "https://vivarium-collective.github.io/viva-docs/use-with-claude/";
  return '<div class="ws-runclaude">'
    + '<div class="ws-runlocal-head">Run in Claude</div>'
    + '<p class="ws-rc-lead">Pull and run this workspace through the Vivarium MCP connector. Paste into Claude Code (or a chat with a package tool):</p>'
    + '<pre><code>' + esc(cmd) + '</code></pre>'
    + '<div class="ws-rc-links">'
    +   '<a class="btn primary" href="claude://claude.ai/new?q=' + encodeURIComponent(prompt) + '">Open in Claude app ↗</a>'
    +   '<a class="ws-src-link" href="' + esc(VIVA_MCP) + '" target="_blank" rel="noopener">Add the connector (chat) ↗</a>'
    +   '<a class="ws-src-link" href="' + esc(GUIDE) + '" target="_blank" rel="noopener">Guide ↗</a>'
    + '</div>'
    + '</div>';
}

// ── Workspaces view (the published-workspaces directory) ──────────────────────
var detailCache = {};               // slug → fetched preview (so re-expand is instant)
var blob = {};                      // slug → extra search text (studies, simulators, composites)

function renderWorkspaces(root, state) {
  root.innerHTML =
    '<section id="workspaces">'
    + '<input class="ws-search" id="ws-search" type="search" autocomplete="off" spellcheck="false"'
    + ' placeholder="Search workspaces…"'
    + ' aria-label="Search workspaces" disabled>'
    + '<div class="ws-head"><h2>Published workspaces</h2><span class="ws-count" id="ws-count"></span></div>'
    + directoryReadonlyNote()
    + '<div class="ws-list" id="ws-list" hidden></div>'
    + '<p class="ws-empty" id="ws-empty">Loading…</p>'
    + '<div class="st-section" id="st-section"></div>'
    + '</section>';
  renderStudies(root.querySelector("#st-section"), state);
  var listEl = root.querySelector("#ws-list");
  var emptyEl = root.querySelector("#ws-empty");
  var countEl = root.querySelector("#ws-count");
  var searchEl = root.querySelector("#ws-search");
  var all = [];
  var shownSig = "";                  // slugs currently rendered — avoids needless repaints
  var alive = function () { return root.contains(searchEl); };  // view still mounted?

  function hrefOf(w){
    // The pretty path /<slug> resolves to /app/?ws=<slug>, which makes the app build
    // basePath = https://<slug>.vivaworkbench.org. That's only correct for a HUB-LIVE
    // workspace — one actually published at its subdomain (build_registry.py sets its
    // `data` to that subdomain). A workspace whose `data` is a github.io subpath bundle
    // has NO live subdomain, so the pretty path would dead-end ("Load failed"); link it
    // straight to its working `data` origin via ?data= instead. A working link beats a
    // shareable-but-broken one.
    var slug = String(w.slug || ""), data = trim(w.data || "");
    if (slug && data.indexOf("//" + slug + ".vivaworkbench.org") >= 0)
      return "/" + encodeURIComponent(slug);              // hub-live → clean, shareable pretty path
    if (data) return "/app/?data=" + encodeURIComponent(data);  // subpath/external → working origin
    if (slug) return "/" + encodeURIComponent(slug);
    return "/";
  }
  function baseOf(w){ return trim(w.data) || (w.subdomain ? "https://" + trim(w.subdomain) : ""); }

  // ── Filter: match name, slug, description, tags, and (once indexed) the
  //    workspace's study titles + simulator/module + composite names. ─────────
  function matches(w, q){
    if (!w.slug) return false;
    if (!q) return true;
    var hay = ((w.name||"")+" "+(w.slug||"")+" "+(w.description||"")+" "
             + ((w.tags||[]).join(" "))+" "+(blob[w.slug]||"")).toLowerCase();
    return hay.indexOf(q) >= 0;
  }

  // ── Per-workspace bundle fetch: feeds BOTH the search index and the preview ─
  function fetchBundle(w){
    if (detailCache[w.slug]) return Promise.resolve(detailCache[w.slug]);
    var base = baseOf(w);
    if (!base) return Promise.resolve(null);
    var getJSON = function(u){ return fetch(u,{headers:{Accept:"application/json"}}).then(function(r){return r.ok?r.json():null;}).catch(function(){return null;}); };
    return Promise.all([
      getJSON(base + "/api/workspace.json"),
      getJSON(base + "/api/composites.json"),
    ]).then(function(res){
      var wsj = res[0], cj = res[1];
      var comps = (cj && Array.isArray(cj.composites)) ? cj.composites : [];
      var data = { workspace: wsj, composites: (cj && Array.isArray(cj.composites)) ? comps.length : null };
      if (wsj || data.composites != null) detailCache[w.slug] = data;
      // Build the search blob: study/investigation titles + simulator modules + composite names.
      var parts = [];
      ((wsj && wsj.investigations) || []).forEach(function(iv){ parts.push(iv.title||iv.name||""); });
      Object.keys((wsj && wsj.imports) || {}).forEach(function(p){ parts.push(p); });
      comps.forEach(function(c){ parts.push(typeof c === "string" ? c : ((c && (c.name||c.id)) || "")); });
      if (parts.length) blob[w.slug] = parts.join(" ").toLowerCase();
      return data;
    });
  }

  // ── Lazy per-workspace preview: real counts from the published bundle ───────
  function renderDetail(detailEl, w, data){
    var invs = (data && data.workspace && data.workspace.investigations) || [];
    var comps = (data && data.composites != null) ? data.composites : null;
    var imports = (data && data.workspace && data.workspace.imports) || {};
    var pkgs = Object.keys(imports);
    var fullDesc = (data && data.workspace && data.workspace.description) || w.description || "";

    var stats = [];
    if (invs.length) stats.push('<span class="stat"><b>'+invs.length+'</b> <span>investigation'+(invs.length===1?'':'s')+'</span></span>');
    if (comps != null) stats.push('<span class="stat"><b>'+comps+'</b> <span>composite'+(comps===1?'':'s')+'</span></span>');
    if (pkgs.length) stats.push('<span class="stat"><b>'+pkgs.length+'</b> <span>module'+(pkgs.length===1?'':'s')+'</span></span>');

    var invList = invs.slice(0,5).map(function(iv){
      var st = String(iv.status||"").toLowerCase();
      return '<li><span class="inv-status'+(st==="active"?" active":"")+'">'+esc(iv.status||"—")+'</span>'
           + '<span class="inv-title">'+esc(iv.title||iv.name||"")+'</span></li>';
    }).join("");
    var invMore = invs.length>5 ? '<li style="color:var(--muted);font-size:.82rem">+ '+(invs.length-5)+' more</li>' : "";

    var pkgHtml = pkgs.length
      ? '<p class="pkgs">Built on '+pkgs.slice(0,10).map(function(p){return '<code>'+esc(p)+'</code>';}).join("")
        + (pkgs.length>10?(" +"+(pkgs.length-10)+" more"):"")+'</p>' : "";

    detailEl.innerHTML =
      (fullDesc ? '<p class="ws-detail-desc">'+esc(fullDesc)+'</p>' : '')
      + (stats.length ? '<div class="ws-stats">'+stats.join("")+'</div>' : '')
      + (invList ? '<ul class="ws-invs">'+invList+invMore+'</ul>' : '')
      + pkgHtml
      + runInClaudeHtml(w)
      + runLocallyHtml(w);
  }

  function loadDetail(detailEl, w){
    if (detailCache[w.slug]){ renderDetail(detailEl, w, detailCache[w.slug]); return; }
    detailEl.innerHTML = '<p class="ws-loading">Loading preview…</p>';
    fetchBundle(w).then(function(data){ renderDetail(detailEl, w, data || {}); });
  }

  function itemHtml(w, i){
    var name = w.name || w.slug || "", desc = w.description || "";
    var did = "ws-d-" + i;
    var rel = relativeUpdated(w.updated);
    var upd = rel
      ? '<span class="ws-updated" title="Last updated '+esc(w.updated)+'">'+esc(rel)+'</span>'
      : '';
    return '<div class="ws-item">'
      + '<div class="ws-rowline">'
      +   '<a class="ws-row" href="'+hrefOf(w)+'">'
      +     workspaceAvatarHtml(w)
      +     '<span class="ws-name">'+esc(name)+'</span>'
      +     '<span class="ws-desc">'+esc(desc)+'</span>'
      +     upd
      +     '<span class="ws-go" aria-hidden="true">&rarr;</span>'
      +   '</a>'
      +   '<button class="ws-info" type="button" aria-expanded="false" aria-controls="'+did+'" aria-label="Preview '+esc(name)+'">'
      +     '<span class="ws-arrow" aria-hidden="true">&#9662;</span>'
      +   '</button>'
      + '</div>'
      + '<div class="ws-detail" id="'+did+'" hidden></div>'
      + '</div>';
  }

  function paint(){
    var q = (searchEl.value || "").trim().toLowerCase();
    var shown = all.filter(function (w) { return matches(w, q); });
    shownSig = shown.map(function(w){ return w.slug; }).join(",");
    listEl.innerHTML = shown.map(itemHtml).join("");
    listEl.hidden = shown.length === 0;
    emptyEl.hidden = shown.length !== 0;
    if (!shown.length) emptyEl.textContent = q ? "No workspaces match your search." : "No public workspaces yet.";
    countEl.textContent = q
      ? (shown.length + " of " + all.length)
      : (all.length + (all.length === 1 ? " workspace" : " workspaces"));

    // Row = open the workspace (native link). Chevron = expand the preview in place,
    // loading its real counts on first open.
    listEl.querySelectorAll(".ws-item").forEach(function(item, idx){
      var w = shown[idx];
      // A hub avatar that fails to load falls back to the monogram beneath it —
      // wired INLINE in workspaceAvatarHtml (onerror=), so it fires even for a
      // load that fails before this pass runs. (No deferred handler here: one
      // attached after innerHTML would miss an already-errored image.)
      var btn = item.querySelector(".ws-info");
      var detail = item.querySelector(".ws-detail");
      btn.addEventListener("click", function(){
        var open = btn.getAttribute("aria-expanded") === "true";
        btn.setAttribute("aria-expanded", open ? "false" : "true");
        detail.hidden = open;
        if (!open && !detail.getAttribute("data-loaded")){
          detail.setAttribute("data-loaded","1");
          loadDetail(detail, w);
        }
      });
    });
  }

  // Repaint only if new index data actually changes which rows match the active query —
  // keeps any expanded preview intact while the background index fills in.
  function maybeRepaint(){
    var q = (searchEl.value || "").trim().toLowerCase();
    if (!q) return;
    var sig = all.filter(function(w){ return matches(w, q); }).map(function(w){ return w.slug; }).join(",");
    if (sig !== shownSig) paint();
  }

  // Background: index every workspace's studies + simulators so search reaches them.
  // A small worker pool keeps the directory responsive while bundles stream in.
  function indexAll(){
    var i = 0, CONC = 4;
    function worker(){
      if (i >= all.length) return;
      var w = all[i++];
      fetchBundle(w).then(function(){ maybeRepaint(); worker(); });
    }
    for (var k = 0; k < CONC; k++) worker();
  }

  state.then(function (d) {
    if (!alive()) return;
    if (d.workspaces === null) { emptyEl.textContent = "Could not load the workspace list."; return; }
    all = sortByUpdated(d.workspaces);
    if (!all.length) { emptyEl.textContent = "No public workspaces yet."; return; }
    searchEl.disabled = false;
    searchEl.addEventListener("input", paint);
    paint();
    indexAll();
  });
}

// ── Aggregate studies & investigations (names only, from ecosystem.json) ──────
export function aggregateStudies(repos) {
  var out = [];
  (repos || []).forEach(function (r) {
    var href = (r.published && r.dashboard_url) ? r.dashboard_url : (r.source || "");
    [["study", r.studies], ["investigation", r.investigations]].forEach(function (p) {
      (p[1] || []).forEach(function (e) {
        var title = (e && typeof e === "object") ? (e.name || e.title || "") : e;
        if (!title) return;
        out.push({ title: String(title), kind: p[0], workspace: r.name, workspaceSlug: r.slug, href: href });
      });
    });
  });
  out.sort(function (a, b) {
    return String(a.workspace).localeCompare(String(b.workspace)) || a.title.localeCompare(b.title);
  });
  return out;
}

export function filterStudies(items, query) {
  var q = String(query || "").trim().toLowerCase();
  if (!q) return items;
  return items.filter(function (it) {
    return String(it.title).toLowerCase().indexOf(q) >= 0 || String(it.workspace).toLowerCase().indexOf(q) >= 0;
  });
}

function renderStudies(host, state) {
  state.then(function (d) {
    if (!host.isConnected || !d || !d.ecosystem) return;
    var items = aggregateStudies(d.ecosystem.repos);
    if (!items.length) return;
    host.innerHTML = '<div class="ws-head"><h2>Studies &amp; Investigations</h2><span class="ws-count" id="st-count"></span></div>'
      + '<input class="ws-search st-search" type="search" autocomplete="off" spellcheck="false"'
      + ' placeholder="Search studies &amp; investigations\u2026" aria-label="Search studies and investigations">'
      + '<div class="ws-list" id="st-list"></div>';
    var listEl = host.querySelector("#st-list"), countEl = host.querySelector("#st-count"), inputEl = host.querySelector(".st-search");
    function paint() {
      var shown = filterStudies(items, inputEl.value);
      countEl.textContent = shown.length === items.length ? String(items.length) : shown.length + " of " + items.length;
      listEl.innerHTML = shown.length ? shown.map(function (it) {
        var link = it.href ? '<a class="st-open" href="' + esc(it.href) + '" target="_blank" rel="noopener" aria-label="'
          + esc("Open workspace " + it.workspace + " (for " + it.title + ")") + '">open workspace \u2192</a>' : "";
        return '<div class="st-row"><span class="st-title">' + esc(it.title) + '</span>'
          + '<span class="st-kind st-' + it.kind + '">' + it.kind + '</span>'
          + '<span class="st-ws">' + esc(it.workspace) + '</span>' + link + '</div>';
      }).join("") : '<p class="ws-empty">No studies match.</p>';
    }
    inputEl.addEventListener("input", paint);
    paint();
  });
}

// ── Placeholder views (filled by later tasks) ─────────────────────────────────
function renderComingNext(root, title) {
  root.innerHTML = '<section><h2>' + esc(title) + '</h2><p class="ws-empty">Coming next.</p></section>';
}

// ── Ecosystem helpers (simulators list · group-by-method · plugins) ───────────
var KINDS = ["simulator", "workspace", "hybrid", "other"];

// Group repos by kind, preserving input order. Unknown/missing kinds go to "other".
export function groupByKind(repos) {
  var g = { simulator: [], workspace: [], hybrid: [], other: [] };
  (repos || []).forEach(function (r) {
    g[KINDS.indexOf(r.kind) >= 0 ? r.kind : "other"].push(r);
  });
  return g;
}

// Edges for one repo: what it reuses, who reuses it, and its simulator refs.
export function neighborsOf(repos, slug) {
  var out = { reuses: [], usedBy: [], simRefs: [] };
  var me = (repos || []).filter(function (r) { return r.slug === slug; })[0];
  if (!me) return out;
  out.reuses = (me.reuses || []).slice();
  out.simRefs = (me.simulator_refs || []).slice();
  (repos || []).forEach(function (r) {
    if (r.slug !== slug && (r.reuses || []).indexOf(slug) >= 0) out.usedBy.push(r.slug);
  });
  return out;
}

function methodChips(m) {
  var chips = [];
  Object.keys(m || {}).forEach(function (axis) {
    [].concat(m[axis] || []).forEach(function (v) {
      chips.push('<span class="chip" title="' + esc(axis) + '">' + esc(v) + '</span>');
    });
  });
  return chips.join("");
}

function methodValues(m) {
  var out = [];
  Object.keys(m || {}).forEach(function (axis) { [].concat(m[axis] || []).forEach(function (v) { out.push(v); }); });
  return out;
}

// The Simulators tab: just the simulator repos (workspaces have their own tab),
// filtered by a free-text query over name, slug, description and method tags.
export function simulatorRows(repos, query) {
  var q = String(query || "").trim().toLowerCase();
  return (repos || []).filter(function (r) { return r && r.kind === "simulator"; })
    .filter(function (r) {
      if (!q) return true;
      var blob = [r.name, r.slug, r.description].concat(methodValues(r.methods)).join(" ").toLowerCase();
      return blob.indexOf(q) >= 0;
    });
}

// The Simulators list organized by modeling formalism, for comparing options at a
// glance. Filters to simulators (honoring the search query) then groups them under
// each formalism in the axis order; a simulator with several formalisms appears in
// each of its groups, empty groups are dropped, and simulators with no formalism
// metadata collect under `untagged`. Pure + exported for node tests.
export function simulatorsByMethod(repos, axes, query) {
  var sims = simulatorRows(repos, query);
  var f = (axes && axes.formalism) || {};
  var labels = f.labels || {};
  var groups = (f.order || []).map(function (key) {
    return {
      key: key,
      label: labels[key] || key,
      sims: sims.filter(function (r) {
        return r.methods && [].concat(r.methods.formalism || []).indexOf(key) >= 0;
      })
    };
  }).filter(function (g) { return g.sims.length; });
  var untagged = sims.filter(function (r) {
    return !r.methods || !(r.methods.formalism && r.methods.formalism.length);
  });
  return { groups: groups, untagged: untagged };
}

export function filterPlugins(plugins, query) {
  var q = String(query || "").trim().toLowerCase();
  return (plugins || []).filter(function (p) {
    if (!q) return true;
    var blob = [p.display_name, p.name, p.description]
      .concat([].concat(p.adds || [])).concat([].concat(p.requires || [])).join(" ").toLowerCase();
    return blob.indexOf(q) >= 0;
  });
}

function simulatorRowHtml(r) {
  var href = (r.published && r.dashboard_url) ? r.dashboard_url : r.source;
  var open = href ? ' href="' + esc(href) + '" target="_blank" rel="noopener"' : '';
  var tag = href ? 'a' : 'div';
  var chips = methodChips(r.methods);
  return '<li class="sim-item"><' + tag + ' class="sim-row"' + open + '>'
    + '<span class="sim-name">' + esc(r.name || r.slug) + '</span>'
    + (r.description ? '<span class="sim-desc">' + esc(r.description) + '</span>' : '')
    + (href ? '<span class="sim-go" aria-hidden="true">&#8599;</span>' : '')
    + '</' + tag + '>'
    + (chips ? '<div class="sim-chips">' + chips + '</div>' : '')
    + '</li>';
}

// Browse-only plugin cards (no install: the hub is a static site). Empty/null → hidden.
export function renderPlugins(host, plugins) {
  if (!plugins || !plugins.length) { host.innerHTML = ""; return; }
  var list = function (a) { return [].concat(a || []).join(", "); };
  host.innerHTML = '<div class="ex-group"><div class="ws-head"><h2>Plugins</h2><span class="ws-count">' + plugins.length + '</span></div>'
    + '<div class="ex-grid">' + plugins.map(function (p) {
      var adds = list(p.adds), req = list(p.requires);
      return '<div class="pl-card">'
        + '<div class="ex-top"><span class="ex-name">' + esc(p.display_name || p.name || "") + '</span></div>'
        + (p.description ? '<p class="ex-desc">' + esc(p.description) + '</p>' : '')
        + (adds ? '<p class="pl-meta"><b>Adds</b> ' + esc(adds) + '</p>' : '')
        + (req ? '<p class="pl-meta"><b>Requires</b> ' + esc(req) + '</p>' : '')
        + (p.repo ? '<p class="pl-meta"><a href="' + esc(p.repo) + '" target="_blank" rel="noopener">Repository</a></p>' : '')
        + '</div>';
    }).join("") + '</div></div>';
}

// The Simulators tab — a searchable list of the ecosystem's simulator repos, with a
// "Group by method" toggle that organizes the same list under each modeling formalism
// (absorbing the old Methods tab) so you can compare options within a formalism.
function renderSimulators(root, state) {
  root.innerHTML = '<section id="simulators">'
    + '<input class="ws-search" id="sim-search" type="search" placeholder="Search simulators…" aria-label="Search simulators" disabled>'
    + '<div class="ws-head"><h2>Simulators</h2><span class="ws-count" id="sim-count"></span>'
    +   '<div class="sim-group-toggle" role="tablist" aria-label="Arrange simulators">'
    +     '<button type="button" id="sim-view-list" class="sim-group-btn is-active" role="tab" aria-selected="true">List</button>'
    +     '<button type="button" id="sim-view-method" class="sim-group-btn" role="tab" aria-selected="false">By method</button>'
    +   '</div></div>'
    + '<ul class="sim-list" id="sim-list"></ul>'
    + '<div class="sim-groups" id="sim-groups" hidden></div>'
    + '<p class="ws-empty" id="sim-empty" hidden></p></section>';
  var sec = root.querySelector("#simulators");
  var searchEl = sec.querySelector("#sim-search");
  var listEl = sec.querySelector("#sim-list");
  var groupsEl = sec.querySelector("#sim-groups");
  var emptyEl = sec.querySelector("#sim-empty");
  var countEl = sec.querySelector("#sim-count");
  var btnList = sec.querySelector("#sim-view-list");
  var btnMethod = sec.querySelector("#sim-view-method");
  var byMethod = false;
  state.then(function (d) {
    if (!root.contains(sec)) return;
    var repos = (d.ecosystem && d.ecosystem.repos) || null;
    if (!repos) { listEl.hidden = true; emptyEl.hidden = false; emptyEl.textContent = "Ecosystem data unavailable."; return; }
    var axes = (d.ecosystem && d.ecosystem.method_axes) || null;
    searchEl.disabled = false;
    if (!axes) btnMethod.disabled = true;   // no formalism taxonomy → no grouping
    var total = simulatorRows(repos, "").length;
    function groupHtml(g) {
      var sec2 = g.groups.map(function (grp) {
        return '<div class="sim-group"><div class="ws-head"><h3>' + esc(grp.label)
          + '</h3><span class="ws-count">' + grp.sims.length + '</span></div>'
          + '<ul class="sim-list">' + grp.sims.map(simulatorRowHtml).join("") + '</ul></div>';
      }).join("");
      var un = g.untagged.length
        ? '<div class="sim-group sim-group-untagged"><div class="ws-head"><h3>Other</h3>'
          + '<span class="ws-count">' + g.untagged.length + '</span></div>'
          + '<p class="ex-hint">No modeling-formalism metadata yet.</p>'
          + '<ul class="sim-list">' + g.untagged.map(simulatorRowHtml).join("") + '</ul></div>'
        : '';
      return sec2 + un;
    }
    function paint() {
      var q = (searchEl.value || "").trim();
      var shown = simulatorRows(repos, q);
      countEl.textContent = q ? (shown.length + " of " + total) : (total + (total === 1 ? " simulator" : " simulators"));
      emptyEl.hidden = shown.length !== 0;
      if (!shown.length) {
        emptyEl.textContent = q ? "No simulators match your search." : "No simulators yet.";
        listEl.hidden = true; groupsEl.hidden = true; return;
      }
      if (byMethod && axes) {
        groupsEl.innerHTML = groupHtml(simulatorsByMethod(repos, axes, q));
        groupsEl.hidden = false; listEl.hidden = true;
      } else {
        listEl.innerHTML = shown.map(simulatorRowHtml).join("");
        listEl.hidden = false; groupsEl.hidden = true;
      }
    }
    function setView(method) {
      byMethod = method;
      btnMethod.classList.toggle("is-active", method); btnMethod.setAttribute("aria-selected", method ? "true" : "false");
      btnList.classList.toggle("is-active", !method); btnList.setAttribute("aria-selected", method ? "false" : "true");
      paint();
    }
    btnList.addEventListener("click", function () { setView(false); });
    btnMethod.addEventListener("click", function () { setView(true); });
    searchEl.addEventListener("input", paint);
    paint();
  });
}

// The Plugins tab — searchable browse-only plugin cards (reuses renderPlugins).
function renderPluginsView(root, state) {
  root.innerHTML = '<section id="plugins">'
    + '<input class="ws-search" id="pl-search" type="search" placeholder="Search plugins…" aria-label="Search plugins" disabled>'
    + '<div id="pl-host"></div>'
    + '<p class="ws-empty" id="pl-empty" hidden></p></section>';
  var sec = root.querySelector("#plugins");
  var searchEl = sec.querySelector("#pl-search");
  var host = sec.querySelector("#pl-host");
  var emptyEl = sec.querySelector("#pl-empty");
  state.then(function (d) {
    if (!root.contains(sec)) return;
    var plugins = d.plugins || null;
    if (!plugins || !plugins.length) { emptyEl.hidden = false; emptyEl.textContent = "No plugins yet."; return; }
    searchEl.disabled = false;
    function paint() {
      var shown = filterPlugins(plugins, searchEl.value);
      renderPlugins(host, shown);
      emptyEl.hidden = shown.length !== 0;
      if (!shown.length) emptyEl.textContent = "No plugins match your search.";
    }
    searchEl.addEventListener("input", paint);
    paint();
  });
}
/* The Contribute view (the #/build route; nav label "Contribute"). Covers BOTH
   actions, balanced: run an existing read-only workspace locally, and publish your
   own. Pure + exported for node tests. */
export function contributeHtml() {
  function cmd(c) { return '<pre><code>' + esc(c) + '</code></pre>'; }
  var TEMPLATE = "https://github.com/vivarium-collective/viva-template";
  var DOCS = "https://vivarium-collective.github.io/viva-docs/";
  // Run an existing workspace locally — the "these snapshots are read-only, but
  // every one runs on your machine" on-ramp. (Parens avoid ASI on the return.)
  return (
    '<section><div class="ws-head"><h2>Run a workspace locally</h2></div>'
    + '<p class="ex-hint">Every workspace in the directory is a read-only snapshot — and each one runs on your machine. Open a workspace, hit “View source” for its repo, then:</p>'
    + '<div class="bd-card">'
    + cmd("git clone https://github.com/vivarium-collective/<workspace-repo> my-workspace\n"
        + "cd my-workspace\n"
        + "uv venv .venv && source .venv/bin/activate\n"
        + "uv pip install -e \".[dev]\"            # pulls in vivarium-workbench\n"
        + "vivarium-workbench serve --workspace .  # the full, writable workbench")
    + '<p>You now have the same workbench, running against your own clone — writable, runnable, yours to extend.</p></div></section>'
    + '<section><div class="ws-head"><h2>Start your own</h2></div>'
    + '<p class="ex-hint">Spin up your own Vivarium workspace in a few minutes.</p>'
    + '<div class="bd-card"><h3>Path A: Standalone (recommended)</h3>'
    + '<p>Create a repo from the template, or clone it.</p>'
    + '<div class="cta" style="margin-bottom:12px"><a class="btn primary" href="' + TEMPLATE + '" target="_blank" rel="noopener">Use this template</a></div>'
    + cmd("git clone " + TEMPLATE + " my-workspace")
    + '<p>Then, inside the repo:</p>'
    + cmd("bash use-this-template-init.sh        # prompts for workspace name, renders templates\n"
        + "uv venv .venv && source .venv/bin/activate\n"
        + "uv pip install -e \".[dev]\"            # pulls in vivarium-workbench\n"
        + "bash scripts/serve.sh                 # or: vivarium-workbench serve --workspace .")
    + '</div>'
    + '<div class="bd-card"><h3>Path B: AI-augmented</h3>'
    + '<p>Install the <code>viva-superpowers</code> Claude Code plugin, then run this inside Claude Code:</p>'
    + cmd("/viva-workspace my-project")
    + '</div></section>'
    + '<section><div class="ws-head"><h2>Publish</h2></div>'
    + '<p class="ex-hint">Two levels: show up in the directory, and host a live dashboard.</p>'
    + '<div class="bd-card"><h3>1. Appear in the ecosystem catalog</h3>'
    + '<p>Add the GitHub topic <code>viva</code> to your repo. Your repo description and topics become your catalog description and tags. The repo must be public and not archived.</p>'
    + cmd("gh repo edit vivarium-collective/<your-repo> --add-topic viva")
    + '<p>Or use the repo page: About, the gear icon, Topics.</p></div>'
    + '<div class="bd-card"><h3>2. Publish an interactive dashboard</h3>'
    + '<p>Add the workbench publish workflow (hub mode) to your repo. Your workbench is then built and served at <code>&lt;repo&gt;.vivaworkbench.org</code>, and it shows up as a published workbench in the directory on the next refresh. The workflow is moving to shared reusable workflows, so follow the maintained steps in the docs and the template repo.</p>'
    + '<div class="cta"><a class="btn ghost" href="' + DOCS + '" target="_blank" rel="noopener">viva-docs</a>'
    + '<a class="btn ghost" href="' + TEMPLATE + '" target="_blank" rel="noopener">viva-template</a></div></div></section>'
    + '<section><div class="cta"><a class="btn primary" href="' + DOCS + '" target="_blank" rel="noopener">Read the docs</a></div></section>'
  );
}

function renderContribute(root, state) { root.innerHTML = contributeHtml(); }

var VIEWS = { workspaces: renderWorkspaces, simulators: renderSimulators, plugins: renderPluginsView, build: renderContribute };

export function render(route, state) {
  var root = document.getElementById("view");
  VIEWS[route](root, state);
  document.querySelectorAll("nav.hub-nav a").forEach(function (a) {
    if (a.getAttribute("data-route") === route) a.setAttribute("aria-current", "page");
    else a.removeAttribute("aria-current");
  });
}

if (typeof document !== "undefined") {
  var state = loadData(fetch.bind(globalThis));
  var go = function () { render(routeFromHash(location.hash), state); };
  window.addEventListener("hashchange", go);
  go();
}
