# vivaworkbench.org ⇄ viva-catalog deeper integration — Ecosystem Explorer

**Status:** approved design (2026-12-11), ready for planning
**Spans:** `viva-catalog` (source of truth) and `vivaworkbench` (display); no change to `vivarium-workbench` core.

## Intent & why

Today vivaworkbench.org is a single landing page whose only dynamic content is
the **published-workspaces directory** (`workspaces.json`). A newcomer cannot
see what the ecosystem *is* — which simulators exist, what methods they cover,
what studies and investigations people have built, how the pieces reuse each
other — before deciding to build. And there is no on-ramp from "browse" to
"start your own."

viva-catalog already scans the whole ecosystem every few hours and publishes a
rich `ecosystem-index.json` (92 repos, with per-repo methods, reuse edges,
studies/investigations, process/step inventories). That data is almost entirely
**unused by the site**. This project turns vivaworkbench.org into a **discovery
front door**: a slim shell over the catalog data with four focused views —
**Explore (ecosystem map), Methods (grid), Workspaces & Studies, Build** — so a
visitor can browse the ecosystem and then start and publish their own workspace,
reusing what already exists and staying sleek.

The guiding frame: **the catalog is the source of truth; vivaworkbench.org is
the display.** We add almost no new data; we render data we already publish.

## Goals

- Track and display **three repo kinds** — `simulator`, `workspace`, `hybrid`
  (a workspace that also ships its own processes/steps) — plus a **`published`**
  facet (has a live workbench dashboard). Not four exclusive buckets: published
  is orthogonal to kind.
- A **slim multi-view shell** on vivaworkbench.org (one page, hash-routed, no
  build step, no framework), with four views:
  - **Explore** — a clean grouped ecosystem map: repos grouped by kind,
    published ones badged, reuse + simulator-pin links on hover/click.
  - **Methods** — the methods grid over the catalog's four axes (formalism /
    scale / space / stoch).
  - **Workspaces & Studies** — browse built work: published workspaces (reusing
    today's directory), and a lightweight list of studies & investigations
    (name + owning workspace + open link; status is visible in the per-workspace
    detail, not the flat list — see Layer 3).
  - **Build** — a quickstart: "Use this template" + copy-paste init/run CLI +
    exact publish-to-vivaworkbench.org steps.
- **Maximal reuse:** one additive change in the catalog, one new slim JSON out
  of the *existing* registry builder/workflow, one page restructure that reuses
  the current directory code and CSS.
- Stay **sleek and fast**: the hub fetches a small, same-origin, hub-shaped JSON
  (not the full heavy ledger).

## Non-goals

- No second website. viva-catalog stays a pure-data repo.
- No click-into-full-study-results in v1 (names/status/link only; deeper study
  drill-in is a later iteration).
- No JS framework, bundler, or build step on the hub. Vanilla JS served from the
  repo root, as today.
- No change to the `repository_dispatch` instant-push contract or `registry.yml`
  trigger wiring (the reusable-workflows work owns that; this project must not
  perturb it).
- No change to `vivarium-workbench` (the engine/publish core).

## Anti-goals (would make this a failure even if it "works")

- A force-directed hairball or a dense data-app that reads as cluttered rather
  than sleek. The Explore view must stay legible at 90+ repos.
- Shipping the full `ecosystem-index.json` (with every process/step description)
  to every visitor — a heavy payload for a landing page.
- Duplicating the kind/hybrid derivation in two places. The catalog owns `kind`;
  the hub never re-derives it.
- Coupling the hub chrome to any workspace's publish pipeline.

## Constraints

- **GitHub Pages, repo-root serve.** vivaworkbench serves `main` root directly;
  any push to `main` deploys. No server; everything is static + client-side.
- **Data cadence.** `registry.yml` rebuilds the hub's data every 3h and on
  `repository_dispatch(type: publish)`. The new `ecosystem.json` must be built by
  the same job so it refreshes on the same cadence with no new workflow.
- **Same-origin preferred.** The hub should fetch its data from its own origin
  (`/ecosystem.json`, `/workspaces.json`) to avoid a cross-origin dependency on
  viva-catalog's Pages for the main render path.
- **Catalog change must be additive.** `derive_kind` is consumed elsewhere
  (domain map, catalog grouping); adding `hybrid` must not break existing
  `simulator`/`workspace`/`other` consumers that don't expect it — verify those
  consumers tolerate a new value, or gate the new value behind what they read.
- **No AI attribution** in commits or PRs (repo/user convention).

## Approaches considered

**Display surface (settled in brainstorming): B — slim explorer under one
shell.** Rejected: (A) one ever-growing scrolling page — crowds as the ecosystem
grows; (C) a full catalog data-app — most build, least "sleek landing."

**Hub rendering stack:**
- **A1 — extend the existing vanilla-JS page into a hash-routed shell
  (chosen).** Reuses current CSS + directory code, zero toolchain, stays on the
  repo-root Pages model, sleek.
- A2 — introduce a static-site generator / JS framework. New toolchain, breaks
  the push-to-root deploy, heavier; rejected.
- A3 — server-render per-view pages in the publish pipeline. Couples hub chrome
  to publishing; overkill; rejected.

**Data flow to the hub:**
- **Slim `ecosystem.json` emitted by `build_registry.py` (chosen).** Keeps the
  "view over the ledger" transform in one place (next to `workspaces.json`),
  keeps the payload small, same-origin. Approved recommendation.
- Direct client fetch of viva-catalog's full `ecosystem-index.json`. One fewer
  artifact, but ships the heavy ledger to every visitor and adds a cross-origin
  dependency; rejected.

**Hybrid modeling:**
- **Real `kind: hybrid` in the catalog (chosen).** Clean filters, single owner
  of the distinction. Approved recommendation.
- `workspace` + a derived "hybrid" badge computed in the hub. Two places compute
  it; rejected.

## Design — three layers

### Layer 1 — viva-catalog: `derive_kind` gains `hybrid` (ONLY this)

> **Correction (2026-12-11, after implementation):** an earlier draft claimed the
> catalog "already resolves `dashboard_url`" for the hub to read. The ground truth
> (verified on `origin/main`): `build_ecosystem_index.py` **does** probe
> `dashboard_url` — but only for `kind == "workspace"`, and the **published ledger
> carries 0/92 `dashboard_url` values** because those CI-side probes come back
> empty. So the hub cannot rely on the catalog's `dashboard_url`; it computes
> `published`/`dashboard_url` **authoritatively hub-side** (Layer 2). The catalog
> change in this layer is therefore just two things: the new `hybrid` branch in
> `derive_kind`, **and** extending the existing `dashboard_url` guard at
> `build_repo_entry` from `kind == "workspace"` to `kind in ("workspace","hybrid")`
> so hybrids don't lose their (catalog-side) `dashboard_url` on the next regen.
> (An interim builder-check, reading a stale local checkout, wrongly reported the
> catalog does no probing — corrected here.)

`derive_kind(counts, steps)` currently returns `workspace` when studies exist,
else `simulator` when simulation artifacts exist, else `other`. Change: when a
repo **has studies/investigations AND also ships its own non-infra simulation
artifacts** (processes / non-infra steps / composites), classify it `hybrid`
instead of `workspace`. Pure research programs (no own engine code) stay
`workspace`; pure engines stay `simulator`; infra-only stays `other`.

Precise rule (mirrors the existing simulator signal, reusing
`_INFRA_EDGE_KINDS`):

```
studies = counts.studies + counts.investigations
sim_signal = counts.processes + non_infra_steps + counts.composites
if studies > 0 and sim_signal > 0:  return "hybrid"
if studies > 0:                     return "workspace"
if sim_signal > 0:                  return "simulator"
return "other"
```

**Compatibility task (Review Focus) — now precise.** Within
`build_ecosystem_index.py`, `kind` is *written* (≈L453) and **never re-read**;
`method_axes` / `method_non_engines` / per-repo `methods` come from a static
`method_tags.yaml` keyed by repo name, independent of `kind`. So adding `hybrid`
is safe there. The one concrete consumer that would otherwise **drop repos** is
the hub's `build_registry.build_entry`, which bails on `kind != "workspace"`;
after this change it must accept `kind in {"workspace", "hybrid"}` or published
hybrids vanish from `workspaces.json`. **Verification (cheap):** `grep -rnE
'kind *[=!]=|kind.*in ' ` across both repos to confirm no other code path
branches on the enum before trusting rollout step 1.

### Layer 2 — vivaworkbench `build_registry.py`: also emit slim `ecosystem.json`

The builder already loads the ledger (`ledger_entries()`), probes reachability
(`resolve_dashboard_url`, `url_ok`), and renders `workspaces.json`. **The hub —
not the catalog — owns `published`/`dashboard_url`.** Today it probes only
`kind == "workspace"` repos; extend that to `kind in {"workspace", "hybrid"}`
(simulators/other can't have a dashboard → `published: false`, no probe). This
keeps the probe count essentially where it is now (workspaces + a handful of
hybrids), honors the "catalog stays pure-data" non-goal, and puts both fields on
the hub-built artifact where the directory already does its per-entry fetches.

Extend the builder to emit a second artifact, `ecosystem.json`, covering **all**
repos (not just published workspaces), hub-shaped and slim:

```jsonc
{
  "generated_at": "...",
  "method_axes": { /* copied verbatim from the ledger: formalism/scale/space/stoch labels+order */ },
  "repos": [
    {
      "slug": "cdFBA",
      "name": "cdFBA",
      "kind": "simulator",          // simulator | workspace | hybrid | other
      "published": false,            // has a live dashboard_url
      "dashboard_url": null,         // present when published
      "source": "https://github.com/vivarium-collective/cdFBA",
      "description": "…",
      "methods": { "formalism": ["fba"], "scale": ["network","population"], "space": ["compartmental"], "stoch": ["det"] },
      "counts": { "processes": 4, "steps": 2, "composites": 0, "studies": 0, "investigations": 0 },
      "reuses": ["viva-cobra"],      // edges: this repo reuses…
      "simulator_refs": [],          // edges: workspace -> sim repos its studies pin
      "studies": ["…names…"],        // names only (counts give totals)
      "investigations": ["…names…"]  // names only — ledger has {name, description}, NO status
    }
  ]
}
```

**Dropped from the hub payload** (kept in the full ledger, not shipped to
visitors): per-process/step **descriptions**, `cloned`, and other scan internals.
Keep names where a view lists them; drop prose.

`render()` currently returns only the workspaces wrapper; add a sibling writer so
`main()` writes both `workspaces.json` and `ecosystem.json`. The `registry.yml`
job must `git add ecosystem.json` alongside `workspaces.json` and commit when
either changed. **No trigger change** — same schedule + same
`repository_dispatch(type: publish)` wire.

### Layer 3 — vivaworkbench `index.html`: slim hash-routed shell + 4 views

Restructure the single page into a **thin client-side shell**:

- Keep the hero. Add a slim top nav: **Explore · Methods · Workspaces · Build**.
- A tiny hash router (`#/explore` default, `#/methods`, `#/workspaces`,
  `#/build`) shows one view at a time. No framework; a ~30-line
  route→render dispatch.
- One `fetch("ecosystem.json")` on load, cached in memory; each view renders from
  it. The Workspaces view additionally uses `workspaces.json` + the **existing**
  expandable-detail code (search, tag filter, per-workspace detail fetch) nearly
  verbatim.

**Explore (ecosystem map).** Repos grouped into columns/sections by kind
(Simulators / Workspaces / Hybrids; Other collapsed). Each repo is a compact
card: name, one-line description, method chips, a **published** badge (links to
its dashboard) when `published`. Selecting a repo highlights its `reuses` /
`simulator_refs` neighbors (draw connector lines or highlight linked cards) — the
"how it connects" without a hairball. Legible at 90+ repos because it's grouped,
not force-laid.

**Methods (grid).** Rows = formalism (ordered by `method_axes.formalism.order`,
labels from the axis), columns (or secondary grouping) = scale; each cell lists
the repos covering that method. Uses `methods` + `method_axes` straight from
`ecosystem.json`. Communicates coverage and gaps at a glance. **Note:** only
~51 of 92 repos currently carry a `methods` block (it comes from
`method_tags.yaml`), so ~45% are untagged — the grid will look sparse and those
repos appear only in Explore under their kind. Render untagged repos gracefully
(an "untagged" affordance), don't treat missing methods as an error.

**Workspaces & Studies.** Top: the published-workspaces directory (reuse current
code). Below: a lightweight **Studies & Investigations** list aggregated across
repos from `studies` / `investigations` — each row shows the name, the owning
workspace, and an "open workspace" link. **No status column in v1**: the catalog
ledger stores investigations as `{name, description}` only, with no status, and
adding one would require a *second* catalog-scan change out of scope here. Status
remains reachable one click away — the existing per-workspace detail panel
fetches the live bundle's `api/workspace.json`, which does carry investigation
status. Names only here; no cross-origin per-study fetch in the aggregate list.

**Build.** A quickstart block, reusing existing material (viva-template,
viva-docs, CONTRIBUTING):
1. **Start** — a "Use this template" link to viva-template + copy-paste
   `vwb`/CLI steps to init and run locally.
2. **Publish** — the exact steps to appear on vivaworkbench.org: tag the repo
   with the discovery topic, add the publish workflow, and how the instant-push
   dispatch surfaces it in the directory.
3. Link out to viva-docs for depth.

## Reuse map (what we are NOT rebuilding)

| Need | Already exists | Source |
| --- | --- | --- |
| Methods taxonomy + labels | `method_axes` (4 axes, ordered, labeled) | ledger |
| Map edges | `reuses`, `simulator_refs` | ledger |
| Studies/investigations data | per-repo `studies`/`investigations` + counts | ledger |
| Repo kinds | `derive_kind` (extend with `hybrid`) | catalog script |
| Reachability probing | `resolve_dashboard_url`, `url_ok` | registry builder |
| View-over-ledger transform + workflow | `build_registry.py` + `registry.yml` (3h + dispatch) | hub |
| Directory list + search + filter + detail | current `index.html` directory code + CSS | hub |
| Start/publish instructions | viva-template, viva-docs, CONTRIBUTING | ecosystem |

New code is: one `derive_kind` branch + a `published` field (catalog), one
`ecosystem.json` writer (registry builder) + one `git add` (workflow), and the
shell + four render functions (hub page).

## Left to the builder

- Exact DOM/CSS for the shell nav and the four views, consistent with the
  current page's visual language (reuse existing classes/tokens).
- The connector-highlight interaction in Explore (CSS highlight vs. drawn lines)
  — pick the simplest that stays sleek.
- The precise Methods grid layout (single axis rows vs. formalism×scale matrix) —
  choose for legibility; both are pure renders over the same data.
- Copy for the Build view steps (pull canonical commands from viva-docs /
  CONTRIBUTING rather than inventing).

## Rollout / validation

1. Catalog `derive_kind` change + tests; regenerate `ecosystem-index.json`;
   confirm hybrid counts look right (~24 candidates). Run the `grep` enum-consumer
   gate (Layer 1) — the only in-scope fix it should surface is the
   `build_registry` filter.
2. `build_registry.py` (a) accepts `kind in {workspace, hybrid}` so published
   hybrids stay in `workspaces.json`, (b) probes `published`/`dashboard_url` for
   workspace+hybrid repos, (c) emits `ecosystem.json`; `registry.yml` `git add`s
   it. Confirm `workspaces.json` still lists prior workspaces **plus** any
   published hybrids.
3. Hub shell + views behind the same page; verify each view renders from the
   committed JSON and the directory still works. Browser-verify (human step).

## Open dependencies / coordination

- The reusable-workflows propagation work (viva-template #124, blueprint
  session) owns the `repository_dispatch` publish wire. This project must not
  alter `registry.yml`'s `types: [publish]` trigger or the dispatch contract —
  it only adds a `git add ecosystem.json` to the job body. Keep these
  independent; the instant-push cadence benefits this project for free.
