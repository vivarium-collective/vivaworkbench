# Ecosystem Explorer Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Turn vivaworkbench.org into a discovery front door — a slim, hash-routed shell over catalog data with four views (Explore map, Methods grid, Workspaces & Studies, Build) — by classifying repos as simulator/workspace/hybrid in the catalog and rendering the existing `ecosystem-index.json` data on the hub.

**Architecture:** Three layers. (1) viva-catalog `derive_kind` gains a `hybrid` branch — the only catalog change. (2) vivaworkbench `build_registry.py` accepts hybrids into the directory, computes `published`/`dashboard_url` hub-side for workspace+hybrid repos, and emits a slim same-origin `ecosystem.json`. (3) vivaworkbench `index.html` becomes a slim shell loading `ecosystem.json`, with four views rendered by pure functions in a new node-testable `app.js`.

**Tech Stack:** Python 3.12 (stdlib only + pyyaml, as both repos already use), vanilla JS (no framework, no bundler), GitHub Pages (repo-root serve), GitHub Actions.

**Spec:** `docs/superpowers/specs/2026-12-11-ecosystem-explorer-design.md`

**Two PRs, no hard merge order.** Task 1 lands in **viva-catalog** (its own worktree/PR). Tasks 2–7 land in **vivaworkbench** (the `feat/ecosystem-explorer` worktree/PR). The hub's "accept hybrid" change (Task 2) is forward-compatible, so the two PRs may merge in either order; `hybrid` repos simply surface once both are in.

## Global Constraints

- **No AI attribution** in any commit message or PR body/title (no `Co-Authored-By`, no "Generated with" footer). Repo/user convention, overrides any default.
- **Catalog stays pure-data:** the Task 1 change adds NO network I/O to `build_ecosystem_index.py`. All reachability/`published` logic is hub-side.
- **Hub stays zero-toolchain:** no framework, no bundler, no build step. `index.html` + `app.js` served from the repo root; `registry.yml` keeps serving data from `main` root.
- **`ecosystem.json` is slim:** per repo, only `{slug, name, kind, published, dashboard_url, source, description, methods, counts, reuses, simulator_refs, studies[names], investigations[names]}`. NO per-process/step descriptions, NO investigation `status`, NO `cloned`.
- **`published`/`dashboard_url` are computed hub-side** (in `build_registry.py`), probed only for `kind in {workspace, hybrid}`; `simulator`/`other` are `published:false` with no probe.
- **Tests are plain assert runners**, no pytest/jest: `python3 tests/test_*.py` (exit non-zero on failure) and `node tests/js/test_*.mjs`. JS pure functions live in `app.js` and are importable in node (ESM `export`, or the `global`-assign + require pattern already used in vivarium-workbench `tests/js`).
- **Graceful missing data:** ~45% of repos have no `methods` block; some have empty `reuses`/`simulator_refs`; `ecosystem.json` may be absent on first deploy. No view may crash or white-screen on any of these.

## Review Focus

- **A `kind: hybrid` repo must appear in BOTH `workspaces.json` (if published) AND Explore.** The easy miss is `build_entry` keeping its `kind != "workspace"` early-return. Task 2 test `test_build_entry_accepts_hybrid` pins it.
- **A repo with no `methods` block** must render in Explore (card with no method chips) and be countable as "untagged" in Methods without error. Task 4 `test_group_by_kind_untagged` and Task 5 `test_methods_grid_tolerates_untagged` pin it.
- **Empty `reuses`/`simulator_refs`** must make edge-highlight a no-op, not throw. Task 4 `test_neighbors_empty` pins it.
- **`ecosystem.json` missing/unfetchable on first load** must degrade to a usable page (at minimum the Workspaces directory from `workspaces.json`), not a blank screen. Task 3 `test_router_default_safe` + an explicit fetch-failure guard in the data-load path pin it.
- **A dashboard probe that times out during the registry build** must yield `published:false` for that repo, never abort the build. Task 2 `test_resolve_published_handles_unreachable` pins it.

---

## Task 1: viva-catalog — `derive_kind` gains `hybrid`

**Repo/worktree:** `viva-catalog` (create `git worktree add ../viva-catalog--hybrid-kind -b feat/hybrid-kind origin/main`).

**Files:**
- Modify: `scripts/build_ecosystem_index.py` — `derive_kind` (≈L260)
- Create: `tests/test_derive_kind.py`
- Modify: `.github/workflows/validate.yml` — add a step running the test

**Interfaces:**
- Consumes: existing `derive_kind(counts: dict, steps: list | None) -> str` and module-level `_INFRA_EDGE_KINDS`.
- Produces: `derive_kind` now returns one of `"simulator" | "workspace" | "hybrid" | "other"`. `hybrid` = has studies/investigations AND a non-zero non-infra simulation signal.

- [ ] **Step 1: Write the failing test** `tests/test_derive_kind.py`

Import without running main: `import sys, pathlib; sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1] / "scripts")); from build_ecosystem_index import derive_kind`. Assertions:
```
# hybrid: studies + own non-infra engine artifacts
assert derive_kind({"studies":1,"processes":2,"steps":0,"composites":1,"investigations":0}) == "hybrid"
# workspace: studies, no engine artifacts
assert derive_kind({"studies":2,"processes":0,"steps":0,"composites":0,"investigations":1}) == "workspace"
# simulator: engine artifacts, no studies
assert derive_kind({"studies":0,"processes":3,"steps":1,"composites":0,"investigations":0}) == "simulator"
# other: nothing
assert derive_kind({"studies":0,"processes":0,"steps":0,"composites":0,"investigations":0}) == "other"
# infra-only steps do NOT make a studies-bearing repo hybrid (reuses _INFRA_EDGE_KINDS)
assert derive_kind({"studies":1,"processes":0,"steps":1,"composites":0,"investigations":0},
                   steps=[{"name":"E","kind":"emitter"}]) == "workspace"
print("ok")
```

- [ ] **Step 2: Run test, verify it fails**

Run: `python3 tests/test_derive_kind.py`
Expected: FAIL — first assert (`hybrid`) raises AssertionError (current code returns `workspace`).

- [ ] **Step 3: Implement the `hybrid` branch in `derive_kind`**

Keep the existing `sim_signal` computation (the `n_steps` infra-exclusion via `_INFRA_EDGE_KINDS` is reused unchanged). Reorder the returns so that `studies > 0 and sim_signal > 0` returns `"hybrid"` before the `studies > 0 → "workspace"` branch. Update the docstring to document the four kinds.

- [ ] **Step 4: Run test, verify it passes**

Run: `python3 tests/test_derive_kind.py`
Expected: `ok`

- [ ] **Step 5: Regenerate the ledger and sanity-check hybrid count**

Run: `python3 scripts/build_ecosystem_index.py` (no network change) then
`python3 -c "import json;d=json.load(open('viva_catalog/ecosystem-index.json'));from collections import Counter;print(Counter(r['kind'] for r in d['repos']))"`
Expected: a `hybrid` bucket appears (≈15–25 repos), `workspace`+`hybrid` roughly equals the prior `workspace` count (≈36), `simulator`≈55 unchanged.

- [ ] **Step 6: Gate the test in CI**

In `.github/workflows/validate.yml`, add after the existing validate steps:
`- name: derive_kind` / `run: python3 tests/test_derive_kind.py`. Add `tests/test_derive_kind.py` and `scripts/build_ecosystem_index.py` to the workflow's path filter if one is present.

- [ ] **Step 7: Commit**
```bash
git add scripts/build_ecosystem_index.py tests/test_derive_kind.py .github/workflows/validate.yml viva_catalog/ecosystem-index.json
git commit -m "feat(index): classify repos with both studies and own engine code as hybrid"
```

---

## Task 2: vivaworkbench — `build_registry.py` accepts hybrids, computes `published`, emits slim `ecosystem.json`

**Repo/worktree:** `vivaworkbench` (`feat/ecosystem-explorer`, already created).

**Files:**
- Modify: `scripts/build_registry.py` — `build_entry`, add `resolve_published`, add `slim_entry` + `build_ecosystem`, `main`/write path
- Modify: `.github/workflows/registry.yml` — `git add ecosystem.json`
- Create: `.github/workflows/ci.yml` — runs python + node tests on PRs
- Create: `tests/test_build_registry.py`

**Interfaces:**
- Consumes: existing `ledger_entries()`, `resolve_dashboard_url(owner, repo) -> str`, `url_ok(url) -> bool`, `owner_repo(source) -> (owner, repo)`, `build_entry(led, allow)`.
- Produces:
  - `resolve_published(led: dict) -> tuple[str, bool]` — returns `(dashboard_url, published)`; probes only when `led["kind"] in {"workspace","hybrid"}`, else `("", False)`; never raises on an unreachable URL.
  - `slim_entry(led: dict, dashboard_url: str, published: bool) -> dict` — the pure ledger→slim transform (see schema in Global Constraints). No network.
  - `build_ecosystem() -> dict` — `{generated_at, method_axes, repos:[slim_entry...]}` over ALL ledger entries.
  - A second written artifact `ecosystem.json` alongside `workspaces.json`.

- [ ] **Step 1: Write the failing test** `tests/test_build_registry.py`

Import via `sys.path.insert(0,"scripts"); import build_registry as br`. Assertions (pure functions only — no network):
```
# slim_entry keeps the right fields and drops prose
led = {"repo":"x","name":"X","kind":"hybrid","source":"https://github.com/o/x","description":"d",
       "methods":{"formalism":["fba"]},"counts":{"processes":1,"studies":1},
       "reuses":["y"],"simulator_refs":[],
       "studies":[{"name":"s1"}],"investigations":[{"name":"i1","description":"ignored"}],
       "processes":[{"name":"P","description":"DROP ME"}],"cloned":True}
e = br.slim_entry(led, "https://x.vivaworkbench.org", True)
assert e["kind"]=="hybrid" and e["published"] is True and e["dashboard_url"]=="https://x.vivaworkbench.org"
assert e["studies"]==["s1"] and e["investigations"]==["i1"]        # names only
assert "processes" not in e and "cloned" not in e and "status" not in str(e)  # prose/internals dropped
assert e["methods"]=={"formalism":["fba"]} and e["reuses"]==["y"]
# resolve_published does not probe non-workspace/hybrid kinds
assert br.resolve_published({"kind":"simulator","source":"https://github.com/o/s"}) == ("", False)
# build_entry (directory) accepts hybrid — monkeypatch the probes to avoid network
br.resolve_dashboard_url = lambda o,r: "https://h.vivaworkbench.org"
br.fetch_json = lambda u: {} if u.endswith("hub.json") else {}
led_h = {"kind":"hybrid","source":"https://github.com/o/h","name":"H","description":"d","tags":[]}
assert br.build_entry(led_h, {}) is not None            # was None before (kind!=workspace)
print("ok")
```
Add a separate test `test_resolve_published_handles_unreachable`: monkeypatch `br.url_ok = lambda u: False` and assert `resolve_published({"kind":"workspace","source":".../w"}) == ("", False)` with no exception.

- [ ] **Step 2: Run test, verify it fails**

Run: `python3 tests/test_build_registry.py`
Expected: FAIL — `slim_entry`/`resolve_published` undefined, and `build_entry(led_h,...)` returns `None` on `kind != "workspace"`.

- [ ] **Step 3: Implement**

In `build_entry`, change the early-return guard from `led.get("kind") != "workspace"` to `led.get("kind") not in ("workspace", "hybrid")`. Add `resolve_published` (reuses `resolve_dashboard_url`+`url_ok`, guarded by kind, try/except → `("",False)` on error). Add `slim_entry` (pure projection; `studies`/`investigations` mapped to `[d["name"] for d in ...]` tolerating str or dict). Add `build_ecosystem()` iterating `ledger_entries()`, calling `resolve_published` then `slim_entry`, copying `method_axes` verbatim from the raw ledger. In the write path (`main`/`--write`), also write `ecosystem.json` via `json.dumps(build_ecosystem(), indent=2, ensure_ascii=False)+"\n"`.

- [ ] **Step 4: Run test, verify it passes**

Run: `python3 tests/test_build_registry.py`
Expected: `ok`

- [ ] **Step 5: Add hub CI + wire ecosystem.json into registry.yml**

Create `.github/workflows/ci.yml` (on `pull_request`): checkout, setup-python 3.12, `pip install pyyaml`, then `for f in tests/test_*.py; do python3 "$f"; done` and (if `node` present) `for f in tests/js/test_*.mjs; do node "$f"; done`. In `registry.yml`, add `ecosystem.json` to the `git add` line and to the "changed?" check so the job commits when either file changes.

- [ ] **Step 6: Commit**
```bash
git add scripts/build_registry.py tests/test_build_registry.py .github/workflows/registry.yml .github/workflows/ci.yml
git commit -m "feat(registry): emit slim ecosystem.json, admit hybrids, compute published hub-side"
```

---

## Task 3: vivaworkbench — slim shell (extract `app.js`, router, nav, data-load, Workspaces view)

**Files:**
- Create: `app.js` — the hub's JS, node-importable pure functions + DOM wiring
- Modify: `index.html` — add top nav + view container; load `app.js`; move the existing directory markup into the `#/workspaces` view
- Create: `tests/js/test_router.mjs`

**Interfaces:**
- Consumes: the existing inline directory render/search/detail code (move it verbatim into `app.js`); `workspaces.json`; `ecosystem.json`.
- Produces (pure, exported from `app.js`):
  - `routeFromHash(hash: string) -> "explore"|"methods"|"workspaces"|"build"` — unknown/empty → `"explore"`.
  - `loadData(fetchFn) -> Promise<{ecosystem, workspaces}>` — tolerates a failed `ecosystem.json` fetch (returns `ecosystem: null`) so the page still works.

- [ ] **Step 1: Write the failing test** `tests/js/test_router.mjs`
```
import { routeFromHash, loadData } from "../../app.js";
import assert from "node:assert";
assert.equal(routeFromHash("#/methods"), "methods");
assert.equal(routeFromHash("#/workspaces"), "workspaces");
assert.equal(routeFromHash(""), "explore");          // default-safe
assert.equal(routeFromHash("#/nonsense"), "explore");
// loadData tolerates a failed ecosystem.json fetch (first-deploy / offline)
const fakeFetch = (u) => u.includes("ecosystem")
  ? Promise.reject(new Error("404"))
  : Promise.resolve({ json: () => Promise.resolve({ workspaces: [{slug:"w"}] }) });
const d = await loadData(fakeFetch);
assert.equal(d.ecosystem, null);                     // degraded, not thrown
assert.deepEqual(d.workspaces, [{slug:"w"}]);        // directory still usable
console.log("ok");
```

- [ ] **Step 2: Run test, verify it fails**

Run: `node tests/js/test_router.mjs`
Expected: FAIL — cannot resolve `routeFromHash`/`loadData` / `app.js` missing.

- [ ] **Step 3: Implement the shell**

Create `app.js` as an ESM module: implement `routeFromHash` and `loadData`; move the existing directory code (search, tag filter, row/detail, per-workspace fetch) in as the Workspaces view renderer; add a `render(route)` dispatch and a `hashchange` listener defaulting to `explore`. In `index.html`: add a slim top nav (`Explore · Methods · Workspaces · Build` as `#/…` links), a single `<main id="view">` container, keep the hero, and `<script type="module" src="/app.js"></script>`. The Workspaces view must still show the directory exactly as today. Other views render a `"Coming next"` placeholder for now.

- [ ] **Step 4: Run test, verify it passes**

Run: `node tests/js/test_router.mjs`
Expected: `ok`

- [ ] **Step 5: Verify the directory still works (no-regression)**

Serve locally (`python3 -m http.server` in the worktree) and confirm `#/workspaces` renders the directory with search/filter/detail. (Browser step — record what you checked.)

- [ ] **Step 6: Commit**
```bash
git add app.js index.html tests/js/test_router.mjs
git commit -m "feat(hub): slim hash-routed shell; directory becomes the Workspaces view"
```

---

## Task 4: vivaworkbench — Explore view (grouped map + reuse/pin edges)

**Files:**
- Modify: `app.js` — add `groupByKind`, `neighborsOf`, Explore renderer
- Modify: `index.html`/CSS — Explore styles (reuse existing tokens)
- Create: `tests/js/test_explore.mjs`

**Interfaces:**
- Consumes: `ecosystem.json` `repos` (with `kind`, `published`, `methods`, `reuses`, `simulator_refs`).
- Produces (pure):
  - `groupByKind(repos) -> {simulator:[], workspace:[], hybrid:[], other:[]}` — stable order; untagged repos still grouped.
  - `neighborsOf(repos, slug) -> {reuses:string[], usedBy:string[], simRefs:string[]}` — empty arrays when the repo has no edges or is unknown.

- [ ] **Step 1: Write the failing test** `tests/js/test_explore.mjs`
```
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
```

- [ ] **Step 2: Run test, verify it fails** — Run: `node tests/js/test_explore.mjs` → FAIL (functions undefined).

- [ ] **Step 3: Implement** `groupByKind`, `neighborsOf`, and the Explore renderer (kind sections; each repo a card with name, description, method chips when present, a `published` badge linking to `dashboard_url`; selecting a card highlights neighbor cards computed by `neighborsOf`). Pick the simplest sleek highlight (CSS class on neighbors) per the design's "left to the builder".

- [ ] **Step 4: Run test, verify it passes** — `node tests/js/test_explore.mjs` → `ok`

- [ ] **Step 5: Browser-verify** Explore renders grouped, badges link out, selecting highlights neighbors, untagged repos show without chips.

- [ ] **Step 6: Commit** `git commit -m "feat(hub): Explore view — grouped ecosystem map with reuse/pin edges"`

---

## Task 5: vivaworkbench — Methods view (grid over the four axes)

**Files:**
- Modify: `app.js` — add `methodsGrid`, Methods renderer
- Modify: `index.html`/CSS — grid styles
- Create: `tests/js/test_methods.mjs`

**Interfaces:**
- Consumes: `ecosystem.json` `method_axes` + per-repo `methods`.
- Produces (pure): `methodsGrid(repos, axes) -> {rows: [{key,label,repos:string[]}], untagged: string[]}` — rows ordered by `axes.formalism.order`, labels from `axes.formalism.labels`; repos with no `methods` go to `untagged`.

- [ ] **Step 1: Write the failing test** `tests/js/test_methods.mjs`
```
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
```

- [ ] **Step 2: Run, verify fail** — `node tests/js/test_methods.mjs` → FAIL.
- [ ] **Step 3: Implement** `methodsGrid` + the Methods renderer (rows = formalism in axis order, each listing repo chips; an "untagged" affordance for `untagged`). Secondary grouping by scale is builder's choice.
- [ ] **Step 4: Run, verify pass** — `ok`.
- [ ] **Step 5: Browser-verify** grid renders in axis order, untagged section present, no crash with sparse data.
- [ ] **Step 6: Commit** `git commit -m "feat(hub): Methods view — coverage grid over the catalog method axes"`

---

## Task 6: vivaworkbench — Workspaces & Studies (aggregate studies/investigations list)

**Files:**
- Modify: `app.js` — add `aggregateStudies`, extend the Workspaces view
- Create: `tests/js/test_studies.mjs`

**Interfaces:**
- Consumes: `ecosystem.json` `repos` (`studies`, `investigations` as name lists; `slug`, `name`, `published`, `dashboard_url`).
- Produces (pure): `aggregateStudies(repos) -> [{title, kind:"study"|"investigation", workspace, workspaceSlug, href}]` — flattens names across repos; `href` points at the owning workspace (dashboard_url when published, else the repo source). Sorted by workspace then title.

- [ ] **Step 1: Write the failing test** `tests/js/test_studies.mjs`
```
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
```

- [ ] **Step 2: Run, verify fail** → FAIL.
- [ ] **Step 3: Implement** `aggregateStudies` + render the list below the directory in the Workspaces view (title, kind tag, owning workspace, open-workspace link). No status column (per spec); no per-study cross-origin fetch.
- [ ] **Step 4: Run, verify pass** → `ok`.
- [ ] **Step 5: Browser-verify** the list renders under the directory and links open the right workspace.
- [ ] **Step 6: Commit** `git commit -m "feat(hub): aggregate studies & investigations list in the Workspaces view"`

---

## Task 7: vivaworkbench — Build view (start + publish quickstart)

**Files:**
- Modify: `app.js` — Build renderer (mostly static content)
- Modify: `index.html`/CSS — Build styles

**Interfaces:**
- Consumes: nothing dynamic (static content; may link to `ecosystem.json` counts for a "N simulators / M workspaces" line, optional).
- Produces: a static Build view.

- [ ] **Step 1: Assemble canonical commands** — read viva-template README + viva-catalog `CONTRIBUTING.md` + viva-docs to copy the real init/run/publish steps (do NOT invent commands). Capture: the "Use this template" URL, the local init/run CLI, and the publish steps (tag with the discovery topic, add the publish workflow, how the dispatch surfaces it).

- [ ] **Step 2: Implement the Build renderer** — two blocks: **Start** ("Use this template" button + copy-paste CLI) and **Publish** (the exact steps + a note that the instant-push dispatch / 3h crawl surfaces it in the directory), plus a link to viva-docs. Reuse existing button/card classes.

- [ ] **Step 3: Browser-verify** — Build view renders, the template link and copy buttons work, commands match the sourced canonical ones.

- [ ] **Step 4: Commit** `git commit -m "feat(hub): Build view — start-your-own + publish quickstart"`

---

## Notes for execution

- **Worktrees:** Task 1 needs a fresh `viva-catalog` worktree off `origin/main`; Tasks 2–7 run in the existing `vivaworkbench--ecosystem-explorer` worktree. Each implementer dispatch names its worktree explicitly.
- **No editable-install concern:** both repos run scripts directly; tests import from `scripts/` via `sys.path`, so run tests from the repo root of the relevant worktree.
- **Two PRs at the end:** one for viva-catalog (Task 1), one for vivaworkbench (Tasks 2–7). Report both URLs; do not merge (user approves merges).
