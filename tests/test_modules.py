"""Per module: one test with a fixture, plus empty/error cases (must return missing)."""
import asyncio
import dataclasses
import json
import os
import time

import pytest
from conftest import DEMO, ROOT, assert_valid, by_id
from shapely.geometry import box, mapping
from shapely.strtree import STRtree

from maps_agent import buildings, contract, geocode, grid_operator, heritage, priors, solar, vision
from maps_agent.contract import item
from maps_agent.dossier import fixture


def geo_for(address, **over):
    g = geocode.parse(fixture(address, "geocode"))
    return geocode.Geo(**{**g.__dict__, **over})


# ---------- Vertrag ----------
def test_contract_rules():
    with pytest.raises(ValueError):  # filled braucht hohe Confidence
        item("faf31360", {"kind": "freetext", "text": "x"}, "filled", 0.5)
    with pytest.raises(ValueError):  # note required when not filled
        item("faf31360", None, "missing", None)
    assert contract.missing("faf31360", "warum")["status"] == "missing"


def test_schema_rejects_violations():
    good = contract.missing("faf31360", "warum")
    assert_valid([good])
    note_gone = {k: v for k, v in good.items() if k != "note"}
    bad = [note_gone,                                                                  # note required for missing
           {**good, "status": "geraten"},
           {**good, "value": {"kind": "radio", "partId": None, "text": "Ja"}},          # partId null
           {**good, "evidence": [{"type": "unbekannt", "ref": "x"}]}]                  # falscher Evidence-Typ
    for b in bad:
        assert list(__import__("conftest").validator.iter_errors(b)), b
    # rules the real schema does not know are enforced by contract.item itself
    with pytest.raises(ValueError):
        contract.item("faf31360", {"kind": "freetext", "text": "x"}, "filled", 0.5)   # filled zu unsicher
    with pytest.raises(ValueError):
        contract.item("faf31360", None, "missing", None, note="")                      # note missing


# ---------- geocode ----------
def test_geocode_parse_fixture():
    g = geo_for(DEMO[0])
    assert (g.plz, g.city, g.state, g.street, g.number, g.precise) == ("80331", "München", "Bayern", "Marienplatz", "8", True)
    assert g.in_bavaria


def test_geocode_without_key_raises_nodata():
    with pytest.raises(contract.NoData, match="GOOGLE_MAPS_API_KEY"):
        asyncio.run(geocode.fetch(None, "x"))


def test_geocode_placeholder_key_counts_as_missing(monkeypatch):
    monkeypatch.setenv("GOOGLE_MAPS_API_KEY", "YOUR_GOOGLE_MAPS_API_KEY")
    with pytest.raises(contract.NoData):
        asyncio.run(geocode.fetch(None, "x"))


# ---------- solar ----------
def test_solar_fixture_high_quality():
    items = solar.to_items(fixture(DEMO[1], "solar"), geo_for(DEMO[1]))
    assert_valid(items)
    pitch, photos, pv = by_id(items, "faf31360"), by_id(items, "1aa2942f"), by_id(items, "0c08e347")
    assert pitch["status"] == "filled" and pitch["confidence"] == contract.HIGH
    assert "South (180°): 35° pitch, 60 m²" in pitch["value"]["text"]
    assert pitch["evidence"][0]["ref"] == "solar_api:roofSegmentStats[0].pitchDegrees"
    assert photos["status"] == "needs_human" and photos["value"] is None and "Photo plan" in photos["note"]
    assert pv["status"] == "missing"  # no detection is no proof of "no PV"


def test_solar_base_quality_is_needs_human_and_detected_pv_is_only_a_hint():
    items = solar.to_items(fixture(DEMO[2], "solar"), geo_for(DEMO[2]))
    assert_valid(items)
    assert by_id(items, "faf31360")["status"] == "needs_human"
    pv = by_id(items, "0c08e347")
    assert pv["status"] == "needs_human" and pv["confidence"] == contract.LOW


def test_solar_no_segments_is_missing():
    items = solar.to_items({"solarPotential": {"roofSegmentStats": []}}, geo_for(DEMO[1]))
    assert_valid(items)
    assert by_id(items, "faf31360")["status"] == "missing" and by_id(items, "1aa2942f")["status"] == "missing"


class FakeClient:
    def __init__(self, status=200, body=None):
        self.calls, self.status, self.body = 0, status, body or {}

    async def get(self, url, params=None):
        self.calls += 1
        r = type("R", (), {})()
        r.status_code, r.is_error, r.json = self.status, self.status >= 400, lambda: self.body
        return r


def test_solar_cache_30_days(tmp_path, monkeypatch):
    monkeypatch.setenv("COPILOT_CACHE", "1")
    monkeypatch.setattr(solar, "CACHE", tmp_path)
    monkeypatch.setenv("GOOGLE_MAPS_API_KEY", "test-key")
    geo = geo_for(DEMO[1])
    body = {"imageryQuality": "HIGH", "solarPotential": {"roofSegmentStats": [], "solarPanels": ["gross"] * 3}}
    c = FakeClient(body=body)
    first = asyncio.run(solar.fetch(c, geo))
    assert "solarPanels" not in first["solarPotential"]  # Rohdaten ohne Ballast
    asyncio.run(solar.fetch(c, geo))
    assert c.calls == 1  # second call served from the cache
    f = next(tmp_path.glob("*.json"))
    old = time.time() - 31 * 24 * 3600
    os.utime(f, (old, old))
    asyncio.run(solar.fetch(c, geo))
    assert c.calls == 2  # aelter als 30 Tage: neu laden


def test_solar_404_is_empty(tmp_path, monkeypatch):
    monkeypatch.setattr(solar, "CACHE", tmp_path)
    monkeypatch.setenv("GOOGLE_MAPS_API_KEY", "test-key")
    assert asyncio.run(solar.fetch(FakeClient(status=404), geo_for(DEMO[1]))) is None


# ---------- buildings ----------
def _square(cx_m, cy_m, side_m, lat=48.14, lng=11.58):
    kx, ky = 111320 * __import__("math").cos(__import__("math").radians(lat)), 110540
    x, y, h = lng + cx_m / kx, lat + cy_m / ky, side_m / 2
    return box(x - h / kx, y - h / ky, x + h / kx, y + h / ky)


def _index(*specs):
    feats = [{"type": "Feature", "geometry": mapping(g), "properties": p} for g, p in specs]
    geoms = [g for g, _ in specs]
    return feats, geoms, STRtree(geoms)


def test_buildings_query_distance_and_duplicates():
    me = {"function": "Residential house", "floors": 2, "roof_form": "Gable roof", "height_m": 9.0, "eave_m": 6.0}
    feats, geoms, tree = _index((_square(0, 0, 10), me), (_square(0, 0, 10), me),  # Duplikat-Umring
                                (_square(22, 0, 10), {}))  # neighbour edge at x=17, own edge at x=5
    r = buildings.query(feats, geoms, tree, 48.14, 11.58)
    assert r["match"] == "contains" and r["attached"] is False
    assert r["nearest_neighbour_m"] == pytest.approx(12.0, abs=0.2)  # gap, not centre distance
    assert r["building"]["footprint_m2"] == pytest.approx(100, abs=1)


def test_buildings_attached_and_no_hit():
    feats, geoms, tree = _index((_square(0, 0, 10), {"function": "Residential house"}), (_square(10.1, 0, 10), {}))
    assert buildings.query(feats, geoms, tree, 48.14, 11.58)["attached"] is True
    assert buildings.query(feats, geoms, tree, 48.2, 11.7) is None  # weit weg


SEMI = {"match": "solar_box", "match_offset_m": 0.0, "attached": True, "nearest_neighbour_m": 0.0, "radius_m": 100,
        "building": {"function": "Residential house", "roof_form": "Gable roof", "floors": 2, "height_m": 9.0, "eave_m": 6.0, "footprint_m2": 80.0}}


def test_buildings_attached_house_suggests_semi():
    items = buildings.to_items(SEMI, geo_for(DEMO[0]))
    assert_valid(items)
    pt = by_id(items, "95a7efc3")
    assert pt["status"] == "needs_human" and pt["value"] is None and "reason" not in pt
    assert pt["confidence"] == contract.LOW and "Suggestion semi" in pt["note"] and "terraced" in pt["note"]


def test_buildings_efh_is_filled_only_with_option_ids(monkeypatch):
    raw = {"match": "solar_box", "match_offset_m": 0.0, "attached": False, "nearest_neighbour_m": 7.4, "radius_m": 100,
           "building": {"function": "Residential house", "roof_form": "Gable roof", "floors": 2, "height_m": 9.0, "eave_m": 6.0, "footprint_m2": 110.0}}
    geo = geo_for(DEMO[1])
    pt = by_id(buildings.to_items(raw, geo), "95a7efc3")     # empty map: no partId, stays a suggestion
    assert pt["value"] is None and pt["status"] == "needs_human" and "option id missing" in pt["note"]
    monkeypatch.setattr(contract, "_map", lambda: {"parts": {"95a7efc3": {"efh": {"text": "Single-family house", "partId": "p-1"}},
                                                             "a2aa5384": {"5-10": {"text": "5-10 m", "partId": "p-2"}}}})
    items = buildings.to_items(raw, geo)
    assert_valid(items)
    pt = by_id(items, "95a7efc3")
    assert pt["status"] == "filled" and pt["confidence"] == contract.GOOD and pt["value"] == {"kind": "radio", "partId": "p-1", "text": "Single-family house"}
    gap = by_id(items, "a2aa5384")
    assert gap["value"]["partId"] == "p-2" and gap["status"] == "filled" and gap["confidence"] == contract.GOOD   # 7.4 m: measured, clear of the 5/10 m edges
    near_edge = by_id(buildings.to_items({**raw, "nearest_neighbour_m": 9.5}, geo), "a2aa5384")
    assert near_edge["status"] == "needs_human" and near_edge["value"]["partId"] == "p-2"                       # 0.5 m from the 10 m edge: a human decides
    assert by_id(buildings.to_items({**raw, "match": "nearest"}, geo), "a2aa5384")["status"] == "needs_human"   # identity not confirmed


def test_buildings_property_type_not_filled_when_unclear(monkeypatch):
    monkeypatch.setattr(contract, "_map", lambda: {"parts": {"95a7efc3": {"efh": {"text": "S", "partId": "p-1"}, "mfh": {"text": "M", "partId": "p-3"}}}})
    base = {"match": "solar_box", "match_offset_m": 0.0, "attached": False, "nearest_neighbour_m": 9.0, "radius_m": 100,
            "building": {"function": "Residential house", "roof_form": "Gable roof", "floors": 2, "height_m": 9.0, "eave_m": 6.0, "footprint_m2": 110.0}}
    def pt(**over):
        raw = {**base, **{k: v for k, v in over.items() if k != "b"}, "building": {**base["building"], **over.get("b", {})}}
        return by_id(buildings.to_items(raw, geo_for(DEMO[1])), "95a7efc3")
    assert pt()["status"] == "filled"
    assert pt(b={"footprint_m2": 400.0})["status"] == "needs_human"           # too big for a single-family house
    assert pt(b={"function": "Building (31001_9998)"})["status"] == "needs_human"  # LoD2 does not say residential
    assert pt(match="nearest")["status"] == "needs_human"                      # building identity uncertain
    tall = {"floors": 6, "height_m": 21.0, "eave_m": 18.0}
    assert pt(b=tall)["status"] == "filled" and pt(b=tall)["value"]["partId"] == "p-3"   # tall block = multi-family
    assert pt(b={"floors": 4, "eave_m": 5.1})["status"] == "needs_human"       # 4 "storeys" but a 5 m eave: mansard villa (Möhlstr. 30)
    assert pt(b={"floors": 3})["status"] == "needs_human"                      # 3 storeys: ambiguous


def test_buildings_bucket_edges():
    assert [buildings.bucket(d) for d in (0, 4.9, 5, 9.9, 10, 19.9, 20, 49.9, 50, 100, None)] == [
        "lt5", "lt5", "5-10", "5-10", "10-20", "10-20", "20-50", "20-50", "gt50", "gt50", "gt50"]


def test_buildings_attached_semi_with_part_id(monkeypatch):
    raw = SEMI
    monkeypatch.setattr(contract, "_map", lambda: {"parts": {"95a7efc3": {"semi": {"text": "Semi-detached house", "partId": "p-semi"}}}})
    items = buildings.to_items(raw, geo_for(DEMO[0]))
    assert_valid(items)
    pt = by_id(items, "95a7efc3")
    assert pt["value"] == {"kind": "radio", "partId": "p-semi", "text": "Semi-detached house"}
    assert pt["status"] == "needs_human" and pt["confidence"] == 0.3


@pytest.mark.parametrize("fn,floors,attached,expect", [
    ("Building (31001_3034)", 3, False, None),             # museum: not residential, even though detached
    ("Building (31001_3012)", 5, True, None),              # town hall in a row: not a semi-detached house
    ("Building (31001_2463)", 1, False, "Garage"),
    ("Building (31001_2721)", 1, False, "Barn"),
    ("Residential building, other (31001_1123)", 4, True, "Multi-family house"),  # flats above shops
    ("Building (31001_9998)", 6, True, None),               # unknown use in a row (e.g. a town hall): undecided
    ("Residential building", 5, True, "Multi-family house"),
    ("Residential house", 2, True, "Semi-detached house"),  # low attached house (eave 6 m)
])
def test_property_type_from_alkis_function(monkeypatch, fn, floors, attached, expect):
    opts = [{"partId": f"p-{t}", "text": t} for t in ("Single-family house", "Multi-family house", "Semi-detached house", "Garage", "Barn")]
    monkeypatch.setattr(contract, "_map", lambda: {"all_parts": {"95a7efc3": {"parts": opts}},
                                                   "parts": {"95a7efc3": {"mfh": {"text": "Multi-family house", "partId": "p-Multi-family house"},
                                                                        "semi": {"text": "Semi-detached house", "partId": "p-semi"}}}})
    raw = {**SEMI, "attached": attached, "building": {**SEMI["building"], "function": fn, "floors": floors, "eave_m": 3.0 * floors}}
    pt = by_id(buildings.to_items(raw, geo_for(DEMO[0])), "95a7efc3")
    assert pt["status"] == ("filled" if fn == "Residential building" else "needs_human") and (pt["value"] or {}).get("text") == expect
    assert "ALKIS" in pt["note"] or expect


def test_checklist_map_covers_all_buckets():
    import json
    m = json.loads((contract.ROOT / "checklist_map.json").read_text("utf-8"))["parts"]["a2aa5384"]
    assert set(m) == {"lt5", "5-10", "10-20", "20-50", "gt50"} and all(v["partId"] for v in m.values())
    assert "semi" in json.loads((contract.ROOT / "checklist_map.json").read_text("utf-8"))["parts"]["95a7efc3"]


def test_fixture_matches_exact_normalized_address_only():
    assert fixture("marienplatz 8, 80331 muenchen", "geocode") is None
    assert fixture("Marienplatz", "geocode") is None                      # a prefix must no longer match
    assert fixture("  MARIENPLATZ 8,  80331 München ", "geocode") is not None


def test_buildings_fuzzy_match_is_low_confidence():
    raw = {**fixture(DEMO[1], "buildings"), "match": "nearest", "match_offset_m": 9.0}
    for i in buildings.to_items(raw, geo_for(DEMO[1])):
        assert i["confidence"] is None or i["confidence"] <= contract.LOW


def test_buildings_without_index_or_outside_bavaria(tmp_path, monkeypatch):
    monkeypatch.setenv("BUILDINGS_DIR", str(tmp_path))
    with pytest.raises(contract.NoData, match="Import"):
        asyncio.run(buildings.fetch(None, geo_for(DEMO[0])))
    with pytest.raises(contract.NoData, match="Bavaria"):
        asyncio.run(buildings.fetch(None, geo_for(DEMO[0], state="Hessen")))


# ---------- grid_operator ----------
GEO = None


def test_grid_unique_maps_to_both_ids(monkeypatch):
    monkeypatch.setattr(grid_operator, "ITEMS", ("aaaaaaaa", "bbbbbbbb"))  # PV and heat pump grid block
    raw = fixture(DEMO[0], "grid_operator")
    items = grid_operator.to_items(raw, geo_for(DEMO[0]))
    assert_valid(items)
    assert [i["status"] for i in items] == ["filled", "filled"]
    assert items[0]["value"] == items[1]["value"] and "SWM" in items[0]["value"]["text"]


def test_grid_ambiguous_is_needs_human(monkeypatch):
    monkeypatch.setattr(grid_operator, "ITEMS", ("aaaaaaaa", "bbbbbbbb"))
    raw = {"plz": "94469", "stand": "x", "vnb": [{"name": "Netz A"}, {"name": "Netz B"}]}
    items = grid_operator.to_items(raw, None)
    assert_valid(items)
    assert all(i["status"] == "needs_human" and i["value"] is None and "Netz A / Netz B" in i["note"] for i in items)


def test_grid_unknown_plz_is_missing(monkeypatch):
    monkeypatch.setattr(grid_operator, "ITEMS", ("aaaaaaaa",))
    items = grid_operator.to_items({"plz": "00000", "vnb": [], "stand": None}, None)
    assert items[0]["status"] == "missing" and "MASTR" in items[0]["note"]


# ---------- heritage ----------
def test_heritage_parse_real_gml():
    hits = heritage.parse_gml((ROOT / "tests" / "data" / "denkmal_marienplatz.gml").read_text("utf-8"))
    assert [(h["layer"], h["aktennummer"]) for h in hits] == [("einzeldenkmalO", "D-1-62-000-4288"), ("bauensembleO", "E-1-62-000-1")]
    assert hits[0]["adresse"] == "Marienplatz 8" and len(hits[1]["beschreibung"]) <= 300


def test_heritage_service_exception_raises():
    with pytest.raises(RuntimeError, match="ServiceException"):
        heritage.parse_gml("<ServiceExceptionReport><ServiceException>kaputt</ServiceException></ServiceExceptionReport>")


def _map_with(item_id, *texts):
    return {"all_parts": {item_id: {"parts": [{"text": t, "partId": f"id-{t}"} for t in texts]}}}


def test_heritage_hit_with_matching_address_is_filled_yes(monkeypatch):
    monkeypatch.setattr(contract, "_map", lambda: _map_with("e38f2040", "Yes", "No"))
    h = heritage.to_items(fixture(DEMO[0], "heritage"), geo_for(DEMO[0]))[0]   # monument "Marienplatz 8" at Marienplatz 8
    assert_valid([h])
    assert h["status"] == "filled" and h["value"]["text"] == "Yes" and h["confidence"] == contract.HIGH
    assert "D-1-62-000-4288" in h["note"] and "geoportal.bayern.de/bayernatlas/denkmal?location=80331;Marienplatz;8" in h["note"]


def test_heritage_hit_without_option_ids_stays_a_suggestion():
    h = heritage.to_items(fixture(DEMO[0], "heritage"), geo_for(DEMO[0]))[0]   # empty map in tests
    assert h["status"] == "needs_human" and h["value"] is None and "option id missing" in h["note"]


def test_heritage_monument_under_another_address_needs_review(monkeypatch):
    monkeypatch.setattr(contract, "_map", lambda: _map_with("e38f2040", "Yes", "No"))
    raw = {"hits": [{"layer": "einzeldenkmalO", "aktennummer": "D-1", "adresse": "Marienplatz 9"}], "deeplink": None}
    h = heritage.to_items(raw, geo_for(DEMO[0]))[0]
    assert h["status"] == "needs_human" and "different address" in h["note"]


def test_heritage_ensemble_only():
    raw = {"hits": [{"layer": "bauensembleO", "aktennummer": "E-1-62-000-1"}], "deeplink": None}
    h = heritage.to_items(raw, geo_for(DEMO[0]))[0]
    assert h["status"] == "needs_human" and "Ensemble E-1-62-000-1" in h["note"]


def test_heritage_no_hit_is_filled_no_only_when_the_roof_was_checked(monkeypatch):
    monkeypatch.setattr(contract, "_map", lambda: _map_with("e38f2040", "Yes", "No"))
    raw = {"hits": [], "deeplink": None}
    g = geo_for(DEMO[2])
    plain = heritage.to_items(raw, g)[0]
    assert plain["status"] == "needs_human" and plain["value"]["text"] == "No"        # building identity not confirmed
    with_roof = heritage.to_items(raw, dataclasses.replace(g, hint=(48.2, 11.6, 48.2001, 11.6001)))[0]
    assert_valid([with_roof])
    assert with_roof["status"] == "filled" and with_roof["value"]["text"] == "No" and with_roof["confidence"] == contract.GOOD


# ---------- priors (Energie-Atlas) ----------
GEO = lambda: geo_for(DEMO[1])  # noqa: E731


def test_priors_old_central_heating_block():
    raw = {"age": {"DominierendeBaualtersklasse": "1958-1968"},
           "heating": {"DominierenderHeizungstyp": "Zentralheizung", "DominierenderEnergieträger": "Gas"}}
    items = priors.to_items(raw, GEO())
    assert_valid(items)
    hw, meter = by_id(items, "b4da743f"), by_id(items, "9e18fc3f")
    assert hw["status"] == meter["status"] == "needs_human" and hw["value"] is None and meter["value"] is None
    assert hw["confidence"] == meter["confidence"] == contract.LOW
    assert "hot water storage tank" in hw["note"] and "before 1990" in meter["note"]


def test_priors_new_block_and_no_data():
    items = priors.to_items({"age": {"DominierendeBaualtersklasse": "2009 und später"}, "heating": None}, GEO())
    assert_valid(items)
    assert "No" in by_id(items, "9e18fc3f")["note"] and by_id(items, "b4da743f")["status"] == "missing"


# ---------- vision (aerial image + OpenAI) ----------
def test_vision_needs_key_and_model(monkeypatch):
    with pytest.raises(contract.NoData, match="OPENAI_API_KEY"):
        asyncio.run(vision.fetch(None, GEO()))
    monkeypatch.setenv("OPENAI_API_KEY", "sk-test")
    with pytest.raises(contract.NoData, match="OPENAI_MODEL"):
        asyncio.run(vision.fetch(None, GEO()))


def test_vision_agreement_between_runs():
    a = {"tile_type": "Pantile", "tile_confidence": 0.8, "solar_thermal": False, "solar_thermal_confidence": 0.9, "pv_visible": False, "pv_confidence": 0.9, "roof_visible": True}
    b = {**a, "tile_type": "Flat tile", "solar_thermal_confidence": 0.7, "pv_visible": True}
    m = vision._agree([a, b])
    assert m["tile_type"] is None and m["pv_visible"] is None and m["pv_confidence"] == 0      # runs disagree: no claim
    assert m["solar_thermal"] is False and m["solar_thermal_confidence"] == 0.7              # agree: lowest confidence


def test_vision_solar_thermal_no_is_filled_only_on_the_sharp_image(monkeypatch):
    monkeypatch.setattr(contract, "_map", lambda: _map_with("1de0a7b5", "Yes", "No"))
    ans = {"tile_type": "Pantile", "tile_confidence": 0.8, "tile_color": "red", "solar_thermal": False, "solar_thermal_confidence": 0.9, "roof_visible": True}
    sharp = vision.to_items({"model": "m", "image": "solar_rgb", "answer": ans}, GEO())
    assert_valid(sharp)
    st, t = by_id(sharp, "1de0a7b5"), by_id(sharp, "d9a11fbf")
    assert st["status"] == "filled" and st["value"]["text"] == "No" and st["confidence"] == contract.GOOD
    assert t["status"] == "needs_human" and "Pantile" in t["note"]                            # tile type is never filled
    assert by_id(vision.to_items({"model": "m", "image": "dop20", "answer": ans}, GEO()), "1de0a7b5")["status"] == "needs_human"
    assert by_id(vision.to_items({"model": "m", "image": "solar_rgb", "answer": {**ans, "solar_thermal_confidence": 0.5}}, GEO()), "1de0a7b5")["status"] == "needs_human"
    assert by_id(vision.to_items({"model": "m", "image": "solar_rgb", "answer": {**ans, "solar_thermal_confidence": 0.8}}, GEO()), "1de0a7b5")["status"] == "needs_human"  # unclear roofs land at 0.8


def test_vision_collectors_seen_stays_a_suggestion(monkeypatch):
    monkeypatch.setattr(contract, "_map", lambda: _map_with("1de0a7b5", "Yes", "No"))
    ans = {"tile_type": None, "solar_thermal": True, "solar_thermal_confidence": 0.95, "roof_visible": True, "evidence": "two panels"}
    st = by_id(vision.to_items({"model": "m", "image": "solar_rgb", "answer": ans}, GEO()), "1de0a7b5")
    assert st["status"] == "needs_human" and st["value"]["text"] == "Yes"


def test_vision_unknown_tile_and_hidden_roof():
    raw = {"model": "m", "image": "dop20", "answer": {"tile_type": "Schiefer", "solar_thermal": None, "roof_visible": True}}
    assert all(i["status"] == "missing" for i in vision.to_items(raw, GEO()))
    assert all(i["status"] == "missing" for i in vision.to_items({"model": "m", "answer": {"roof_visible": False}}, GEO()))


# ---------- neue Items: Anlagengroesse, Eigentum, Geruest ----------
def test_solar_max_system_size_is_upper_bound_only():
    items = solar.to_items(fixture(DEMO[1], "solar"), geo_for(DEMO[1]))
    assert_valid(items)
    size = by_id(items, "6c27d96c")
    assert size["status"] == "needs_human" and size["value"] is None and "kWp" in size["note"]


def test_buildings_ownership_and_scaffold():
    raw = {"match": "contains", "match_offset_m": 0.0, "attached": False, "nearest_neighbour_m": 1.5, "radius_m": 100,
           "building": {"function": "Residential house", "roof_form": "Gable roof", "floors": 2, "height_m": 9.0, "eave_m": 6.0, "footprint_m2": 110.0}}
    items = buildings.to_items(raw, GEO())
    assert_valid(items)
    assert by_id(items, "f2e029d6")["status"] == "needs_human" and by_id(items, "f2e029d6")["value"] is None
    assert "restrictions" in by_id(items, "bd6aa2b7")["note"]
    mfh = buildings.to_items({**raw, "building": {**raw["building"], "floors": 4}}, GEO())
    assert by_id(mfh, "f2e029d6")["status"] == "missing"


# ---------- site plans (side clearance, outdoor heat pump, scaffolding) ----------
def test_side_clearance_per_compass_side():
    from shapely.geometry import box
    house = box(0, 0, 10, 8)
    others = [box(14, 0, 20, 8),          # 4 m east
              box(-3, 11, 13, 20)]        # 3 m north
    sides = buildings.side_clearance(house, others)
    assert sides == {"north": 3.0, "south": buildings.SIDE_REACH_M, "east": 4.0, "west": buildings.SIDE_REACH_M}


def test_site_plans_are_photo_suggestions_never_filled():
    items = buildings._site_plans({"north": 3.0, "south": 15, "east": 4.0, "west": 1.0}, "", False)
    assert_valid(items)
    hp, sc = by_id(items, "aaa8f15f"), by_id(items, "b3d365c5")
    assert hp["status"] == sc["status"] == "needs_human" and hp["value"] is None and sc["value"] is None
    assert "start on the south side" in hp["note"] and "3 m to the neighbour" in hp["note"]
    tie = by_id(buildings._site_plans({"north": 15, "south": 15, "east": 4.0, "west": 1.0}, "", False), "aaa8f15f")
    assert "north, south sides are all open" in tie["note"]
    assert "south, east, north" in sc["note"] and "west" not in sc["note"].split("(")[0]   # west has only 1 m


def test_site_plans_missing_without_data():
    assert all(i["status"] == "missing" for i in buildings._site_plans(None, "", False))


# ---------- building facts and scaffolding as filled ----------
def _raw(**over):
    base = {"match": "solar_box", "match_offset_m": 0.0, "attached": False, "nearest_neighbour_m": 9.0, "radius_m": 100,
            "sides": {"north": 15, "south": 6.0, "east": 3.0, "west": 15},
            "building": {"function": "Residential house", "roof_form": "Gable roof", "floors": 2, "height_m": 9.0, "eave_m": 6.0, "footprint_m2": 110.0}}
    return {**base, **over}


def _bmap(monkeypatch):
    monkeypatch.setattr(contract, "_map", lambda: {"all_parts": {"bd6aa2b7": {"parts": [{"text": "Yes", "partId": "y"}, {"text": "No", "partId": "n"}]}}})


def test_building_facts_filled_only_when_identity_confirmed():
    geo = geo_for(DEMO[1])
    ok = by_id(buildings.to_items(_raw(), geo), "c492d8da")
    assert ok["status"] == "filled" and ok["confidence"] == contract.GOOD and ok["value"]["kind"] == "freetext"
    assert by_id(buildings.to_items(_raw(match="nearest"), geo), "c492d8da")["status"] == "needs_human"
    no_h = _raw(); no_h["building"] = {**no_h["building"], "height_m": None}
    assert by_id(buildings.to_items(no_h, geo), "c492d8da")["status"] == "needs_human"


def test_scaffolding_yes_filled_for_a_detached_house_with_room(monkeypatch):
    _bmap(monkeypatch)
    geo = geo_for(DEMO[1])
    sc = by_id(buildings.to_items(_raw(), geo), "bd6aa2b7")
    assert sc["status"] == "filled" and sc["value"]["text"] == "Yes" and sc["confidence"] == contract.GOOD
    for bad in (_raw(attached=True), _raw(match="nearest"), _raw(sides={"north": 15, "south": 3, "east": 3, "west": 2}),   # attached / identity / one roomy side at most
                _raw(building={**_raw()["building"], "eave_m": 15.0}), _raw(nearest_neighbour_m=4.0)):
        i = by_id(buildings.to_items(bad, geo), "bd6aa2b7")
        assert i["status"] == "needs_human" and (i["value"] is None or i["value"]["text"] == "Yes")


# ---------- model3d (DSM -> height grid, roof face planes) ----------
def _tif(arr):
    import io as _io
    import tifffile
    b = _io.BytesIO()
    tifffile.imwrite(b, arr, compression="deflate")
    return b.getvalue()


def _gable(noise=0.03, hc_error=0.0):
    """A 10 x 8 m house, ridge east-west at 8 m, 40 degree faces, a 1 m chimney; surface in metres above the ground, x east, n north."""
    import numpy as np
    px, W, H = 0.25, 120, 120
    x = (np.arange(W) - (W - 1) / 2) * px
    n = -(np.arange(H) - (H - 1) / 2) * px
    X, N = np.meshgrid(x, n)
    t = np.tan(np.radians(40))
    inside = (np.abs(X) <= 5) & (np.abs(N) <= 4)
    rel = np.where(inside, 8 - t * np.abs(N), 0.0)
    rel[(np.abs(X - 2) < 0.5) & (np.abs(N - 2) < 0.5)] += 1.0                  # chimney on the north face
    rel = rel + np.random.default_rng(1).normal(0, noise, rel.shape)
    segs = [{"pitch": 40, "az": 180, "xc": 0, "nc": -2, "hc": 8 - 2 * t + hc_error, "area": 52, "sun": 1100},
            {"pitch": 40, "az": 0, "xc": 0, "nc": 2, "hc": 8 - 2 * t + hc_error, "area": 52, "sun": 800}]
    return rel.astype(np.float32), inside.astype(np.uint8), px, segs, X, N


def test_model3d_fit_faces_recovers_the_planes_and_leaves_the_chimney_alone():
    import numpy as np
    from maps_agent import model3d
    rel, inside, px, segs, X, N = _gable()
    grid, fitted, faces = model3d.fit_faces(rel, inside, px, segs)
    assert [f["id"] for f in faces] == [1, 2]
    south, north = faces
    assert abs(south["pitch_deg"] - 40) < 0.8 and abs(south["azimuth_deg"] - 180) < 1.5 and abs(north["azimuth_deg"] % 360) < 1.5 or abs(north["azimuth_deg"] - 360) < 1.5
    assert south["rmse_m"] < 0.06 and north["rmse_m"] < 0.1 and south["sun_kwh_kw"] == 1100
    assert abs(south["area_m2"] - 10 * 4 / np.cos(np.radians(40))) < 3                      # about 52 m2
    i, j = np.argmin(abs(X[0] - 0)), np.argmin(abs(N[:, 0] - (-2)))
    assert grid[j, i] == 1                                                                   # a south-face pixel belongs to face 1
    ci, cj = np.argmin(abs(X[0] - 2)), np.argmin(abs(N[:, 0] - 2))
    assert grid[cj, ci] == 0 and fitted[cj, ci] == rel[cj, ci]                               # chimney: no face, measured height kept
    assert np.abs(fitted - rel)[grid > 0].max() < 0.2                                        # fitted plane stays on the measured surface


def test_model3d_fit_tolerates_a_wrong_solar_plane_height():
    from maps_agent import model3d
    rel, inside, px, segs, *_ = _gable(hc_error=0.3)           # Solar plane 30 cm off: the refit corrects it
    _, _, faces = model3d.fit_faces(rel, inside, px, segs)
    assert len(faces) == 2 and all(f["rmse_m"] < 0.12 for f in faces)


def test_model3d_no_segments_no_faces():
    from maps_agent import model3d
    rel, inside, px, _, *_ = _gable()
    grid, fitted, faces = model3d.fit_faces(rel, inside, px, [])
    assert faces == [] and grid.max() == 0


def test_model3d_target_region_is_the_component_under_the_roof_box():
    import numpy as np
    from maps_agent import model3d
    mask = np.zeros((60, 60), np.uint8)
    mask[10:20, 10:20] = 1                                     # target
    mask[40:55, 40:55] = 1                                     # bigger building elsewhere, must not be picked
    px = 0.25
    x = lambda i: (i - 29.5) * px                              # noqa: E731
    hint = (x(10), -(19 - 29.5) * px, x(19), -(10 - 29.5) * px)  # x0, n0, x1, n1 around the first block
    t = model3d.target_region(mask, px, hint)
    assert t[15, 15] == 1 and t[45, 45] == 0 and t.sum() == 100


def test_model3d_decode_and_pack_heights_relative_to_the_ground():
    import base64
    import numpy as np
    from maps_agent import model3d
    rel, inside, px, segs, *_ = _gable(noise=0)
    dsm = (rel + 520).astype(np.float32)
    dsm[0, 0] = np.nan                                          # nodata hole
    r, mask, rgb, ground, invalid = model3d._decode(_tif(dsm), _tif(np.zeros((120, 120, 3), np.uint8)), _tif(inside))
    assert abs(ground - 520) < 0.05 and 0 < invalid < 0.01 and abs(r[0, 0]) < 0.1   # hole becomes flat ground, not invented relief
    out = model3d.pack(r, mask, rgb, ground, {"w": 120, "h": 120}, px, (-5, -4, 5, 4), segs)
    h = np.frombuffer(base64.b64decode(out["heights_b64"]), dtype="<i2").reshape(120, 120) / 100
    assert abs(h.max() - 8.0) < 0.15 and len(out["faces"]) == 2 and out["rgb"].startswith("data:image/jpeg;base64,") and out["target_max_m"] >= 7.8


def test_model3d_rejects_empty_or_mismatched_layers():
    import numpy as np
    from maps_agent import model3d
    nan = np.full((4, 4), np.nan, dtype=np.float32)
    with pytest.raises(contract.NoData):
        model3d._decode(_tif(nan), _tif(np.zeros((4, 4, 3), np.uint8)), _tif(np.zeros((4, 4), np.uint8)))
    with pytest.raises(contract.NoData):
        model3d._decode(_tif(np.ones((4, 4), np.float32)), _tif(np.zeros((5, 4, 3), np.uint8)), _tif(np.zeros((4, 4), np.uint8)))


# ---------- building facts and scaffolding as filled ----------
def _raw(**over):
    base = {"match": "solar_box", "match_offset_m": 0.0, "attached": False, "nearest_neighbour_m": 9.0, "radius_m": 100,
            "sides": {"north": 15, "south": 6.0, "east": 3.0, "west": 15},
            "building": {"function": "Residential house", "roof_form": "Gable roof", "floors": 2, "height_m": 9.0, "eave_m": 6.0, "footprint_m2": 110.0}}
    return {**base, **over}


def _bmap(monkeypatch):
    monkeypatch.setattr(contract, "_map", lambda: {"all_parts": {"bd6aa2b7": {"parts": [{"text": "Yes", "partId": "y"}, {"text": "No", "partId": "n"}]}}})


def test_building_facts_filled_only_when_identity_confirmed():
    geo = geo_for(DEMO[1])
    ok = by_id(buildings.to_items(_raw(), geo), "c492d8da")
    assert ok["status"] == "filled" and ok["confidence"] == contract.GOOD and ok["value"]["kind"] == "freetext"
    assert by_id(buildings.to_items(_raw(match="nearest"), geo), "c492d8da")["status"] == "needs_human"
    no_h = _raw(); no_h["building"] = {**no_h["building"], "height_m": None}
    assert by_id(buildings.to_items(no_h, geo), "c492d8da")["status"] == "needs_human"


def test_scaffolding_yes_filled_for_a_detached_house_with_room(monkeypatch):
    _bmap(monkeypatch)
    geo = geo_for(DEMO[1])
    sc = by_id(buildings.to_items(_raw(), geo), "bd6aa2b7")
    assert sc["status"] == "filled" and sc["value"]["text"] == "Yes" and sc["confidence"] == contract.GOOD
    for bad in (_raw(attached=True), _raw(match="nearest"), _raw(sides={"north": 15, "south": 3, "east": 3, "west": 2}),   # attached / identity / one roomy side at most
                _raw(building={**_raw()["building"], "eave_m": 15.0}), _raw(nearest_neighbour_m=4.0)):
        i = by_id(buildings.to_items(bad, geo), "bd6aa2b7")
        assert i["status"] == "needs_human" and (i["value"] is None or i["value"]["text"] == "Yes")


# ---------- model3d (DSM -> height grid) ----------
def _tif(arr):
    import io as _io
    import tifffile
    b = _io.BytesIO()
    tifffile.imwrite(b, arr, compression="deflate")
    return b.getvalue()


def test_model3d_local_ground_follows_a_sloping_site():
    import numpy as np
    from maps_agent import model3d
    rel, inside, px, segs, X, N = _gable(noise=0)
    slope = (1.5 + 0.12 * (-N)).astype(np.float32)         # terrain 1.5 m above the crop minimum at the house, rising towards the north
    rel2 = np.where(inside > 0, rel + 1.5 + 0.12 * 0, rel + slope)   # building stands on that ground, plus ground elsewhere
    off = model3d.local_ground(rel2, inside, inside, px)
    assert 0.5 < off < 1.9                                  # ground around the house (low percentile of a sloped ring), not 0
    assert model3d.local_ground(rel2, inside, np.zeros_like(inside), px) == 0.0


def test_model3d_pack_references_heights_to_the_ground_around_the_house():
    import base64
    import numpy as np
    from maps_agent import model3d
    rel, inside, px, segs, *_ = _gable(noise=0)
    lifted = np.where(inside > 0, rel + 3.0, 3.0).astype(np.float32)     # whole scene 3 m above "ground 0" of the crop
    segs = [{**s, "hc": s["hc"] + 3.0} for s in segs]
    out = model3d.pack(lifted, inside, __import__("PIL.Image", fromlist=["Image"]).new("RGB", (120, 120)), 0.0, {"w": 120, "h": 120}, px, (-5, -4, 5, 4), segs)
    h = np.frombuffer(base64.b64decode(out["heights_b64"]), dtype="<i2").reshape(120, 120) / 100
    assert abs(out["ground_local_offset_m"] - 3.0) < 0.1 and abs(h.max() - 8.0) < 0.2 and len(out["faces"]) == 2


# ---------- lod2_3d: exact LoD2 solids around the address ----------
def _solid(bid, lng, lat, w=0.0001):
    ring = [[lng, lat, 500.0], [lng + w, lat, 500.0], [lng + w, lat + w, 500.0], [lng, lat + w, 500.0], [lng, lat, 500.0]]
    return {"id": bid, "function": "x", "roof_form": "Gable roof", "ground_z": 500.0,
            "surfaces": [{"t": "ground", "rings": [ring]}, {"t": "roof", "rings": [[[p[0], p[1], 508.0] for p in ring]]}]}


def _geo(lat, lng, hint=None):
    from maps_agent.geocode import Geo
    return Geo(lat=lat, lng=lng, formatted="Teststr. 1, München", plz="80331", city="München", state="Bayern", street="Teststr.", number="1", precise=True, hint=hint)


def test_lod2_3d_picks_building_under_the_point_and_reports_ground(monkeypatch, tmp_path):
    import asyncio
    from maps_agent import lod2_3d
    a, b = _solid("A", 11.5, 48.1), _solid("B", 11.5005, 48.1)
    monkeypatch.setattr(lod2_3d, "load", lambda lat, lng: [a, b])
    out = asyncio.run(lod2_3d.fetch(None, (_geo(48.10005, 11.50005), None)))
    assert out["target_id"] == "A" and out["ground_z"] == 500.0 and len(out["buildings"]) >= 1


def test_lod2_3d_without_imported_data_is_missing_with_import_hint(monkeypatch):
    import asyncio
    from maps_agent import contract, lod2_3d
    monkeypatch.setattr(lod2_3d, "load", lambda lat, lng: [])
    with pytest.raises(contract.NoData) as e:
        asyncio.run(lod2_3d.fetch(None, (_geo(48.1, 11.5), None)))
    assert "import_lod2" in str(e.value)


def test_viewer_js_has_valid_syntax(tmp_path):
    """The 3D viewer has no browser test; a syntax slip blanks the whole view (a line comment once swallowed code). Skipped without node."""
    import shutil
    import subprocess
    from pathlib import Path
    node = shutil.which("node")
    if not node:
        pytest.skip("node not installed")
    f = tmp_path / "viewer3d.mjs"
    f.write_text((Path(__file__).resolve().parents[1] / "web" / "viewer3d.js").read_text("utf-8"), "utf-8")
    r = subprocess.run([node, "--check", str(f)], capture_output=True, text=True)
    assert r.returncode == 0, r.stderr


def test_outdoor_notes_filled_only_for_detached(monkeypatch):
    raw = {**SEMI, "attached": False, "nearest_neighbour_m": 8.0, "sides": {"north": 15, "south": 6.5, "east": 8.0, "west": 15}}
    o = by_id(buildings.to_items(raw, geo_for(DEMO[0])), "ba7ef50f")
    assert o["status"] == "filled" and "south 6.5 m" in o["value"]["text"] and "8 m" in o["value"]["text"]
    o = by_id(buildings.to_items({**raw, "attached": True}, geo_for(DEMO[0])), "ba7ef50f")
    assert o["status"] == "needs_human"


def test_attached_tall_eave_suggests_mfh_not_semi(monkeypatch):
    monkeypatch.setattr(contract, "_map", lambda: {"parts": {"95a7efc3": {"mfh": {"text": "Multi-family house", "partId": "p-m"}}}})
    raw = {**SEMI, "building": {**SEMI["building"], "floors": 3, "eave_m": 10.1}}  # Gebsattelstr. 10: apartment block in a row
    pt = by_id(buildings.to_items(raw, geo_for(DEMO[0])), "95a7efc3")
    assert pt["status"] == "needs_human" and pt["value"]["partId"] == "p-m"
