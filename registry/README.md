# The vivaworkbench.org directory registry

`workspaces.json` (the directory the hub renders) is **generated** by
`scripts/build_registry.py` from the files here. Don't hand-edit `workspaces.json`
— edit these instead:

| File | Purpose |
|---|---|
| `pins.yml` | Curated entries, always listed in this order. A pin is never dropped or overridden by discovery. Add featured/hand-maintained workspaces here. |
| `allowlist.yml` | Orgs/users whose topic-tagged repos may auto-publish. |
| `denylist.yml` | Repos to exclude from discovery even when eligible. |

The final directory = **pins** + **auto-discovered** repos (deduped by slug, a pin
wins), minus the denylist.

## Self-publishing a workspace (for repo owners)

1. Make sure your repo publishes a read-only bundle — the viva-template
   `publish-dashboard.yml` builds it to
   `https://<owner>.github.io/<repo>/workbench`.
2. Add the GitHub **topic `vivaworkbench`** to your repo.
3. Make sure your owner (org or GitHub login) is in [`allowlist.yml`](allowlist.yml).
4. *(optional, recommended)* Add a `hub:` block to your `workspace.yaml` for a
   polished listing — the publish step bakes it into the bundle as `hub.json`:
   ```yaml
   hub:
     publish: true          # set false to opt OUT even while tagged
     name: "My Workspace"
     blurb: "One-line description for the directory card."
     tags: [spatial, methods]
     avatar: assets/avatar.png   # optional, repo-relative
   ```
   Without it, the listing falls back to your bundle's name + your GitHub repo
   description + repo topics.

Your workspace appears on the next scheduled crawl (every ~3h), or immediately if
your publish workflow fires the `publish` `repository_dispatch` at the hub.

## Safety

- `slug`, the bundle `data` URL and the subdomain are **derived from the repo
  identity**, never from owner-supplied metadata — a crafted `hub.json` can only
  change display text (name/blurb/tags/avatar), which is length-capped and
  markup-stripped.
- Pins are never removed by automation; the denylist is the override for abuse.
