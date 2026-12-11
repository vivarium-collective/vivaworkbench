#!/usr/bin/env python3
"""Rebuild workspaces.json for the vivaworkbench.org directory.

Self-publish model: a repository appears in the directory when it carries the
GitHub topic ``vivaworkbench``, its owner is listed in ``registry/allowlist.yml``,
and it has a reachable published read-only bundle at
``https://<owner>.github.io/<repo>/workbench``. Curated entries in
``registry/pins.yml`` are always kept; ``registry/denylist.yml`` excludes repos.

The final directory = pins (verbatim, in order) + discovered (deduped by slug,
a pin always wins), minus the denylist.

SECURITY — owner-supplied metadata is display-only and sanitized. The things that
decide *where the hub points* — ``slug``, ``data`` (bundle URL) and ``subdomain``
— are DERIVED from the repository identity, never read from the repo's own
``hub.json``. So a crafted ``hub.json`` can at worst change the shown name/blurb/
tags/avatar (all length-capped and markup-stripped), never redirect a listing to
an arbitrary origin.

Usage:
    python scripts/build_registry.py             # dry-run: print the diff, write nothing
    python scripts/build_registry.py --write      # regenerate workspaces.json
    python scripts/build_registry.py --check       # exit 1 if workspaces.json is stale
"""
from __future__ import annotations

import argparse
import difflib
import json
import re
import subprocess
import sys
import urllib.parse
import urllib.request
from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parent.parent
REG = ROOT / "registry"
OUT = ROOT / "workspaces.json"
TOPIC = "vivaworkbench"

# Display-text caps (sanitization).
NAME_CAP = 60
DESC_CAP = 240
TAG_CAP = 24
MAX_TAGS = 6
HTTP_TIMEOUT = 12

# Canonical entry key order, matching the hand-written file.
KEY_ORDER = ["slug", "name", "description", "subdomain", "data", "avatar", "tags"]


# ── small IO helpers ────────────────────────────────────────────────────────
def gh_api(path: str) -> dict:
    """GET a GitHub API path via the gh CLI (authenticated by GH_TOKEN in CI)."""
    out = subprocess.run(
        ["gh", "api", "-H", "Accept: application/vnd.github+json", path],
        capture_output=True, text=True,
    )
    if out.returncode != 0:
        raise RuntimeError(f"gh api {path} failed: {out.stderr.strip()}")
    return json.loads(out.stdout or "{}")


def fetch_json(url: str) -> dict | None:
    try:
        req = urllib.request.Request(url, headers={"User-Agent": "vivaworkbench-registry"})
        with urllib.request.urlopen(req, timeout=HTTP_TIMEOUT) as r:
            if r.status != 200:
                return None
            return json.loads(r.read().decode("utf-8"))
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


# ── sanitization ────────────────────────────────────────────────────────────
_CTRL = re.compile(r"[\x00-\x1f\x7f]")
_TAGS = re.compile(r"<[^>]*>")
_MDLINK = re.compile(r"\[([^\]]+)\]\([^)]*\)")  # [text](url) -> text
_WS = re.compile(r"\s+")


def clean_text(s: object, cap: int) -> str:
    s = "" if s is None else str(s)
    s = _MDLINK.sub(r"\1", s)
    s = _TAGS.sub("", s)
    s = _CTRL.sub(" ", s)
    s = _WS.sub(" ", s).strip().strip("#*_`").strip()
    if len(s) > cap:
        s = s[: cap - 1].rstrip() + "…"
    return s


def clean_tags(tags: object) -> list[str]:
    if not isinstance(tags, (list, tuple)):
        return []
    out: list[str] = []
    for t in tags:
        t = clean_text(t, TAG_CAP).lower()
        if t and t != TOPIC and t not in out:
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


# ── discovery ───────────────────────────────────────────────────────────────
def discover() -> list[dict]:
    """All topic-tagged repos owned by an allowlisted org/user (deduped)."""
    allow = load_yaml("allowlist.yml")
    scopes = [f"org:{o}" for o in (allow.get("orgs") or [])]
    scopes += [f"user:{u}" for u in (allow.get("users") or [])]
    seen: dict[str, dict] = {}
    for scope in scopes:
        q = f"{scope} topic:{TOPIC}"
        page = 1
        while True:
            res = gh_api(f"search/repositories?q={urllib.parse.quote(q)}&per_page=100&page={page}")
            items = res.get("items") or []
            for it in items:
                seen[it["full_name"].lower()] = it
            if len(items) < 100:
                break
            page += 1
    return list(seen.values())


def build_entry(repo_item: dict) -> dict | None:
    owner = repo_item["owner"]["login"]
    repo = repo_item["name"]
    bundle = f"https://{owner}.github.io/{repo}/workbench"

    # Owner metadata (optional, display-only). hub.json is the owner's richer block;
    # workspace.json is what every bundle already ships.
    hub = fetch_json(f"{bundle}/hub.json") or {}
    if hub.get("publish") is False:   # explicit opt-out wins over the topic
        return None
    ws = fetch_json(f"{bundle}/api/workspace.json")
    if ws is None:                    # no reachable published bundle -> not listable yet
        return None

    name = clean_text(hub.get("name") or ws.get("name") or prettify(repo), NAME_CAP) or prettify(repo)
    desc = clean_text(hub.get("blurb") or ws.get("description") or repo_item.get("description"), DESC_CAP)
    tags = clean_tags(hub.get("tags") or repo_item.get("topics"))

    entry = {
        "slug": repo,
        "name": name,
        "description": desc,
        "subdomain": f"{repo}.vivaworkbench.org",   # marker for future DNS; data wins today
        "data": bundle,                              # DERIVED, never owner-supplied
        "tags": tags,
    }

    # Avatar: only a repo-relative path, resolved to a raw.githubusercontent URL we build.
    av = hub.get("avatar")
    if isinstance(av, str) and av and "://" not in av and ".." not in av:
        raw = f"https://raw.githubusercontent.com/{owner}/{repo}/HEAD/{av.lstrip('/')}"
        if url_ok(raw):
            entry["avatar"] = raw
    return entry


# ── assembly ────────────────────────────────────────────────────────────────
def ordered(entry: dict) -> dict:
    return {k: entry[k] for k in KEY_ORDER if k in entry}


def build() -> list[dict]:
    pins = (load_yaml("pins.yml").get("pins") or [])
    deny = load_yaml("denylist.yml")
    deny_slugs = {str(s).lower() for s in (deny.get("slugs") or [])}
    deny_repos = {str(r).lower() for r in (deny.get("repos") or [])}

    result: list[dict] = [ordered(e) for e in pins]
    taken = {e["slug"].lower() for e in result}

    discovered: list[dict] = []
    for item in discover():
        full = item["full_name"].lower()
        slug = item["name"].lower()
        if slug in taken or slug in deny_slugs or full in deny_repos:
            continue
        entry = build_entry(item)
        if entry:
            discovered.append(entry)
            taken.add(slug)
    discovered.sort(key=lambda e: e["name"].lower())
    result.extend(ordered(e) for e in discovered)
    return result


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
            print(f"workspaces.json updated ({new.count(chr(123))-1} entries).")
        else:
            print("workspaces.json already current.")
        return 0

    if new == old:
        print("workspaces.json is up to date — no changes.")
        return 0

    diff = difflib.unified_diff(old.splitlines(True), new.splitlines(True),
                                "workspaces.json (current)", "workspaces.json (rebuilt)")
    sys.stdout.writelines(diff)
    if args.check:
        print("\nworkspaces.json is STALE — run build_registry.py --write.", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
