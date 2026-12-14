#!/usr/bin/env python3
"""Rebuild workspaces.json — the vivaworkbench.org directory — as a view over the
viva-catalog ecosystem ledger.

The ecosystem catalog (viva-catalog) is the single discovery engine: it crawls the
org by the ``viva-marketplace`` topic and publishes ``ecosystem-index.json``, tagging
each repo ``kind: workspace`` vs ``simulator`` and recording each workspace's
``dashboard_url`` (its published read-only bundle). The directory is the SUBSET of
that ledger that is a published workspace — open by default:

    directory = pins (curated, always kept)
              + every ledger `kind: workspace` with a reachable `dashboard_url`
              - denylist / `hub.publish: false` opt-out
    (deduped by slug; a pin always wins)

So a repo is listed automatically once it's a published workspace in the catalog —
no extra topic, no opt-in form. It opts OUT with ``hub: { publish: false }`` in its
workspace.yaml (baked into the bundle's hub.json) or via registry/denylist.yml.

SECURITY — ``slug``, ``data`` (bundle URL) and ``subdomain`` are DERIVED from the
repo identity / the catalog's resolved URL, never from the repo's own hub.json, so a
crafted hub.json can only change the shown name/blurb/tags/avatar (all sanitized).

Usage:
    python scripts/build_registry.py             # dry-run: print the diff, write nothing
    python scripts/build_registry.py --write      # regenerate workspaces.json
    python scripts/build_registry.py --check       # exit 1 if workspaces.json is stale
"""
from __future__ import annotations

import argparse
import difflib
import json
import os
import re
import sys
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parent.parent
REG = ROOT / "registry"
OUT = ROOT / "workspaces.json"
ECO_OUT = ROOT / "ecosystem.json"

# The catalog's published ledger (override for testing via VIVA_CATALOG_LEDGER).
LEDGER_URL = os.environ.get(
    "VIVA_CATALOG_LEDGER",
    "https://vivarium-collective.github.io/viva-catalog/ecosystem-index.json",
)

NAME_CAP, DESC_CAP, TAG_CAP, MAX_TAGS = 60, 240, 24, 6
HTTP_TIMEOUT = 12
KEY_ORDER = ["slug", "name", "description", "subdomain", "data", "repo", "avatar", "updated", "tags"]

# The org whose repos back the directory; its GitHub `pushed_at` times drive the
# "last updated" sort. A GITHUB_TOKEN (CI's github.token) lifts the API rate limit.
DIRECTORY_OWNER = "vivarium-collective"
GITHUB_TOKEN = os.environ.get("GITHUB_TOKEN") or os.environ.get("GH_TOKEN") or ""


# ── IO helpers ──────────────────────────────────────────────────────────────
def fetch_json(url: str, *, auth: bool = False) -> dict | list | None:
    try:
        headers = {"User-Agent": "vivaworkbench-registry"}
        if auth and GITHUB_TOKEN:
            headers["Authorization"] = f"Bearer {GITHUB_TOKEN}"
        req = urllib.request.Request(url, headers=headers)
        with urllib.request.urlopen(req, timeout=HTTP_TIMEOUT) as r:
            return json.loads(r.read().decode("utf-8")) if r.status == 200 else None
    except Exception:
        return None


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    """Don't follow redirects: a 3xx means the probed URL is stale, not serving."""
    def redirect_request(self, *a, **k):  # noqa: ANN002, ANN003, ANN201
        return None


_no_redirect_opener = urllib.request.build_opener(_NoRedirect)


def url_ok(url: str) -> bool:
    # A HEAD that returns 200 WITHOUT redirecting. `repair_data`/`resolve_dashboard_url`
    # rely on this to detect a stale ``github.io/<repo>`` bundle that now 301-redirects
    # to the workspace's own ``<repo>.vivaworkbench.org`` subdomain: following the
    # redirect would report the old URL as "serving" and pin the directory to it, so we
    # treat any 3xx as not-serving and let the self-heal pick the canonical subdomain.
    try:
        req = urllib.request.Request(url, method="HEAD",
                                     headers={"User-Agent": "vivaworkbench-registry"})
        with _no_redirect_opener.open(req, timeout=HTTP_TIMEOUT) as r:
            return r.status == 200
    except Exception:
        return False


def resolve_dashboard_url(owner: str, repo: str) -> str:
    """Fallback resolver (mirrors viva-catalog) for when the ledger entry predates the
    `dashboard_url` field. Returns the first reachable published-bundle base, or ""."""
    for base in (f"https://{repo}.vivaworkbench.org",
                 f"https://{owner}.github.io/{repo}/workbench",
                 f"https://{owner}.github.io/{repo}"):
        if url_ok(base + "/api/workspace.json"):
            return base
    return ""


def repair_data(entry: dict) -> dict:
    """Self-heal a stale ``data`` URL so the directory never links a workspace to a
    bundle that no longer serves.

    When a workspace flips publish mode (e.g. subpath → hub), its old
    ``github.io/<repo>/workbench`` bundle 301-redirects and stops serving
    ``/api/*.json`` — the SPA then 404s every investigation/study for it (this is
    the recurring "fetch /api/investigation/<x>.json -> 404" outage). A discovered
    entry usually re-resolves via the catalog, but a PINNED entry's hardcoded
    ``data`` never would. This probes the current ``data`` and, only if it's
    confirmed dead, switches to the first known publish location that actually
    serves. Never changes ``data`` on a mere probe failure (a transient outage must
    not blank a working entry), so it is safe to run every rebuild.
    """
    data = str(entry.get("data") or "").rstrip("/")
    if not data:
        return entry
    if url_ok(data + "/api/workspace.json"):
        return entry  # current data serves — leave it
    slug = str(entry.get("slug") or "")
    for base in (f"https://{slug}.vivaworkbench.org",
                 f"https://{DIRECTORY_OWNER}.github.io/{slug}/workbench",
                 f"https://{DIRECTORY_OWNER}.github.io/{slug}"):
        if base.rstrip("/") != data and url_ok(base + "/api/workspace.json"):
            entry["data"] = base
            return entry
    return entry  # nothing better found — keep current (don't destroy on a probe miss)


def validate_subdomain(entry: dict) -> dict:
    """Only advertise a per-workspace subdomain that actually resolves.

    ``build_entry`` derives ``<repo>.vivaworkbench.org`` for every discovered repo,
    but that host is live only for workspaces that set up the custom domain (CNAME +
    Pages bind, via ``vwb add-dashboard --domain`` / hub mode). A subpath repo's
    advertised subdomain is dead. Probe it and null the field when it doesn't serve,
    so the directory never points at a subdomain that isn't real. Still derived +
    probed, never taken from the repo's hub.json (keeps the security model).
    """
    sub = str(entry.get("subdomain") or "").strip()
    if not sub:
        entry["subdomain"] = None
        return entry
    base = sub if "://" in sub else f"https://{sub}"
    if not url_ok(base.rstrip("/") + "/api/workspace.json"):
        entry["subdomain"] = None
    return entry


# ── sanitization ────────────────────────────────────────────────────────────
_CTRL = re.compile(r"[\x00-\x1f\x7f]")
_TAGS = re.compile(r"<[^>]*>")
_MDLINK = re.compile(r"\[([^\]]+)\]\([^)]*\)")
_WS = re.compile(r"\s+")


def clean_text(s: object, cap: int) -> str:
    s = "" if s is None else str(s)
    s = _MDLINK.sub(r"\1", s)
    s = _TAGS.sub("", s)
    s = _CTRL.sub(" ", s)
    s = _WS.sub(" ", s).strip().strip("#*_`").strip()
    return (s[: cap - 1].rstrip() + "…") if len(s) > cap else s


def clean_tags(tags: object) -> list[str]:
    out: list[str] = []
    if isinstance(tags, (list, tuple)):
        for t in tags:
            t = clean_text(t, TAG_CAP).lower()
            if t and t not in out:
                out.append(t)
            if len(out) >= MAX_TAGS:
                break
    return out


def prettify(slug: str) -> str:
    return _WS.sub(" ", slug.replace("viva-", "").replace("-", " ")).strip().title()


# ── config ──────────────────────────────────────────────────────────────────
def load_yaml(name: str) -> dict:
    p = REG / name
    return (yaml.safe_load(p.read_text(encoding="utf-8")) or {}) if p.exists() else {}


def owner_repo(source: str) -> tuple[str, str]:
    s = re.sub(r"\.git$", "", (source or "").rstrip("/"))
    parts = s.split("/")
    return (parts[-2], parts[-1]) if len(parts) >= 2 else ("vivarium-collective", s)


# ── build ───────────────────────────────────────────────────────────────────
def fetch_ledger() -> dict | list:
    data = fetch_json(LEDGER_URL)
    if data is None:
        raise RuntimeError(f"could not fetch catalog ledger: {LEDGER_URL}")
    return data


def _entries_of(data: dict | list) -> list[dict]:
    if isinstance(data, dict):
        data = data.get("repos") or data.get("modules") or data.get("entries") or []
    return data


def ledger_entries() -> list[dict]:
    return _entries_of(fetch_ledger())


PUBLISHABLE_KINDS = ("workspace", "hybrid")


def build_entry(led: dict, allow: dict) -> dict | None:
    if led.get("kind") not in PUBLISHABLE_KINDS:
        return None
    owner, repo = owner_repo(led.get("source") or led.get("homepage") or "")

    orgs = {o.lower() for o in (allow.get("orgs") or [])}
    users = {u.lower() for u in (allow.get("users") or [])}
    if (orgs or users) and owner.lower() not in orgs and owner.lower() not in users:
        return None  # allowlist is enforced only when non-empty (empty = open)

    data = led.get("dashboard_url") or resolve_dashboard_url(owner, repo)
    if not data:
        return None  # no reachable published bundle -> not listable yet

    hub = fetch_json(f"{data}/hub.json") or {}
    if hub.get("publish") is False:          # explicit opt-out
        return None
    ws = fetch_json(f"{data}/api/workspace.json") or {}

    name = clean_text(hub.get("name") or led.get("name") or ws.get("name") or prettify(repo),
                      NAME_CAP) or prettify(repo)
    desc = clean_text(hub.get("blurb") or led.get("description") or ws.get("description"),
                      DESC_CAP)
    tags = clean_tags(hub.get("tags") or led.get("tags"))

    entry = {
        "slug": repo,
        "name": name,
        "description": desc,
        "subdomain": f"{repo}.vivaworkbench.org",
        "data": data,                          # catalog-resolved, never owner-supplied
        "tags": tags,
    }
    if owner and repo:
        entry["repo"] = f"https://github.com/{owner}/{repo}"
    av = hub.get("avatar")
    if isinstance(av, str) and av and "://" not in av and ".." not in av:
        raw = f"https://raw.githubusercontent.com/{owner}/{repo}/HEAD/{av.lstrip('/')}"
        if url_ok(raw):
            entry["avatar"] = raw
    return entry


def apply_avatar(entry: dict, avatars: dict) -> dict:
    """Override an entry's avatar with the hub-hosted icon when one is mapped.

    ``registry/avatars.yml`` is the directory's source of truth for workspace
    icons: a mapped slug gets the hub-hosted avatar (winning over any
    repo-declared ``hub.avatar``); an unmapped slug keeps whatever it already
    has (so a workspace can opt out / be kept as-is), else renders a monogram.
    """
    av = avatars.get(entry.get("slug"))
    if isinstance(av, str) and av:
        entry["avatar"] = av
    return entry


def apply_name(entry: dict, names: dict) -> dict:
    """Override an entry's display name when the slug is mapped in names.yml.

    Lets a workspace whose repo/catalog name is just its slug get a friendly label
    in the directory. Keyed by slug, so it applies to pinned and discovered entries
    alike; a blank/missing override leaves the existing name untouched.
    """
    nm = names.get(entry.get("slug"))
    if isinstance(nm, str) and nm.strip():
        entry["name"] = clean_text(nm, NAME_CAP)
    return entry


def pushed_at_map(owner: str = DIRECTORY_OWNER) -> dict[str, str]:
    """slug (lowercased) → GitHub ``pushed_at`` ISO string for every repo under
    ``owner``. Drives the directory's "last updated" sort. Paginates the org repos
    listing; any failure yields an empty map (→ entries simply get no ``updated``
    and sort last), never raises."""
    out: dict[str, str] = {}
    for page in range(1, 11):  # up to 1000 repos; the org is well under that
        url = (f"https://api.github.com/orgs/{owner}/repos"
               f"?per_page=100&page={page}&type=public&sort=pushed")
        rows = fetch_json(url, auth=True)
        if not isinstance(rows, list) or not rows:
            break
        for r in rows:
            name = r.get("name")
            pushed = r.get("pushed_at")
            if name and pushed:
                out[str(name).lower()] = str(pushed)
        if len(rows) < 100:
            break
    return out


def apply_updated(entry: dict, pushed: dict) -> dict:
    """Stamp an entry with its repo's last-push time (if known), for the sort."""
    ts = pushed.get(str(entry.get("slug", "")).lower())
    if isinstance(ts, str) and ts:
        entry["updated"] = ts
    return entry


def apply_repo(entry: dict) -> dict:
    """Ensure a directory entry carries a GitHub ``repo`` URL (for the "run this
    locally" clone command + a View-source link). ``build_entry`` already sets it
    from the ledger source; this backstops the curated pins (which carry no source)
    and any entry missing it. Derivation order: keep an explicit ``repo``; else parse
    the bundle ``data`` URL when it encodes the repo (``<owner>.github.io/<repo>/...``
    or ``raw.githubusercontent.com/<owner>/<repo>/...`` in the avatar); else fall back
    to the slug under the directory's org. A pin whose slug differs from its repo
    (e.g. spatio-flux → spatio-flux-studies) is resolved from its ``data`` URL."""
    if entry.get("repo"):
        return entry
    owner = repo = ""
    for url in (entry.get("data"), entry.get("avatar")):
        if not isinstance(url, str):
            continue
        m = re.match(r"https?://([^./]+)\.github\.io/([^/]+)", url)
        if m:
            owner, repo = m.group(1), m.group(2)
            break
        m = re.match(r"https?://raw\.githubusercontent\.com/([^/]+)/([^/]+)/", url)
        if m:
            owner, repo = m.group(1), m.group(2)
            break
    if not repo and entry.get("slug"):
        owner, repo = DIRECTORY_OWNER, str(entry["slug"])
    if owner and repo:
        entry["repo"] = f"https://github.com/{owner}/{repo}"
    return entry


def ordered(entry: dict) -> dict:
    return {k: entry[k] for k in KEY_ORDER if k in entry}


def build() -> list[dict]:
    allow = load_yaml("allowlist.yml")
    pins = load_yaml("pins.yml").get("pins") or []
    deny = load_yaml("denylist.yml")
    avatars = load_yaml("avatars.yml").get("avatars") or {}
    names = load_yaml("names.yml").get("names") or {}
    pushed = pushed_at_map()
    deny_slugs = {str(s).lower() for s in (deny.get("slugs") or [])}
    deny_repos = {str(r).lower() for r in (deny.get("repos") or [])}

    def finish(e: dict) -> dict:
        e = apply_repo(apply_updated(apply_name(apply_avatar(e, avatars), names), pushed))
        # Liveness self-heal: only ever advertise a data URL / subdomain that serves,
        # so a publish-mode flip can't leave the directory 404-ing (pins included).
        return ordered(validate_subdomain(repair_data(e)))

    result: list[dict] = [finish(e) for e in pins]
    taken = {e["slug"].lower() for e in result}

    discovered: list[dict] = []
    for led in ledger_entries():
        owner, repo = owner_repo(led.get("source") or led.get("homepage") or "")
        if (repo.lower() in taken or repo.lower() in deny_slugs
                or f"{owner}/{repo}".lower() in deny_repos):
            continue
        entry = build_entry(led, allow)
        if entry:
            discovered.append(entry)
            taken.add(repo.lower())
    discovered.sort(key=lambda e: e["name"].lower())
    result.extend(finish(e) for e in discovered)
    return result


def resolve_published(led: dict) -> tuple[str, bool]:
    """Hub-side (dashboard_url, published). Probes only workspace/hybrid repos; any
    failure or unreachable bundle yields ("", False) and never raises."""
    if led.get("kind") not in PUBLISHABLE_KINDS:
        return ("", False)
    try:
        owner, repo = owner_repo(led.get("source") or led.get("homepage") or "")
        url = led.get("dashboard_url") or resolve_dashboard_url(owner, repo)
        if url and url_ok(url + "/api/workspace.json"):
            return (url, True)
    except Exception:
        pass
    return ("", False)


def _names(items: object) -> list[str]:
    out: list[str] = []
    for it in items if isinstance(items, (list, tuple)) else []:
        n = it.get("name") if isinstance(it, dict) else it
        if n:
            out.append(str(n))
    return out


def slim_entry(led: dict, dashboard_url: str, published: bool) -> dict:
    """Pure ledger -> slim ecosystem.json entry (no prose, no status, no cloned)."""
    _, repo = owner_repo(led.get("source") or led.get("homepage") or "")
    return {
        "slug": led.get("repo") or repo,
        "name": led.get("name") or prettify(repo),
        "kind": led.get("kind") or "other",
        "published": bool(published),
        "dashboard_url": dashboard_url or "",
        "source": led.get("source") or led.get("homepage") or "",
        "description": led.get("description") or "",
        "methods": led.get("methods") or {},
        "counts": led.get("counts") or {},
        "reuses": list(led.get("reuses") or []),
        "simulator_refs": list(led.get("simulator_refs") or []),
        "studies": _names(led.get("studies")),
        "investigations": _names(led.get("investigations")),
    }


def build_ecosystem() -> dict:
    data = fetch_ledger()
    repos = []
    for led in _entries_of(data):
        url, pub = resolve_published(led)
        repos.append(slim_entry(led, url, pub))
    axes = data.get("method_axes", {}) if isinstance(data, dict) else {}
    return {"generated_at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
            "method_axes": axes, "repos": repos}


def read_json_or_empty(path) -> dict:
    """Parse ``path`` as JSON, or return ``{}`` if it is missing, unreadable, or
    corrupt. Used for the prior ecosystem.json so a bad file can never wedge the
    rebuild — the run just treats it as absent and rewrites (self-heals) it."""
    try:
        return json.loads(path.read_text(encoding="utf-8")) if path.exists() else {}
    except (ValueError, OSError):
        return {}


def render_ecosystem(eco: dict) -> str:
    return json.dumps(eco, indent=2, ensure_ascii=False) + "\n"


def render(workspaces: list[dict]) -> str:
    return json.dumps({"workspaces": workspaces}, indent=2, ensure_ascii=False) + "\n"


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--write", action="store_true", help="rewrite workspaces.json")
    ap.add_argument("--check", action="store_true", help="exit 1 if workspaces.json is stale")
    args = ap.parse_args()

    new = render(build())
    old = OUT.read_text(encoding="utf-8") if OUT.exists() else ""

    if args.write:
        if new != old:
            OUT.write_text(new, encoding="utf-8")
            print("workspaces.json updated.")
        else:
            print("workspaces.json already current.")
        eco = build_ecosystem()
        # A corrupt/partial existing ecosystem.json must not wedge the rebuild:
        # treat an unreadable file as empty so this run rewrites (self-heals) it.
        old_eco = read_json_or_empty(ECO_OUT)
        # generated_at alone must not cause a commit every run
        if {k: v for k, v in eco.items() if k != "generated_at"} != \
                {k: v for k, v in old_eco.items() if k != "generated_at"}:
            ECO_OUT.write_text(render_ecosystem(eco), encoding="utf-8")
            print("ecosystem.json updated.")
        else:
            print("ecosystem.json already current.")
        return 0

    if new == old:
        print("workspaces.json is up to date — no changes.")
        return 0
    sys.stdout.writelines(difflib.unified_diff(
        old.splitlines(True), new.splitlines(True),
        "workspaces.json (current)", "workspaces.json (rebuilt)"))
    if args.check:
        print("\nworkspaces.json is STALE — run build_registry.py --write.", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
