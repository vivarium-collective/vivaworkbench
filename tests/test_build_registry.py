import sys
sys.path.insert(0, "scripts")
import build_registry as br


def test_slim_entry_and_hybrid():
    led = {"repo": "x", "name": "X", "kind": "hybrid", "source": "https://github.com/o/x", "description": "d",
           "methods": {"formalism": ["fba"]}, "counts": {"processes": 1, "studies": 1},
           "reuses": ["y"], "simulator_refs": [],
           "studies": [{"name": "s1"}], "investigations": [{"name": "i1", "description": "ignored"}],
           "processes": [{"name": "P", "description": "DROP ME"}], "cloned": True}
    e = br.slim_entry(led, "https://x.vivaworkbench.org", True)
    assert e["kind"] == "hybrid" and e["published"] is True and e["dashboard_url"] == "https://x.vivaworkbench.org"
    assert e["studies"] == ["s1"] and e["investigations"] == ["i1"]
    assert "processes" not in e and "cloned" not in e and "status" not in str(e)
    assert e["methods"] == {"formalism": ["fba"]} and e["reuses"] == ["y"]
    # string names tolerated, missing fields default safely
    e2 = br.slim_entry({"source": "https://github.com/o/z", "kind": "simulator", "studies": ["a"]}, "", False)
    assert e2["studies"] == ["a"] and e2["slug"] == "z" and e2["reuses"] == [] and e2["methods"] == {}


def test_resolve_published_skips_other_kinds():
    assert br.resolve_published({"kind": "simulator", "source": "https://github.com/o/s"}) == ("", False)


def test_resolve_published_handles_unreachable():
    saved = br.url_ok
    try:
        br.url_ok = lambda u: False
        assert br.resolve_published({"kind": "workspace", "source": "https://github.com/o/w"}) == ("", False)

        def boom(u):
            raise TimeoutError("x")
        br.url_ok = boom
        assert br.resolve_published({"kind": "hybrid", "source": "https://github.com/o/w"}) == ("", False)
    finally:
        br.url_ok = saved


def test_build_entry_accepts_hybrid():
    saved = (br.resolve_dashboard_url, br.fetch_json)
    try:
        br.resolve_dashboard_url = lambda o, r: "https://h.vivaworkbench.org"
        br.fetch_json = lambda u: {}
        led_h = {"kind": "hybrid", "source": "https://github.com/o/h", "name": "H", "description": "d", "tags": []}
        assert br.build_entry(led_h, {}) is not None
        assert br.build_entry({"kind": "simulator", "source": "https://github.com/o/h"}, {}) is None
    finally:
        br.resolve_dashboard_url, br.fetch_json = saved


def test_build_ecosystem_copies_method_axes():
    saved = (br.fetch_json, br.url_ok, br.resolve_dashboard_url)
    try:
        axes = {"formalism": ["fba", "ode"]}
        br.fetch_json = lambda u: {"method_axes": axes, "repos": [
            {"kind": "simulator", "source": "https://github.com/o/s"}]}
        out = br.build_ecosystem()
        assert out["method_axes"] == axes and len(out["repos"]) == 1
        assert out["repos"][0]["published"] is False and "generated_at" in out
    finally:
        br.fetch_json, br.url_ok, br.resolve_dashboard_url = saved


def test_read_json_or_empty_tolerates_corrupt():
    import tempfile, pathlib
    with tempfile.TemporaryDirectory() as d:
        dd = pathlib.Path(d)
        missing = dd / "nope.json"
        assert br.read_json_or_empty(missing) == {}          # absent -> {}
        corrupt = dd / "bad.json"
        corrupt.write_text("{ not: valid json ]]", encoding="utf-8")
        assert br.read_json_or_empty(corrupt) == {}           # corrupt -> {} (no raise)
        good = dd / "ok.json"
        good.write_text('{"repos": [1, 2]}', encoding="utf-8")
        assert br.read_json_or_empty(good) == {"repos": [1, 2]}  # valid -> parsed


def test_avatar_map_overrides_fills_and_respects_optouts():
    amap = {
        "viva-bbe-systems": "/assets/avatars/viva-bbe-systems.svg",
        "viva-genesis": "/assets/avatars/viva-genesis.svg",
    }
    # Hub map WINS over an entry's own (repo-declared) avatar.
    e = {"slug": "viva-genesis",
         "avatar": "https://raw.githubusercontent.com/o/viva-genesis/main/assets/avatar.png"}
    br.apply_avatar(e, amap)
    assert e["avatar"] == "/assets/avatars/viva-genesis.svg"
    # Hub map FILLS an entry that has no avatar.
    e2 = {"slug": "viva-bbe-systems"}
    br.apply_avatar(e2, amap)
    assert e2["avatar"] == "/assets/avatars/viva-bbe-systems.svg"
    # Slug NOT in the map keeps its own avatar untouched (opt-out / keep-as-before).
    own = "https://raw.githubusercontent.com/o/mosaic-compose/main/mosaic-icon.png"
    e3 = {"slug": "mosaic-compose", "avatar": own}
    br.apply_avatar(e3, amap)
    assert e3["avatar"] == own
    # Slug not in the map and no avatar -> stays absent (monogram fallback).
    e4 = {"slug": "whatever"}
    br.apply_avatar(e4, amap)
    assert "avatar" not in e4


def test_avatars_yml_loads_and_covers_discovered_slug():
    amap = br.load_yaml("avatars.yml").get("avatars") or {}
    # A discovered (non-pinned) workspace is covered by the hub map.
    assert amap.get("viva-bbe-systems") == "/assets/avatars/viva-bbe-systems.svg"
    # Kept-as-before workspaces are deliberately absent from the map.
    assert "mosaic-compose" not in amap
    assert "viva-multicell-blueprint" not in amap


def test_spatio_flux_merged_to_studies_bundle():
    pins = {p["slug"]: p for p in (br.load_yaml("pins.yml").get("pins") or [])}
    sf = pins.get("spatio-flux")
    assert sf is not None, "spatio-flux is a curated pin"
    # The 'spatio-flux' entry serves the STUDIES bundle (the scientific content),
    # not the simulator repo (which has no studies).
    assert sf["data"] == "https://vivarium-collective.github.io/spatio-flux-studies/workbench"
    # The duplicate -studies directory entry is denied (merged into the pin).
    deny = {str(s).lower() for s in (br.load_yaml("denylist.yml").get("slugs") or [])}
    assert "spatio-flux-studies" in deny
    # Its orphaned icon mapping is gone; the simpler spatio-flux icon stays.
    amap = br.load_yaml("avatars.yml").get("avatars") or {}
    assert "spatio-flux-studies" not in amap
    assert amap.get("spatio-flux") == "/assets/avatars/spatio-flux.svg"


def test_name_map_overrides_pinned_and_discovered():
    nmap = {
        "viva-bbe-systems": "Brain-Body-Environment Minimal Models",
        "viva-biogears-studies": "BioGears",
    }
    # Override an entry whose name is just its slug (the discovered default).
    e = {"slug": "viva-bbe-systems", "name": "viva-bbe-systems"}
    br.apply_name(e, nmap)
    assert e["name"] == "Brain-Body-Environment Minimal Models"
    # Works on a curated/pinned entry too (slug keyed, not pin-vs-discovered).
    e2 = {"slug": "viva-biogears-studies", "name": "viva-biogears-studies"}
    br.apply_name(e2, nmap)
    assert e2["name"] == "BioGears"
    # Slug NOT in the map keeps its own name untouched.
    e3 = {"slug": "viva-genesis", "name": "Viva Genesis"}
    br.apply_name(e3, nmap)
    assert e3["name"] == "Viva Genesis"
    # A blank override is ignored (keeps the existing name).
    e4 = {"slug": "x", "name": "Keep"}
    br.apply_name(e4, {"x": ""})
    assert e4["name"] == "Keep"


def test_names_yml_loads_expected_overrides():
    nmap = br.load_yaml("names.yml").get("names") or {}
    assert nmap.get("viva-bbe-systems") == "Brain-Body-Environment Minimal Models"
    assert nmap.get("viva-biogears-studies") == "BioGears"
    assert nmap.get("vivarium-tyssue-studies") == "Tyssue Studies"


def test_pushed_at_map_parses_and_tolerates_failure():
    saved = br.fetch_json
    try:
        # One page of org repos → slug(lowercased) -> pushed_at ISO string.
        br.fetch_json = lambda u, **kw: [
            {"name": "Viva-Genesis", "pushed_at": "2026-12-10T00:00:00Z"},
            {"name": "viva-bbe-systems", "pushed_at": "2026-12-12T09:00:00Z"},
        ] if "page=1" in u else []
        m = br.pushed_at_map("vivarium-collective")
        assert m["viva-genesis"] == "2026-12-10T00:00:00Z"   # keyed lowercase
        assert m["viva-bbe-systems"] == "2026-12-12T09:00:00Z"
        # A fetch failure yields an empty map, never raises.
        br.fetch_json = lambda u, **kw: None
        assert br.pushed_at_map("vivarium-collective") == {}
    finally:
        br.fetch_json = saved


def test_apply_updated_sets_field_from_map():
    pushed = {"viva-genesis": "2026-12-10T00:00:00Z"}
    e = {"slug": "viva-genesis"}
    br.apply_updated(e, pushed)
    assert e["updated"] == "2026-12-10T00:00:00Z"
    # Unknown slug → no updated field (sorts last / falls back to name).
    e2 = {"slug": "unknown"}
    br.apply_updated(e2, pushed)
    assert "updated" not in e2
    # "updated" is part of the serialized key order.
    assert "updated" in br.KEY_ORDER


def test_repair_data_selfheals_dead_data_url():
    saved = br.url_ok
    try:
        # Current data serves -> left untouched (no probing beyond the first check).
        br.url_ok = lambda u: u.startswith("https://good.example/")
        e = {"slug": "x", "data": "https://good.example/workbench"}
        br.repair_data(e)
        assert e["data"] == "https://good.example/workbench"

        # Current data is DEAD, the slug's subdomain serves -> switch to subdomain.
        # (The hub-flip case: old /workbench subpath now 301s, subdomain is live.)
        live = "https://viva-multiscale-nfkb.vivaworkbench.org"
        br.url_ok = lambda u: u.startswith(live + "/")
        e2 = {"slug": "viva-multiscale-nfkb",
              "data": "https://vivarium-collective.github.io/viva-multiscale-nfkb/workbench"}
        br.repair_data(e2)
        assert e2["data"] == live

        # Current dead AND nothing else serves -> keep current (never destroy on a
        # probe failure; transient outage must not blank a working-later entry).
        br.url_ok = lambda u: False
        e3 = {"slug": "y", "data": "https://vivarium-collective.github.io/y/workbench"}
        br.repair_data(e3)
        assert e3["data"] == "https://vivarium-collective.github.io/y/workbench"

        # No data -> no-op.
        e4 = {"slug": "z"}
        br.repair_data(e4)
        assert "data" not in e4
    finally:
        br.url_ok = saved


def test_validate_subdomain_nulls_dead_and_keeps_live():
    saved = br.url_ok
    try:
        # A subdomain that serves /api/workspace.json is kept.
        br.url_ok = lambda u: u.startswith("https://live.vivaworkbench.org/")
        e = {"slug": "x", "subdomain": "live.vivaworkbench.org"}
        br.validate_subdomain(e)
        assert e["subdomain"] == "live.vivaworkbench.org"
        # A derived-but-dead subdomain (subpath repo that never set up the domain) is nulled.
        br.url_ok = lambda u: False
        e2 = {"slug": "viva-tb-multiscale", "subdomain": "viva-tb-multiscale.vivaworkbench.org"}
        br.validate_subdomain(e2)
        assert e2["subdomain"] is None
        # Missing/blank -> normalized to None (no probe).
        e3 = {"slug": "z"}
        br.validate_subdomain(e3)
        assert e3["subdomain"] is None
    finally:
        br.url_ok = saved


def test_tyssue_studies_pinned_to_its_bundle():
    pins = {p["slug"]: p for p in (br.load_yaml("pins.yml").get("pins") or [])}
    t = pins.get("vivarium-tyssue-studies")
    assert t is not None, "Tyssue Studies is a curated pin"
    assert t["name"] == "Tyssue Studies"
    # Points at the static gh-pages bundle root (not a /workbench subpath).
    assert t["data"] == "https://vivarium-collective.github.io/vivarium-tyssue-studies"


def test_build_entry_emits_repo_url():
    # build_entry carries a GitHub repo URL derived from the ledger source, so the
    # directory can offer a "run this locally" clone command + a View-source link.
    led = {"kind": "workspace", "source": "https://github.com/vivarium-collective/viva-genesis",
           "name": "Viva Genesis"}
    import build_registry as _br
    orig = (_br.resolve_dashboard_url, _br.fetch_json)
    try:
        _br.resolve_dashboard_url = lambda o, r: "https://viva-genesis.vivaworkbench.org"
        _br.fetch_json = lambda u, **k: {}
        e = _br.build_entry(led, {})
    finally:
        _br.resolve_dashboard_url, _br.fetch_json = orig
    assert e is not None
    assert e["repo"] == "https://github.com/vivarium-collective/viva-genesis"


def test_apply_repo_derives_from_data_and_falls_back_to_slug():
    # A pin carries no explicit repo; derive it from the bundle `data` URL when that
    # encodes the repo (github.io/<owner>/<repo>/...), else fall back to slug.
    # spatio-flux pin's data points at the -studies repo -> repo must be that repo.
    sf = br.apply_repo({"slug": "spatio-flux",
                        "data": "https://vivarium-collective.github.io/spatio-flux-studies/workbench"})
    assert sf["repo"] == "https://github.com/vivarium-collective/spatio-flux-studies"
    # A subdomain-data pin (slug == repo) falls back to the slug under the org.
    vg = br.apply_repo({"slug": "viva-genesis", "data": "https://viva-genesis.vivaworkbench.org"})
    assert vg["repo"] == "https://github.com/vivarium-collective/viva-genesis"
    # An explicit repo is preserved.
    keep = br.apply_repo({"slug": "x", "repo": "https://github.com/o/custom"})
    assert keep["repo"] == "https://github.com/o/custom"


def test_key_order_includes_repo():
    assert "repo" in br.KEY_ORDER
    # ordered() keeps the repo field through the final projection.
    o = br.ordered({"slug": "x", "name": "X", "data": "d", "repo": "https://github.com/o/x"})
    assert o.get("repo") == "https://github.com/o/x"


if __name__ == "__main__":
    for n, f in list(globals().items()):
        if n.startswith("test_"):
            f()
    print("ok")
