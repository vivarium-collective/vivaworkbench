# The vivaworkbench.org directory registry

`workspaces.json` (the directory the hub renders) is **generated** by
`scripts/build_registry.py` as a **view over the [viva-catalog](https://github.com/vivarium-collective/viva-catalog)
ecosystem ledger**. Don't hand-edit `workspaces.json` — edit the files here.

## How a workspace gets listed (easy + open)

The catalog is the single discovery engine: it crawls the org (the `viva-marketplace`
topic), classifies each repo `kind: workspace` vs `simulator`, and records each
workspace's published `dashboard_url`. The directory is the **subset** of that ledger
that is a **published workspace** — so:

> **Carry the `viva-marketplace` topic + publish a workbench bundle → you're on the
> directory.** No extra topic, no opt-in form.

```
directory = pins (curated, always kept)
          + every ledger `kind: workspace` with a reachable `dashboard_url`
          − denylist / `hub.publish:false` opt-out
          (deduped by slug; a pin wins)
```

Opt **out** while still in the catalog: add `hub: { publish: false }` to your
`workspace.yaml` (baked into the bundle's `hub.json`), or add the repo to
`denylist.yml`.

| File | Purpose |
|---|---|
| `pins.yml` | Curated entries with featured / hand-tuned metadata. A pin is never dropped or overridden by discovery. |
| `allowlist.yml` | Optional owner filter (empty = fully open; the catalog already scopes discovery). |
| `denylist.yml` | Repos to exclude from the open set (demos, duplicates, holds) — the curation lever for the public front page. |
| `avatars.yml` | Slug → hub-hosted icon override, applied to pinned and discovered entries (source of truth for directory icons). |
| `names.yml` | Slug → display-name override (e.g. give a discovered workspace whose catalog name is just its slug a friendly label). Applied to pinned and discovered entries alike. |

The directory is ordered **most-recently-updated first** in the UI: `build_registry.py`
stamps each entry with its repo's GitHub `pushed_at` (`updated`), and `app.js` sorts by
it (entries with no `updated` sort last). The generated file order is not significant.

*(optional, recommended)* a `hub:` block in `workspace.yaml` polishes the card:
```yaml
hub:
  publish: true          # false to opt OUT
  name: "My Workspace"
  blurb: "One-line description for the directory card."
  tags: [spatial, methods]
  avatar: assets/avatar.png   # optional, repo-relative
```
Without it the listing falls back to the catalog's name/description/tags.

A workspace appears on the next rebuild (every ~3h), or immediately if your publish
workflow fires the `publish` `repository_dispatch` at the hub.

## Safety

- `slug`, the `data` bundle URL and the subdomain are **derived from the repo
  identity / the catalog's resolved URL** — never from owner-supplied metadata. A
  crafted `hub.json` can only change display text (name/blurb/tags/avatar), which is
  length-capped and markup-stripped.
- Pins are never removed by automation; the denylist is the curation / abuse override.
