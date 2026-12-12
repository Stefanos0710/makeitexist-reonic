"""facade: model JSON is cleaned at the trust boundary, two looks must agree, Street View defaults on, failures give no value."""
import asyncio
import copy
import math
import dataclasses

import pytest

from maps_agent import dossier, facade
from maps_agent.contract import NoData

LOOK = {"visible": True, "obstructed": 0.1, "confidence": 0.8, "evidence": "front facade", "storeys": 2,
        "wall": {"material": "render", "color": "#d8d0c0", "plinth_color": None, "upper_material": None, "upper_color": None},
        "trim_color": "#ffffff", "frame_color": "#f4f4f4", "shutters": {"present": True, "color": "#2f4a3a"},
        "roof": {"covering": "clay_tile", "color": "#a0522d"},
        "rows": [{"windows": [{"x": 0.25, "w": 0.1, "h": 1.4, "kind": "window"}]}, {"windows": [{"x": 0.25, "w": 0.1, "h": 1.2, "kind": "window"}]}],
        "door": {"x": 0.7, "w": 0.12, "color": "#3a2a20"}, "garage": None,
        "extras": {"porch": False, "balcony": False, "bay_window": False, "dormers": 0}}


def look(**over):
    return {**copy.deepcopy(LOOK), **over}


def test_clean_drops_invalid_fields_never_repairs_them():
    a = facade._clean(look(wall={"material": "gold", "color": "red", "plinth_color": "#12345"}, rows=[{"windows": [{"x": 2, "w": 0.01}, {"x": "a", "w": 0.1}]}], door={"x": 0.5, "w": 0.9}))
    assert a["wall"] == {"material": None, "color": None, "plinth_color": None, "upper_material": None, "upper_color": None}
    assert a["rows"] is None and a["door"] is None                       # out-of-range width, bad type, oversized door: dropped, nothing invented
    assert facade._clean(look(visible=False)) is None and facade._clean("not json") is None


def test_merge_keeps_only_what_both_looks_agree_on():
    m = facade.merge([look(), look()])
    assert m["layout_ok"] and m["wall"]["material"] == "render" and m["rows"] and len(m["rows"]) == 2
    other = look(wall={**LOOK["wall"], "material": "brick", "color": "#8b3a2a"}, rows=[{"windows": []}, {"windows": []}, {"windows": [{"x": 0.5, "w": 0.1}]}])
    m = facade.merge([look(), other])
    assert m["wall"]["material"] is None and m["wall"]["color"] is None     # looks disagree: no value
    assert m["rows"] is None and not m["layout_ok"]                         # different window layout: generic windows
    assert facade.merge([look(), look(visible=False)]) is None             # one look sees no house: nothing


def test_layout_is_not_used_when_the_facade_is_hidden_or_the_model_unsure():
    assert not facade.merge([look(obstructed=0.5)] * 2)["layout_ok"]
    assert not facade.merge([look(confidence=0.4)] * 2)["layout_ok"]
    assert facade.merge([look(obstructed=0.5)] * 2)["wall"]["color"]     # colours survive trees, positions do not


def test_street_view_is_on_unless_switched_off_and_failures_give_missing(monkeypatch):
    monkeypatch.delenv("MAPS_STREETVIEW", raising=False)
    assert facade.enabled()
    monkeypatch.setenv("MAPS_STREETVIEW", "0")
    assert not facade.enabled()
    with pytest.raises(NoData):
        asyncio.run(facade.fetch(None, None))
    monkeypatch.setenv("MAPS_MOCK", "0")
    raw, err = asyncio.run(dossier._call("facade", facade, None, None, "x"))
    assert raw is None and err.startswith("facade:")                      # off / timeout / empty: a note, never a value


def test_facade_timeout_gives_no_value(monkeypatch):
    monkeypatch.setenv("MAPS_MOCK", "0")

    class Slow:
        @staticmethod
        async def fetch(client, arg):
            await asyncio.sleep(5)

    monkeypatch.setattr(dossier.config, "timeout_for", lambda name: 0.05)
    raw, err = asyncio.run(dossier._call("facade", Slow, None, None, "x"))
    assert raw is None and "timeout" in err


# ---------- Street View -> checklist items (facade.apply) ----------
from conftest import DEMO, assert_valid, by_id  # noqa: E402

from maps_agent import contract, geocode  # noqa: E402
from maps_agent.contract import freetext, item, missing  # noqa: E402

ROOF = {"covering": "clay_tile", "color": "#a0522d", "seen": 0.8, "tile": "Pantile", "pv": None, "solar_thermal": None}
PARTS = {"all_parts": {s: {"parts": [{"text": t, "partId": f"{s}-{t}"} for t in ts]} for s, ts in {
    "d9a11fbf": ["Beaver tail", "Flat tile", "Pantile", "Frankfurt pan tile", "Other"], "0c08e347": ["Yes", "No"], "1de0a7b5": ["Yes", "No"]}.items()}}


def street(monkeypatch, roof=None, conf=0.8, obstructed=0.1, **over):
    """A raw["facade"] as two agreeing looks would give it."""
    monkeypatch.setattr(contract, "_map", lambda: PARTS)
    a = facade.merge([look(roof={**ROOF, **(roof or {})}, confidence=conf, obstructed=obstructed, **over)] * 2)
    return {"facade": {"answer": a, "pano": {"id": "p", "date": "2023-05"}}}


def radio(short, text, status="needs_human", conf=0.6):
    return item(short, {"kind": "radio", "partId": f"{short}-{text}", "text": text}, status, conf, (), "from the aerial image")


def test_merge_keeps_roof_facts_only_when_both_looks_agree():
    both = facade.merge([look(roof={**ROOF, "pv": True}), look(roof={**ROOF, "pv": True})])["roof"]
    assert both["tile"] == "Pantile" and both["pv"] is True and both["seen"] == 0.8
    split = facade.merge([look(roof={**ROOF, "pv": True}), look(roof={**ROOF, "pv": False, "tile": "Flat tile"})])["roof"]
    assert split["pv"] is None and split["tile"] is None                  # the looks disagree: no statement
    junk = facade._clean(look(roof={"covering": "slate", "tile": "Roman", "pv": "yes", "seen": 7}))["roof"]
    assert junk["tile"] is None and junk["pv"] is None and junk["seen"] == 1.0   # bad values are dropped, never repaired


def test_tile_street_view_suggests_agrees_or_conflicts(monkeypatch):
    raw = street(monkeypatch)
    items = [missing("d9a11fbf", "no aerial answer")]
    facade.apply(items, raw)
    t = items[0]
    assert t["status"] == "needs_human" and t["value"]["text"] == "Pantile" and t["confidence"] == contract.MEDIUM   # never filled on its own
    assert_valid(items)
    items = [radio("d9a11fbf", "Pantile")]                                  # aerial agrees: more evidence and confidence, still a suggestion
    facade.apply(items, raw)
    assert items[0]["status"] == "needs_human" and items[0]["confidence"] == contract.GOOD and len(items[0]["evidence"]) == 1 and "agrees" in items[0]["note"]
    items = [radio("d9a11fbf", "Beaver tail")]                              # aerial disagrees: a human decides
    facade.apply(items, raw)
    t = items[0]
    assert t["status"] == "conflict" and t["confidence"] <= contract.LOW and t["value"]["text"] == "Beaver tail" and t["evidence"][-1]["supports"] is False
    assert_valid(items)


def test_tile_leaves_a_measured_flat_roof_alone_and_maps_non_tiles_to_other(monkeypatch):
    items = [radio("d9a11fbf", "Other", status="filled", conf=0.8)]
    facade.apply(items, street(monkeypatch, {"tile": "Pantile"}))
    assert items[0]["status"] == "filled" and items[0]["evidence"] == []
    items = [missing("d9a11fbf", "x")]
    facade.apply(items, street(monkeypatch, {"covering": "slate", "tile": None}))
    assert items[0]["value"]["text"] == "Other"
    items = [missing("d9a11fbf", "x")]
    facade.apply(items, street(monkeypatch, {"covering": "slate", "tile": "Pantile"}))   # self-contradicting look: nothing
    assert items[0]["status"] == "missing"


def test_pv_and_solar_thermal_street_view_is_one_way(monkeypatch):
    raw = street(monkeypatch, {"pv": True, "solar_thermal": True, "tile": None})
    items = [missing("0c08e347", "x"), missing("1de0a7b5", "x")]
    facade.apply(items, raw)
    assert [(i["value"]["text"], i["status"]) for i in items if i["item_id"] != "c492d8da"] == [("Yes", "needs_human")] * 2   # a suggestion only
    items = [radio("0c08e347", "No", "filled", 0.8), radio("1de0a7b5", "No", "needs_human")]            # aerial said No: conflict, not an override
    facade.apply(items, raw)
    assert all(i["status"] == "conflict" and i["value"]["text"] == "No" for i in items if i["item_id"] != "c492d8da")
    items = [radio("0c08e347", "Yes", "filled", 0.8)]                                                    # confirmed from a third side
    facade.apply(items, raw)
    assert items[0]["status"] == "filled" and items[0]["confidence"] == contract.HIGH
    assert_valid(items)
    # a clear roof without modules says nothing about the hidden slope: items stay as they are
    items = [radio("0c08e347", "Yes", "filled", 0.8), missing("1de0a7b5", "x")]
    facade.apply(items, street(monkeypatch, {"pv": False, "solar_thermal": False}))
    assert items[0]["confidence"] == 0.8 and items[1]["status"] == "missing"


def test_hidden_roof_or_unsure_look_changes_nothing(monkeypatch):
    for raw in (street(monkeypatch, {"seen": 0.1, "pv": True}), street(monkeypatch, {"pv": True}, conf=0.3)):
        items = [missing("0c08e347", "x"), missing("d9a11fbf", "x"), missing("c492d8da", "x")]
        facade.apply(items, raw)
        assert all(i["status"] == "missing" for i in items if i["item_id"] != "c492d8da")   # roof items untouched when the roof is hidden / the look unsure
    assert by_id(items, "c492d8da")["status"] == "missing"                                  # unsure look (conf 0.3): not even the facade line
    items = [missing("0c08e347", "x")]
    facade.apply(items, street(monkeypatch, {"pv": True}, conf=0.5, obstructed=0.5))   # unclear look: suggestion with low confidence
    assert items[0]["confidence"] == contract.LOW


def test_building_info_gets_a_facade_line_and_a_storey_check(monkeypatch):
    raw = street(monkeypatch, extras={"porch": True, "balcony": False, "bay_window": False, "dormers": 2}, garage={"x": 0.2, "w": 0.2, "color": "#ffffff"})
    raw["buildings"] = {"building": {"floors": 3}}
    items = [item("c492d8da", freetext("- Storeys: 3"), "filled", 0.8, (), "from LoD2")]
    facade.apply(items, raw)
    i = items[0]
    assert i["status"] == "filled" and "- Facade (Street View (2023-05) estimate): render, 2 levels" in i["value"]["text"]
    assert "garage" in i["value"]["text"] and "2 dormers" in i["value"]["text"] and "no " not in i["value"]["text"].split("Facade")[1]   # no negative claims
    assert "counts 2 levels, LoD2 3 storeys" in i["note"]
    items = [missing("c492d8da", "no building data")]
    facade.apply(items, raw)
    assert items[0]["status"] == "needs_human" and items[0]["value"]["text"].startswith("- Facade")
    assert_valid(items)


def test_dossier_applies_street_view_before_the_follow_ups(monkeypatch):
    """Whole path in mock mode: fixture -> raw.facade -> items; the follow-up for 'Yes' PV sees the street evidence; an imprecise geocode ignores it."""
    monkeypatch.setenv("MAPS_STREETVIEW", "1")
    monkeypatch.setattr(contract, "_map", lambda: PARTS)
    fac = {"source": "streetview", "pano": {"id": "p", "date": "2023-05"}, "answer": facade.merge([look(roof={**ROOF, "pv": True})] * 2)}
    real = dossier.fixture
    monkeypatch.setattr(dossier, "fixture", lambda a, m: fac if m == "facade" else real(a, m))
    d = asyncio.run(dossier.build_dossier(DEMO[1]))
    assert_valid(d["items"])
    assert by_id(d["items"], "0c08e347")["value"]["text"] == "Yes" and by_id(d["items"], "f730f804")["status"] == "needs_human"
    assert d["raw"]["facade"] and any("Street View" in x for x in d["licenses"]) and "facade_items" not in d["raw"]["errors"]
    real_parse = geocode.parse
    monkeypatch.setattr(geocode, "parse", lambda raw: dataclasses.replace(real_parse(raw), precise=False))
    d = asyncio.run(dossier.build_dossier(DEMO[1]))
    assert by_id(d["items"], "0c08e347")["status"] == "missing"


# ---------- Street View fetch: facade shot + roof shot ----------
class FakeSV:
    """Street View metadata + static images; `fail_pitch` makes the shot at that pitch return an error page."""
    def __init__(self, fail_pitch=None, status="OK", dist_m=15):
        self.calls, self.fail_pitch, self.status, self.dist_m = [], fail_pitch, status, dist_m

    async def get(self, url, params):
        self.calls.append(params)
        if url == facade.META:
            return type("R", (), {"json": lambda s: {"status": self.status, "pano_id": "pid", "date": "2023-05", "copyright": "c",
                                                    "location": {"lat": 48.1 - self.dist_m / 110540, "lng": 11.6}}})()
        bad = params["pitch"] == self.fail_pitch or (self.fail_pitch == "roof" and params["pitch"] != 8)
        return type("R", (), {"status_code": 404 if bad else 200, "headers": {"content-type": "text/html" if bad else "image/jpeg"},
                              "content": b"front" if params["pitch"] == 8 else b"roof"})()


def test_street_view_fetch_returns_facade_and_roof_shot(monkeypatch):
    monkeypatch.setenv("GOOGLE_MAPS_API_KEY", "k")
    geo = geocode.Geo(48.1, 11.6, "x", "80331", "München", "Bayern", "S", "1", True)
    sv = FakeSV()
    imgs, cam, pano = asyncio.run(facade.streetview(sv, geo))
    assert imgs == [b"front", b"roof"] and pano["date"] == "2023-05"
    assert cam["roof_pitch"] == round(math.degrees(math.atan((facade.ROOF_AIM_M - facade.CAM_H_M) / cam["dist"])))   # 17 deg at 15 m
    assert {c["pitch"] for c in sv.calls if "pitch" in c} == {8, cam["roof_pitch"]}
    imgs, _, _ = asyncio.run(facade.streetview(FakeSV(fail_pitch="roof"), geo))                   # roof shot is best effort
    assert imgs == [b"front"]
    with pytest.raises(NoData):                                                                   # the facade shot is not
        asyncio.run(facade.streetview(FakeSV(fail_pitch=8), geo))
    for sv in (FakeSV(status="ZERO_RESULTS"), FakeSV(dist_m=2), FakeSV(dist_m=90)):               # no pano / too close / too far: no value, with a reason
        with pytest.raises(NoData):
            asyncio.run(facade.streetview(sv, geo))


# ---------- second vantage point: the clearer of two views wins ----------
GEO = geocode.Geo(48.1, 11.6, "x", "80331", "München", "Bayern", "S", "1", True)


def _vantages(monkeypatch, answers, second_ok=True):
    """streetview() gives pano p1 at the house and p2 along the street; analyse() answers per pano (an exception = no usable look)."""
    monkeypatch.setenv("MAPS_STREETVIEW", "1")
    calls = []

    async def sv(client, geo, at=None, skip=()):
        calls.append((at, tuple(skip)))
        if at is None:
            return [b"p1"], {"lat": 48.1, "lng": 11.6, "heading": 90.0, "dist": 20, "fov": 50}, {"id": "p1"}
        if not second_ok:
            raise NoData("none")
        return [b"p2"], {"lat": at[0], "lng": at[1], "heading": 80.0, "dist": 22, "fov": 50}, {"id": "p2"}

    async def an(client, imgs):
        r = answers[imgs[0]]
        if isinstance(r, Exception):
            raise r
        return {"answer": {**_ans(confidence=r[1], obstructed=r[2]), "layout_ok": r[0]}, "answers": [], "model": "m"}
    monkeypatch.setattr(facade, "streetview", sv)
    monkeypatch.setattr(facade, "analyse", an)
    return calls


def test_the_clearer_vantage_point_wins(monkeypatch):
    calls = _vantages(monkeypatch, {b"p1": (False, 0.8, 0.6), b"p2": (True, 0.7, 0.2)})        # p1 is hidden by trees, p2 is not
    res = asyncio.run(facade.fetch(None, GEO))
    assert res["pano"]["id"] == "p2" and res["camera"]["heading"] == 80.0 and res["answer"]["layout_ok"]
    assert [(v["pano"], v["chosen"]) for v in res["vantages"]] == [("p1", False), ("p2", True)]
    at, skip = calls[1]                                                                        # 20 m along the street, across the line of sight (heading 90 = looking east)
    assert skip == ("p1",) and abs(at[1] - 11.6) < 1e-9 and abs((at[0] - 48.1) * 110540) == pytest.approx(facade.OFFSET_M, abs=0.01)
    calls = _vantages(monkeypatch, {b"p1": (True, 0.9, 0.1), b"p2": (True, 0.6, 0.1)})
    assert asyncio.run(facade.fetch(None, GEO))["pano"]["id"] == "p1"                          # both fine: the more confident one


def test_one_vantage_point_is_enough_and_none_gives_no_value(monkeypatch):
    _vantages(monkeypatch, {b"p1": (True, 0.8, 0.1)}, second_ok=False)                         # nothing else nearby: first one stands
    res = asyncio.run(facade.fetch(None, GEO))
    assert res["pano"]["id"] == "p1" and len(res["vantages"]) == 1
    _vantages(monkeypatch, {b"p1": NoData("covered"), b"p2": (True, 0.7, 0.2)})                # first view unreadable: the second one is used
    assert asyncio.run(facade.fetch(None, GEO))["pano"]["id"] == "p2"
    _vantages(monkeypatch, {b"p1": NoData("covered"), b"p2": NoData("covered")})
    with pytest.raises(NoData, match="covered"):
        asyncio.run(facade.fetch(None, GEO))


def test_street_view_skips_the_pano_it_already_has(monkeypatch):
    monkeypatch.setenv("GOOGLE_MAPS_API_KEY", "k")
    with pytest.raises(NoData, match="Same"):
        asyncio.run(facade.streetview(FakeSV(), GEO, at=(48.1, 11.6001), skip={"pid"}))
    sv = FakeSV()
    asyncio.run(facade.streetview(sv, GEO, at=(48.1, 11.6001)))
    assert sv.calls[0]["location"] == "48.1,11.6001"                                           # the metadata lookup used the offset point


# ---------- two views combined: gaps are filled, disagreements on checklist facts become unknown ----------
def _ans(**over):
    return facade.merge([look(**over)] * 2)


def test_the_other_view_fills_gaps_but_never_the_layout():
    best = _ans(confidence=0.7, wall={**LOOK["wall"], "color": None}, shutters={"present": None, "color": None})          # trees hid the wall colour and the shutters
    other = _ans(confidence=0.6, wall={**LOOK["wall"], "color": "#c8c0b0"}, shutters={"present": True, "color": "#334455"},
                 rows=[{"windows": [{"x": 0.6, "w": 0.1, "h": 1.4, "kind": "window"}]}] * 2, door={"x": 0.1, "w": 0.12, "color": "#000000"})
    out = facade.combine(best, [other])
    assert out["wall"]["color"] == "#c8c0b0" and out["shutters"] == {"present": True, "color": "#334455"} and "wall.color" in out["filled"]
    assert out["rows"] == best["rows"] and out["door"] == best["door"] and out["layout_ok"] == best["layout_ok"]            # positions belong to the camera that saw them
    assert best["wall"]["color"] is None                                                                                  # the input is not changed


def test_disagreement_on_checklist_facts_becomes_unknown_and_unsure_views_are_ignored():
    best = _ans(roof={**LOOK["roof"], "covering": "clay_tile", "pv": False}, storeys=2, trim_color="#ffffff")
    other = _ans(roof={**LOOK["roof"], "covering": "slate", "pv": True}, storeys=3, trim_color="#111111")
    out = facade.combine(best, [other])
    assert out["roof"]["covering"] is None and out["roof"]["pv"] is None and out["storeys"] is None   # two readings, no suggestion
    assert out["trim_color"] == "#ffffff"                                                             # a colour that differs only means different light: the clearer view stands
    weak = _ans(confidence=0.2, roof={**LOOK["roof"], "covering": "slate"}, storeys=3)
    assert facade.combine(best, [weak])["storeys"] == 2 and facade.combine(best, [weak])["filled"] == []   # below MIN_CONF the other view says nothing


# ---------- other sides of the house (corner houses): only with a free line of sight and a different direction ----------
def _square(lat, lng, half_m):
    ky, kx = 110540, 111320 * math.cos(math.radians(48.1))
    return [[[lng + dx / kx, lat + dy / ky] for dx, dy in ((-half_m, -half_m), (half_m, -half_m), (half_m, half_m), (-half_m, half_m), (-half_m, -half_m))]]


def _viz(neighbours=()):
    return {"target": _square(48.1, 11.6, 6), "neighbours": list(neighbours)}


def test_a_building_in_the_line_of_sight_blocks_the_pano():
    ky, kx = 110540, 111320 * math.cos(math.radians(48.1))
    east = {"lat": 48.1, "lng": 11.6 + 25 / kx}
    shed = _square(48.1, 11.6 + 15 / kx * 1, 3)                                    # 15 m east of the house, between it and the pano
    assert facade._blocked(east, GEO, _viz([shed])) and not facade._blocked(east, GEO, _viz())
    assert not facade._blocked({"lat": 48.1 + 25 / ky, "lng": 11.6}, GEO, _viz([shed]))      # a pano to the north does not look through it


def test_other_sides_need_a_free_line_and_a_new_direction(monkeypatch):
    ky, kx = 110540, 111320 * math.cos(math.radians(48.1))

    async def sv(client, geo, at=None, skip=(), radius=None, veto=None):          # a pano right at each probe point, as real Street View would give
        loc = {"lat": at[0], "lng": at[1]}
        cam = facade._plan(geo, loc)
        if veto and (why := veto(loc, cam)):
            raise NoData(why)
        return [b"img"], {**loc, **cam}, {"id": f"p{round(at[0] * 1e5)}_{round(at[1] * 1e5)}"}
    monkeypatch.setattr(facade, "streetview", sv)
    first = ([b"f"], {"lat": 48.1, "lng": 11.6 - 20 / kx, "heading": 90.0, "dist": 20, "fov": 50}, {"id": "p0"})          # the street is west of the house, looking east
    heads = lambda out: sorted(round(c["heading"]) for _, c, _ in out)  # noqa: E731
    assert asyncio.run(facade._sides(None, GEO, [first], None)) == []                                                    # no footprints: no way to check the line of sight
    assert heads(asyncio.run(facade._sides(None, GEO, [first], _viz()))) == [0, 180, 270]                                 # north, east and south found
    shed = _square(48.1, 11.6 + 15 / kx, 3)
    assert heads(asyncio.run(facade._sides(None, GEO, [first], _viz([shed])))) == [0, 180]                                # the pano east of the house sees the shed: refused
    wall = _square(48.1 + 15 / ky, 11.6, 3)
    assert heads(asyncio.run(facade._sides(None, GEO, [first], _viz([shed, wall])))) == [0]                               # and north: only the south one is left (facing north)


def test_fetch_returns_only_other_sides_with_a_confident_layout(monkeypatch):
    _vantages(monkeypatch, {b"p1": (True, 0.8, 0.1), b"p2": (False, 0.5, 0.5), b"s1": (True, 0.7, 0.1), b"s2": (False, 0.3, 0.8)})
    side = lambda tag, h: ([tag], {"lat": 48.1, "lng": 11.6, "heading": h, "dist": 20, "fov": 50}, {"id": tag.decode()})

    async def fake_sides(client, geo, looks, viz):
        return [side(b"s1", 180.0), side(b"s2", 0.0)]
    monkeypatch.setattr(facade, "_sides", fake_sides)

    async def fake_buildings(client, geo, *, import_missing):
        assert not import_missing
        return {"viz": _viz()}
    monkeypatch.setattr(facade.buildings, "fetch", fake_buildings)
    res = asyncio.run(facade.fetch(None, GEO))
    assert [(s["pano"]["id"], s["camera"]["heading"], s["answer"]["layout_ok"]) for s in res["sides"]] == [("s1", 180.0, True)]
    assert res["pano"]["id"] == "p1"                                                          # the street side is untouched by the other sides


@pytest.mark.parametrize("primary", [NoData("covered"), (False, 0.8, 0.6)])
def test_side_rescues_failed_or_obstructed_primary_analyses(monkeypatch, primary):
    _vantages(monkeypatch, {b"p1": primary, b"p2": primary, b"s1": (True, 0.8, 0.1), b"s2": NoData("covered")})

    async def fake_sides(client, geo, looks, viz):
        return [([tag], {**looks[0][1], "heading": heading}, {"id": tag.decode(), "date": "2024-06"})
                for tag, heading in ((b"s1", 180.0), (b"s2", 270.0))]
    monkeypatch.setattr(facade, "_sides", fake_sides)
    res = asyncio.run(facade.fetch(None, GEO))
    assert res["pano"] == {"id": "s1", "date": "2024-06"}
    assert res["camera"]["heading"] == 180.0 and res["answer"]["layout_ok"]
    assert res["sides"] == []
    assert res["vantages"][-1] == {"pano": "s1", "date": "2024-06", "heading": 180.0, "confidence": 0.8,
                                    "obstructed": 0.1, "layout_ok": True, "chosen": True}
    assert len(res["vantages"]) == (1 if isinstance(primary, Exception) else 3)


def test_clearer_side_wins_and_retains_camera_bound_primary_layout(monkeypatch):
    _vantages(monkeypatch, {})
    answers = {
        b"p1": _ans(confidence=0.7, roof={**ROOF, "pv": False, "solar_thermal": False}, wall={**LOOK["wall"], "color": None}),
        b"p2": _ans(confidence=0.6, roof={**ROOF, "pv": False, "solar_thermal": False}),
        b"s1": _ans(confidence=0.9, roof={**ROOF, "pv": True, "solar_thermal": True},
                    rows=[{"windows": [{"x": 0.6, "w": 0.1}]}] * 2),
        b"s2": _ans(confidence=0.8, roof={**ROOF, "pv": False, "solar_thermal": False}),
    }

    async def analyse(client, imgs):
        return {"answer": answers[imgs[0]], "answers": [], "model": "m"}

    async def fake_sides(client, geo, looks, viz):
        return [([tag], {**looks[0][1], "heading": heading}, {"id": pano, "date": "2024-06"})
                for tag, heading, pano in ((b"s1", 180.0, "s1"), (b"s2", 270.0, "s2"),
                                          (b"s1", 180.0, "s1"), (b"s2", 280.0, "same-side"))]
    monkeypatch.setattr(facade, "analyse", analyse)
    monkeypatch.setattr(facade, "_sides", fake_sides)
    res = asyncio.run(facade.fetch(None, GEO))
    assert res["pano"]["id"] == "s1" and res["camera"]["heading"] == 180.0
    assert res["answer"]["rows"] == answers[b"s1"]["rows"]
    assert res["answer"]["roof"]["pv"] is True and res["answer"]["roof"]["solar_thermal"] is True
    assert [(s["pano"]["id"], s["camera"]["heading"]) for s in res["sides"]] == [("p1", 90.0), ("s2", 270.0)]
    primary = res["sides"][0]["answer"]
    assert primary["rows"] == answers[b"p1"]["rows"] and primary["door"] == answers[b"p1"]["door"]
    assert primary["wall"]["color"] == LOOK["wall"]["color"] and "wall.color" in primary["filled"]
    assert primary["roof"]["pv"] is False and primary["roof"]["solar_thermal"] is False
    assert answers[b"p1"]["wall"]["color"] is None                         # combining never mutates the camera's original reading
    assert [(v["pano"], v["heading"], v["date"]) for v in res["vantages"][:4]] == [
        ("p1", 90.0, None), ("p2", 80.0, None), ("s1", 180.0, "2024-06"), ("s2", 270.0, "2024-06")]
    assert {v["pano"] for v in res["vantages"] if v["chosen"]} == {"s1"}


# ---------- a clear photo whose two reads disagree on the windows: a third read decides, two of three must agree ----------
def _two_rows(x):
    return [{"windows": [{"x": x, "w": 0.1, "h": 1.4, "kind": "window"}]}, {"windows": [{"x": x, "w": 0.1, "h": 1.2, "kind": "window"}]}]


def _analyse_with(monkeypatch, reads):
    queue = list(reads)
    calls = []

    async def ask(client, content, model=None, effort=None):
        calls.append(1)
        return queue.pop(0)
    monkeypatch.setattr(facade, "ask_json", ask)
    monkeypatch.setattr(facade.config, "openai_model", lambda: "m")
    return asyncio.run(facade.analyse(None, [b"\xff\xd8\xff"])), calls


def test_third_read_rescues_a_layout_when_two_of_three_agree(monkeypatch):
    res, calls = _analyse_with(monkeypatch, [look(rows=_two_rows(0.2)), look(rows=_two_rows(0.8)), look(rows=_two_rows(0.22))])    # the first two place the windows far apart
    assert len(calls) == 3 and res["answer"]["layout_ok"] and res["answer"]["layout_votes"] == "2 of 3"
    assert res["answer"]["rows"][0][0]["x"] == pytest.approx(0.21, abs=0.01) and len(res["answers"]) == 3
    res, calls = _analyse_with(monkeypatch, [look(rows=_two_rows(0.2)), look(rows=_two_rows(0.5)), look(rows=_two_rows(0.8))])     # all three differ: no layout, never a guess
    assert len(calls) == 3 and not res["answer"]["layout_ok"] and res["answer"]["rows"] is None
    res, calls = _analyse_with(monkeypatch, [look(rows=_two_rows(0.2))] * 2)                                                       # the reads agree: no third read
    assert len(calls) == 2 and res["answer"]["layout_ok"]
    res, calls = _analyse_with(monkeypatch, [look(obstructed=0.6, rows=_two_rows(0.2)), look(obstructed=0.6, rows=_two_rows(0.8))])  # a hidden facade is not worth a third read
    assert len(calls) == 2 and not res["answer"]["layout_ok"]
