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


if __name__ == "__main__":
    for n, f in list(globals().items()):
        if n.startswith("test_"):
            f()
    print("ok")
