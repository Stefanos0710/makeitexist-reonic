"""Endpoint, gate (3 demo addresses valid), timeout/empty/error -> missing, cross-check, licences."""
import asyncio
import math

import pytest
from conftest import DEMO, assert_valid, by_id
from fastapi.testclient import TestClient

from maps_agent import buildings, contract, dossier, geocode, grid_operator, heritage, priors, solar, vision
from main import app

client = TestClient(app)
ALL_ITEMS = {i for m in (solar, buildings, heritage, priors, vision) for i in m.ITEMS}


def post(address):
    r = client.post("/maps/dossier", json={"address": address})
    assert r.status_code == 200, r.text
    return r.json()


# ---------- Gate: 3 gecachte Demo-Adressen ----------
@pytest.mark.parametrize("address", DEMO)
def test_gate_demo_address_valid_items(address):
    d = post(address)
    assert d["stage"] == "pre_visit" and d["mode"] == "mock"
    assert_valid(d["items"])
    assert {i["item_id"] for i in d["items"]} == ALL_ITEMS  # every module item appears, honestly filled or missing
    assert set(d["raw"]) >= {"geocode", "solar", "buildings", "grid_operator", "heritage", "errors"}
    assert any("CC BY 4.0" in x for x in d["licenses"]) and any("CC BY-ND" in x for x in d["licenses"])


def test_gate_demo_scenarios():
    m = post(DEMO[0])  # Marienplatz: listed, no Solar hit, attached
    assert by_id(m["items"], "e38f2040")["status"] == "needs_human"
    assert by_id(m["items"], "faf31360")["status"] == "missing" and "solar" in m["raw"]["errors"]
    assert m["raw"]["grid_operator"]["fact"]["status"] == "filled"  # Fakt auch ohne Ziel-Item sichtbar
    v = post(DEMO[1])  # Villa Stuck: Solar HIGH
    assert by_id(v["items"], "faf31360")["status"] == "filled"
    a = post(DEMO[2])  # Arena: no heritage hit, Solar BASE only
    assert by_id(a["items"], "e38f2040")["status"] == "needs_human"  # no hit, but the roof centre is unknown: kept as suggestion
    assert by_id(a["items"], "faf31360")["status"] == "needs_human"


def test_modules_without_fixture_or_key_are_honest_missing(monkeypatch):
    d = post(DEMO[1])  # mock mode: no priors/vision fixture, still honestly empty
    for short in ("b4da743f", "9e18fc3f", "d9a11fbf", "1de0a7b5"):
        assert by_id(d["items"], short)["status"] == "missing"
    monkeypatch.setenv("MAPS_MOCK", "0")  # live path without key: vision reports the missing key
    geo = geocode.parse(dossier.fixture(DEMO[1], "geocode"))
    _, items, err = asyncio.run(dossier._module("vision", vision, None, geo, DEMO[1]))
    assert all(i["status"] == "missing" and "OPENAI_API_KEY" in i["note"] for i in items) and "OPENAI_API_KEY" in err


def test_api_returns_the_items_in_order():
    from fastapi.testclient import TestClient

    import main
    d = TestClient(main.app).post("/maps/dossier", json={"address": DEMO[1]}).json()
    ids = [i["item_id"] for i in d["items"]]
    derived_only = {"f730f804", "4a8e978c"}  # emitted only when the item they follow from was answered
    assert [i for i in ids if i not in derived_only] == [i for i in main.ITEM_ORDER if i not in derived_only]  # mock map empty: prefix ids
    assert all(i["title"] for i in d["items"])
    assert TestClient(main.app).get("/").status_code == 200


def test_unknown_address_and_bad_input():
    d = post("Irgendwo 1, 12345 Nirgendwo")
    assert_valid(d["items"])
    assert all(i["status"] == "missing" for i in d["items"]) and "geocode" in d["raw"]["errors"]
    assert client.post("/maps/dossier", json={"address": ""}).status_code == 422


# ---------- live path without key: placeholder leads to missing, never to guessing ----------
def test_live_without_key_everything_missing(monkeypatch):
    monkeypatch.setenv("MAPS_MOCK", "0")
    monkeypatch.setenv("GOOGLE_MAPS_API_KEY", "YOUR_GOOGLE_MAPS_API_KEY")
    d = post(DEMO[0])
    assert d["mode"] == "live"
    assert_valid(d["items"])
    assert all(i["status"] == "missing" for i in d["items"])
    assert "GOOGLE_MAPS_API_KEY" in d["raw"]["errors"]["geocode"]


# ---------- timeout, empty answer, error: every module must end up as missing ----------
def _live_with_fixture_geocode(monkeypatch):
    monkeypatch.setenv("MAPS_MOCK", "0")

    async def geo(client, address):
        return dossier.fixture(address, "geocode")

    monkeypatch.setattr(geocode, "fetch", geo)
    # all other modules deliberately return nothing until a test overrides one
    for mod in (solar, buildings, grid_operator, heritage, priors, vision):
        async def empty(client, geo):
            return None
        monkeypatch.setattr(mod, "fetch", empty)
    monkeypatch.setattr(grid_operator, "ITEMS", ("aaaaaaaa",))


@pytest.mark.parametrize("mod", [solar, buildings, grid_operator, heritage])
def test_timeout_gives_missing(monkeypatch, mod):
    _live_with_fixture_geocode(monkeypatch)
    monkeypatch.setenv("MODULE_TIMEOUT_S", "0.2")

    async def slow(client, geo):
        await asyncio.sleep(5)
    monkeypatch.setattr(mod, "fetch", slow)
    d = asyncio.run(dossier.build_dossier(DEMO[1]))
    assert_valid(d["items"])
    mine = [i for i in d["items"] if i["item_id"] in mod.ITEMS]
    assert mine and all(i["status"] == "missing" and "timeout" in i["note"] for i in mine)


@pytest.mark.parametrize("mod", [solar, buildings, grid_operator, heritage])
def test_empty_answer_gives_missing(monkeypatch, mod):
    _live_with_fixture_geocode(monkeypatch)  # fetch returns None
    d = asyncio.run(dossier.build_dossier(DEMO[1]))
    mine = [i for i in d["items"] if i["item_id"] in mod.ITEMS]
    assert mine and all(i["status"] == "missing" and "empty response" in i["note"] for i in mine)
    assert d["raw"][mod.__name__.split(".")[-1]] is None


@pytest.mark.parametrize("mod", [solar, buildings, grid_operator, heritage])
def test_exception_gives_missing_and_others_still_run(monkeypatch, mod):
    _live_with_fixture_geocode(monkeypatch)

    async def boom(client, geo):
        raise RuntimeError("kaputt")
    monkeypatch.setattr(mod, "fetch", boom)

    async def hit(client, geo):
        return dossier.fixture(DEMO[2], "heritage")
    if mod is not heritage:
        monkeypatch.setattr(heritage, "fetch", hit)
    d = asyncio.run(dossier.build_dossier(DEMO[1]))
    mine = [i for i in d["items"] if i["item_id"] in mod.ITEMS]
    assert all(i["status"] == "missing" and "RuntimeError: kaputt" in i["note"] for i in mine)
    if mod is not heritage:  # a failed module does not take the others down
        assert "No monument" in by_id(d["items"], "e38f2040")["note"]


def test_geocode_timeout_blocks_everything_honestly(monkeypatch):
    monkeypatch.setenv("MAPS_MOCK", "0")
    monkeypatch.setenv("MODULE_TIMEOUT_S", "0.2")

    async def slow(client, address):
        await asyncio.sleep(5)
    monkeypatch.setattr(geocode, "fetch", slow)
    d = asyncio.run(dossier.build_dossier(DEMO[1]))
    assert_valid(d["items"])
    assert all(i["status"] == "missing" for i in d["items"]) and "timeout" in d["raw"]["errors"]["geocode"]


# ---------- cross-check Solar vs. LoD2, imprecise geocoding ----------
def test_crosscheck_flat_roof_vs_steep_solar_is_conflict(monkeypatch):
    orig = dossier.fixture

    def patched(address, module):
        raw = orig(address, module)
        if module == "buildings":
            raw = {**raw, "building": {**raw["building"], "roof_form": "Flat roof"}}
        return raw
    monkeypatch.setattr(dossier, "fixture", patched)
    p = by_id(post(DEMO[1])["items"], "faf31360")
    assert p["status"] == "conflict" and p["reason"] == "sources_disagree"
    assert p["evidence"][-1]["supports"] is False


def test_crosscheck_area_mismatch_downgrades_to_needs_human(monkeypatch):
    orig = dossier.fixture

    def patched(address, module):
        raw = orig(address, module)
        if module == "buildings":
            raw = {**raw, "building": {**raw["building"], "footprint_m2": 400.0}}  # Solar-Grundflaeche ~104 m2
        return raw
    monkeypatch.setattr(dossier, "fixture", patched)
    p = by_id(post(DEMO[1])["items"], "faf31360")
    assert p["status"] == "needs_human" and "possibly a different building" in p["note"]


def test_imprecise_geocode_downgrades_location_bound_items(monkeypatch):
    orig = dossier.fixture

    def patched(address, module):
        raw = orig(address, module)
        if module == "geocode":
            raw = {**raw, "geometry": {**raw["geometry"], "location_type": "GEOMETRIC_CENTER"}}
        return raw
    monkeypatch.setattr(dossier, "fixture", patched)
    items = post(DEMO[1])["items"]
    assert_valid(items)
    p = by_id(items, "faf31360")
    assert p["status"] == "needs_human" and p["confidence"] <= 0.3 and "approximate only" in p["note"]


# ---------- existing PV: Solar detector + vision ----------
def _pv(det, vis=None, conf=0.9, monkeypatch=None, precise=True):
    contract_map = {"all_parts": {"0c08e347": {"parts": [{"text": "Yes", "partId": "y"}, {"text": "No", "partId": "n"}]}}}
    monkeypatch.setattr(contract, "_map", lambda: contract_map)
    raw = {"solar": {"detectedArrays": {"detectionStatus": det}, "imageryDate": {"year": 2024}},
           "vision": {"answer": {"pv_visible": vis, "pv_confidence": conf}} if vis is not None else None}
    items = [contract.missing("0c08e347", "x")]
    geo = geocode.Geo(48.1, 11.6, "x", "80331", "München", "Bayern", "S", "1", precise)
    dossier._resolve_pv(items, raw, geo)
    assert_valid(items)
    return items[0]


def test_pv_both_say_no_is_filled_no(monkeypatch):
    i = _pv("DETECTION_STATUS_NO_ARRAYS_DETECTED", False, monkeypatch=monkeypatch)
    assert i["status"] == "filled" and i["value"]["text"] == "No" and i["confidence"] == contract.GOOD


def test_pv_detector_alone_says_no_is_only_a_suggestion(monkeypatch):
    i = _pv("DETECTION_STATUS_NO_ARRAYS_DETECTED", None, monkeypatch=monkeypatch)
    assert i["status"] == "needs_human" and i["value"]["text"] == "No"


def test_pv_detected_is_filled_yes_and_stronger_when_vision_agrees(monkeypatch):
    only = _pv("DETECTION_STATUS_ARRAYS_DETECTED", None, monkeypatch=monkeypatch)
    both = _pv("DETECTION_STATUS_ARRAYS_DETECTED", True, monkeypatch=monkeypatch)
    assert only["status"] == both["status"] == "filled" and only["value"]["text"] == "Yes"
    assert only["confidence"] == contract.GOOD and both["confidence"] == contract.HIGH


def test_pv_sources_disagree_needs_review(monkeypatch):
    assert _pv("DETECTION_STATUS_NO_ARRAYS_DETECTED", True, monkeypatch=monkeypatch)["status"] == "needs_human"   # vision sees PV
    assert _pv("DETECTION_STATUS_ARRAYS_DETECTED", False, conf=0.9, monkeypatch=monkeypatch)["status"] == "needs_human"  # detector sees PV
    assert _pv("DETECTION_STATUS_NO_ARRAYS_DETECTED", False, conf=0.3, monkeypatch=monkeypatch)["status"] == "needs_human"  # unsure vision


def test_pv_imprecise_geocode_downgrades(monkeypatch):
    assert _pv("DETECTION_STATUS_NO_ARRAYS_DETECTED", False, monkeypatch=monkeypatch, precise=False)["status"] == "needs_human"


def test_error_notes_never_contain_api_keys(monkeypatch):
    _live_with_fixture_geocode(monkeypatch)

    async def boom(client, geo):
        raise RuntimeError("Client error for url 'https://x.googleapis.com/v1/a?radius=3&key=AIzaSECRET123&view=1'")
    monkeypatch.setattr(solar, "fetch", boom)
    d = asyncio.run(dossier.build_dossier(DEMO[1]))
    assert "AIzaSECRET123" not in str(d) and "key=REDACTED" in d["raw"]["errors"]["solar"]


def test_derive_follow_up_items():
    from maps_agent.contract import item, radio_opt
    no_pv = item("0c08e347", {"kind": "radio", "partId": "x", "text": "No"}, "filled", 0.8, (), "n")
    yes_st = item("1de0a7b5", {"kind": "radio", "partId": "y", "text": "Yes"}, "needs_human", 0.6, (), "n")
    items = [no_pv, yes_st]
    dossier._derive(items, {})
    d = {i["item_id"][:8]: i for i in items}
    assert d["f730f804"]["status"] == "not_applicable" and d["4a8e978c"]["status"] == "needs_human"
    # Yes with a detected 10 m x 5 m array -> kWp range from the area
    lat, lng, kx, ky = 48.0, 11.0, 111320 * math.cos(math.radians(48.0)), 110540
    ring = [[lng, lat], [lng + 10 / kx, lat], [lng + 10 / kx, lat + 5 / ky], [lng, lat + 5 / ky], [lng, lat]]
    items = [item("0c08e347", {"kind": "radio", "partId": "x", "text": "Yes"}, "filled", 0.9, (), "n")]
    dossier._derive(items, {"solar": {"detectedArrays": {"arrays": [{"polygonGeojson": {"coordinates": [ring]}}]}}})
    pv = items[-1]
    assert pv["status"] == "needs_human" and "~50 m²" in pv["value"]["text"] and "7.1-10.0 kWp" in pv["value"]["text"]


def test_flat_roof_means_no_tiles(monkeypatch):
    from maps_agent import contract
    from maps_agent.contract import missing
    monkeypatch.setattr(contract, "_map", lambda: {"all_parts": {"d9a11fbf": {"parts": [{"partId": "p-other", "text": "Other"}]}}})
    seg = lambda p, a: {"pitchDegrees": p, "stats": {"areaMeters2": a}}  # noqa: E731
    flat = {"solar": {"imageryQuality": "HIGH", "solarPotential": {"roofSegmentStats": [seg(1, 190), seg(20, 10)]}}}
    items = [missing("d9a11fbf", "no vision")]
    dossier._derive(items, flat)
    assert items[0]["status"] == "filled" and items[0]["value"]["partId"] == "p-other" and "Flat roof" in items[0]["note"]
    assert_valid(items)
    pitched = {"solar": {"imageryQuality": "HIGH", "solarPotential": {"roofSegmentStats": [seg(30, 190)]}}}
    items = [missing("d9a11fbf", "no vision")]
    dossier._derive(items, pitched)
    assert items[0]["status"] == "missing"
    items = [missing("d9a11fbf", "no vision")]
    dossier._derive(items, flat, precise=False)  # approximate geocode: maybe another roof
    assert items[0]["status"] == "missing"


def test_build_year_from_matching_monument():
    from maps_agent.contract import freetext, item
    geo = geocode.parse(dossier.fixture(DEMO[1], "geocode"))
    info = lambda: item("c492d8da", freetext("- Storeys: 3"), "filled", 0.8, (), "x. Year of construction is not in the data.")  # noqa: E731
    hit = {"layer": "einzeldenkmalO", "aktennummer": "D-1", "adresse": f"{geo.street} {geo.number}",
           "beschreibung": "Villa, neubarock, von Franz von Stuck, 1897/98; Ateliertrakt 1914."}
    items = [info()]
    dossier._build_year(items, {"heritage": {"hits": [hit]}}, geo)
    assert items[0]["value"]["text"].endswith("- Built: 1897/98 (BLfD monument list)") and "from the monument list" in items[0]["note"]
    items = [info()]
    dossier._build_year(items, {"heritage": {"hits": [{**hit, "adresse": "Andere Straße 1"}]}}, geo)  # other address: no year
    assert "Built" not in items[0]["value"]["text"]


def test_site_geo_converts_dossier_for_the_pipeline():
    from copilot.agents.site_geo.agent import to_results
    from copilot.crosscheck import merge
    from maps_agent.contract import freetext, item, missing
    d = {"items": [item("0c08e347", {"kind": "radio", "partId": "p", "text": "No"}, "filled", 0.8, [{"type": "maps", "ref": "solar_api:x", "quote": "q"}], ""),
                   item("c492d8da", freetext("- Storeys: 2"), "filled", 0.8, (), ""),
                   item("f730f804", None, "not_applicable", 0.8, (), "no PV"),
                   missing("d9a11fbf", "no image")]}
    r = {x.item_id: x for x in to_results(d)}
    assert r["0c08e347"].value == "No" and r["0c08e347"].evidence[0].type == "geo" and r["c492d8da"].value == "- Storeys: 2"
    assert "f730f804" not in r and r["d9a11fbf"].status == "missing" and r["d9a11fbf"].confidence == 0.0
    assert merge(list(r.values()), [])["d9a11fbf"].confidence == 0.0  # no answer: no negative corroboration bonus
