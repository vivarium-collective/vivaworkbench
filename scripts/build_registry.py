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
KEY_ORDER = ["slug", "name", "description", "subdomain", "data", "avatar", "tags"]


# ── IO helpers ──────────────────────────────────────────────────────────────
def fetch_json(url: str) -> dict | list | None:
    try:
        req = urllib.request.Request(url, headers={"User-Agent": "vivaworkbench-registry"})
        with urllib.request.urlopen(req, timeout=HTTP_TIMEOUT) as r:
            return json.loads(r.read().decode("utf-8")) if r.status == 200 else None
    except Exception:
        return None


def url_ok(url: str) -> bool:
    try:
        req = urllib.request.Request(url, method="HEAD",
                                     headers={"User-Agent": "vivaworkbench-registry"})
        with urllib.request.urlopen(req, timeout=HTTP_TIMEOUT) as r:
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


def ordered(entry: dict) -> dict:
    return {k: entry[k] for k in KEY_ORDER if k in entry}


def build() -> list[dict]:
    allow = load_yaml("allowlist.yml")
    pins = load_yaml("pins.yml").get("pins") or []
    deny = load_yaml("denylist.yml")
    avatars = load_yaml("avatars.yml").get("avatars") or {}
    deny_slugs = {str(s).lower() for s in (deny.get("slugs") or [])}
    deny_repos = {str(r).lower() for r in (deny.get("repos") or [])}

    result: list[dict] = [ordered(apply_avatar(e, avatars)) for e in pins]
    taken = {e["slug"].lower() for e in result}

    discovered: list[dict] = []
    for led in ledger_entries():
        owner, repo = owner_repo(led.get("source") or led.get("homepage") or "")
        if (repo.lower() in taken or repo.lower() in deny_slugs
                or f"{owner}/{repo}".lower() in deny_repos):
            continue
        entry = build_entry(led, allow)
        if entry:
            discovered.append(apply_avatar(entry, avatars))
            taken.add(repo.lower())
    discovered.sort(key=lambda e: e["name"].lower())
    result.extend(ordered(e) for e in discovered)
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
