"""Offline provider scenarios through the Maps dossier and Reonic checklist bridge."""

import asyncio
import json
from inspect import unwrap

import httpx
import pytest
from conftest import DEMO, ROOT, assert_valid, by_id
from shapely.geometry import box, mapping
from shapely.strtree import STRtree

from copilot.agents.base import VisitContext
from copilot.checklist import flatten, load_checklist, part_filled
from copilot.crosscheck import merge
from copilot.review import confidence_gate
from copilot.schema import Evidence, Flag, ItemResult
from maps_agent import (
    buildings,
    contract,
    dossier,
    geocode,
    import_lod2,
    lod2_3d,
    model3d,
    solar,
    vision,
)

ADDRESS = "Testweg 1, 80331 München"
LAT, LNG = 48.14, 11.58
METRES_PER_LNG, METRES_PER_LAT = 74300, 110540
TYPE, INFO, GAP, OWNER = "95a7efc3", "c492d8da", "a2aa5384", "f2e029d6"
PITCH, TILE, PV, THERMAL = "faf31360", "d9a11fbf", "0c08e347", "1de0a7b5"
PV_DETAILS, THERMAL_PHOTOS = "f730f804", "4a8e978c"


def footprint(east=0, width=10, **properties):
    # Synthetic squares, with centres and dimensions in approximate local metres.
    half = width / 2
    polygon = box(
        LNG + (east - half) / METRES_PER_LNG,
        LAT - half / METRES_PER_LAT,
        LNG + (east + half) / METRES_PER_LNG,
        LAT + half / METRES_PER_LAT,
    )
    return polygon, {
        "function": "Residential house",
        "floors": 2,
        "height_m": 9,
        "eave_m": 6,
        "roof_form": "Gable roof",
        **properties,
    }


def solar_roof(roof, *, quality="HIGH", pitch=35, detection=None):
    polygon, _ = roof
    w, s, e, n = polygon.bounds
    area = polygon.area * METRES_PER_LNG * METRES_PER_LAT
    segment = {"pitchDegrees": pitch, "azimuthDegrees": 180, "stats": {"areaMeters2": round(area)}}
    raw = {
        "imageryQuality": quality,
        "imageryDate": {"year": 2024, "month": 6},
        "boundingBox": {"sw": {"latitude": s, "longitude": w}, "ne": {"latitude": n, "longitude": e}},
        "solarPotential": {
            "roofSegmentStats": [segment],
            "wholeRoofStats": {"groundAreaMeters2": area},
        },
    }
    if detection is not None:
        raw["detectedArrays"] = {"detectionStatus": f"DETECTION_STATUS_{detection}"}
    return raw


def aerial(image, thermal, pv, *, visible=True):
    return {
        "model": "fixture",
        "image": image,
        "answer": {
            "roof_visible": visible,
            "solar_thermal": thermal,
            "solar_thermal_confidence": 0.9,
            "pv_visible": pv,
            "pv_confidence": 0.9,
        },
    }


def returning(value):
    async def fetch(client, query):
        return value

    return fetch


@pytest.fixture
def geocode_raw():
    raw = dossier.fixture(DEMO[0], "geocode")  # Reuse Google's component schema, not the demo building.
    raw["formatted_address"] = ADDRESS
    raw["geometry"] = {"location": {"lat": LAT, "lng": LNG}, "location_type": "ROOFTOP"}
    return raw


@pytest.fixture
def build(env, monkeypatch, geocode_raw):
    monkeypatch.setenv("MAPS_MOCK", "0")  # Production orchestration with only provider I/O replaced.
    monkeypatch.setenv("MAPS_STREETVIEW", "0")
    checklist_map = json.loads((ROOT / "checklist_map.json").read_text(encoding="utf-8"))
    monkeypatch.setattr(contract, "_map", lambda: checklist_map)

    async def no_network(client, request, **kwargs):
        pytest.fail(f"Unexpected network call to {request.url.host}")

    monkeypatch.setattr(httpx.AsyncClient, "send", no_network)
    monkeypatch.setattr(geocode, "fetch", returning(geocode_raw))
    monkeypatch.setattr(dossier.MODULES["grid_operator"], "ITEMS", ())
    for provider in (*dossier.MODULES.values(), model3d, lod2_3d):
        if provider is not buildings:
            monkeypatch.setattr(provider, "fetch", returning(None))

    def run(*scene, address=ADDRESS, solar_raw=None, vision_raw=None, vision_fetch=None):
        if scene:
            polygons = [polygon for polygon, _ in scene]
            features = [{"properties": properties} for _, properties in scene]
            monkeypatch.setattr(buildings, "_index", lambda *_: (features, polygons, STRtree(polygons)))
        monkeypatch.setattr(solar, "fetch", returning(solar_raw))
        monkeypatch.setattr(vision, "fetch", vision_fetch or returning(vision_raw))
        return asyncio.run(dossier.build_dossier(address))

    return run


def answers(result):
    assert_valid(result["items"])
    return {a["item_id"][:8]: a for a in result["items"]}


@pytest.fixture
def checklist_bridge(monkeypatch):
    from copilot.agents.site_geo import agent

    checklist = flatten(load_checklist(ROOT / "data" / "checklist.example.en.json"))

    def convert(result):
        monkeypatch.setattr(agent, "fetch_dossier_sync", lambda address: result)
        # Test the agent body without sending Langfuse telemetry on developer machines.
        out = unwrap(agent.run)(VisitContext(checklist_items=checklist, address=result["address"]))
        return {a.item_id: a for a in out.items}

    return {i.id: i for i in checklist}, convert


def test_isolated_small_house_fills_real_checklist_options(build, checklist_bridge):
    house = footprint()
    result = build(house, solar_raw=solar_roof(house))
    items = answers(result)
    assert result["geo"]["precise"] and result["raw"]["buildings"]["match"] == "solar_box"
    assert items[OWNER]["status"] == "needs_human" and items[OWNER]["value"] is None

    checklist, convert = checklist_bridge
    converted = convert(result)
    for short, label in ((TYPE, "Single-family house"), (GAP, "Detached (> 50 m)")):
        answer = items[short]
        cid = answer["item_id"]
        item = converted[cid]
        assert answer["status"] == item.status == "filled" and item.value == label
        assert part_filled(item.value, checklist[cid], answer["value"]["partId"])
        assert item.evidence and all(e.type == "geo" and e.source_agent == "site_geo" for e in item.evidence)
    assert converted[items[PITCH]["item_id"]].value == "35° (South)"
    assert contract.fid(PV) not in converted  # No detector coverage is not a negative answer.


def test_live_lookup_imports_missing_building_tiles_and_reuses_them(build, checklist_bridge, monkeypatch, tmp_path):
    monkeypatch.setenv("BUILDINGS_DIR", str(tmp_path / "buildings"))
    monkeypatch.setenv("LOD3D_DIR", str(tmp_path / "lod2_3d"))
    house = footprint()
    target_x, target_y = import_lod2.tile_of(LAT, LNG)
    requested = []

    async def tile_response(client, request, **kwargs):
        assert request.url.host == "download1.bayernwolke.de"
        requested.append(request.url.path)
        return httpx.Response(200, request=request, text=request.url.path)

    def parse_tile(path, points):
        assert len(points) == 1
        feature = {"type": "Feature", "geometry": mapping(house[0]), "properties": house[1]}
        return ([feature] if path.read_text("utf-8").endswith(f"/{target_x}_{target_y}.gml") else []), []

    monkeypatch.setattr(httpx.AsyncClient, "send", tile_response)
    monkeypatch.setattr(import_lod2, "parse_tile", parse_tile)
    first = build(solar_raw=solar_roof(house))
    second = build(solar_raw=solar_roof(house))

    tiles = import_lod2.tiles_around(LAT, LNG, buildings.RADIUS_M)
    assert sorted(requested) == sorted(f"/a/lod2/citygml/{x}_{y}.gml" for x, y in tiles)
    assert first["items"] == second["items"]
    assert "buildings" not in first["raw"]["errors"]
    _, convert = checklist_bridge
    converted = convert(first)
    for short, label in ((TYPE, "Single-family house"), (GAP, "Detached (> 50 m)")):
        answer = converted[contract.fid(short)]
        assert answer.status == "filled" and answer.value == label
    assert converted[contract.fid(INFO)].status == "filled"


def test_maps_roof_pitch_correction_survives_rerun_until_new_evidence(build, checklist_bridge):
    house = footprint()
    checklist, convert = checklist_bridge
    pitch_id = contract.fid(PITCH)
    assert checklist[pitch_id].title == "Roof pitch"

    def merge_pitch(*candidates: ItemResult) -> tuple[ItemResult, list[Flag]]:
        flags: list[Flag] = []
        merged = merge(list(candidates), list(checklist.values()), flags)
        pitch = next(item for item in confidence_gate(list(merged.values())) if item.item_id == pitch_id)
        return pitch, flags

    maps_pitch = convert(build(house, solar_raw=solar_roof(house)))[pitch_id]
    assert maps_pitch.value == "35° (South)"
    assert maps_pitch.evidence and all(e.type == "geo" for e in maps_pitch.evidence)

    # Maps supplies geo quotes, not file/segment refs. A corroborating transcript
    # gives the correction an acknowledged ref that production merge can compare.
    heard = Evidence(type="transcript", segment=0, quote="The south roof is 35 degrees.", source_agent="voice")
    voice_pitch = ItemResult(
        item_id=pitch_id, value=maps_pitch.value, status="filled", confidence=0.9,
        source_agent="voice", evidence=[heard],
    )
    estimate, _ = merge_pitch(maps_pitch, voice_pitch)
    assert (estimate.value, estimate.status, estimate.review_state) == ("35° (South)", "filled", "ai_estimate")
    assert estimate.evidence == [*maps_pitch.evidence, heard]
    correction = estimate.model_copy(update={
        "value": "30° (South)", "confidence": 1.0, "source_agent": "user",
        "review_state": "corrected_by_user", "acknowledged_evidence_refs": ["segment:0"],
    })

    rerun_maps = convert(build(house, solar_raw=solar_roof(house)))[pitch_id]
    assert rerun_maps.value == maps_pitch.value and rerun_maps.evidence == maps_pitch.evidence
    rerun, flags = merge_pitch(rerun_maps, voice_pitch, correction)
    assert rerun == correction and not flags

    new_measurement = heard.model_copy(update={"segment": 1, "quote": "I remeasured the south roof: 35 degrees."})
    new_voice_pitch = voice_pitch.model_copy(update={"evidence": [new_measurement]})
    conflict, flags = merge_pitch(rerun_maps, new_voice_pitch, rerun)
    assert (conflict.status, conflict.value, conflict.review_state) == ("conflict", None, None)
    assert new_measurement in conflict.evidence
    assert any(pitch_id in flag.item_ids and new_measurement in flag.evidence for flag in flags)


def test_dense_row_disagreement_does_not_autofill_roof_pitch(build, checklist_bridge):
    corner = footprint(roof_form="Flat roof")
    result = build(corner, footprint(east=10.1), solar_raw=solar_roof(corner))
    items = answers(result)
    assert result["raw"]["buildings"]["attached"]
    assert items[TYPE]["status"] == "needs_human"
    assert items[PITCH]["status"] == "conflict" and items[PITCH]["reason"] == "sources_disagree"
    assert any(
        e["ref"] == "lod2_by:roof_form" and e.get("supports") is False for e in items[PITCH]["evidence"]
    )
    _, convert = checklist_bridge
    pitch = convert(result).get(items[PITCH]["item_id"])
    assert pitch is None or (pitch.status != "filled" and pitch.value is None)
    property_type = convert(result)[items[TYPE]["item_id"]]
    assert property_type.status == "needs_human" and property_type.value is None
    assert "shares a wall" in property_type.note


@pytest.mark.xfail(
    strict=True,
    raises=AssertionError,
    reason="site_geo.run drops the low-confidence Solar/LoD2 conflict instead of surfacing it for review",
)
def test_solar_lod2_pitch_conflict_reaches_site_geo_checklist(build, checklist_bridge):
    house = footprint(roof_form="Flat roof")
    result = build(house, solar_raw=solar_roof(house))
    raw_pitch = answers(result)[PITCH]
    assert raw_pitch["status"] == "conflict" and raw_pitch["reason"] == "sources_disagree"

    _, convert = checklist_bridge
    pitch = convert(result).get(raw_pitch["item_id"])
    assert pitch is not None and pitch.status == "conflict" and pitch.value is None


@pytest.mark.xfail(
    strict=True,
    raises=AssertionError,
    reason="Solar retargets LoD2 to the adjacent roof, so equivalent area and form mask the address mismatch",
)
def test_dense_row_neighbor_roof_cannot_confirm_pitch(build):
    address_roof, neighbor = footprint(), footprint(east=10.1)
    result = build(address_roof, neighbor, solar_raw=solar_roof(neighbor))
    assert by_id(result["items"], contract.fid(PITCH))["status"] != "filled"


@pytest.mark.parametrize(
    "code,floors,width,form",
    [
        pytest.param("2020", 7, 24, "Flat roof", id="multistorey-office"),
        pytest.param("9998", 12, 10, "Tower roof", id="unknown-tower"),
        pytest.param("2052", 2, 40, "Flat roof", id="low-commercial"),
    ],
)
def test_geometry_without_residential_use_does_not_infer_housing(build, code, floors, width, form):
    target = footprint(
        width=width,
        function=f"Building (31001_{code})",
        floors=floors,
        height_m=floors * 3 + 3,
        eave_m=floors * 3,
        roof_form=form,
    )
    items = answers(build(target, solar_raw=solar_roof(target, pitch=3 if form == "Flat roof" else 35)))
    assert items[TYPE]["status"] == "needs_human" and items[TYPE]["value"] is None
    assert items[OWNER]["status"] == "missing" and items[OWNER]["value"] is None
    assert items[INFO]["status"] == "filled" and f"Storeys: {floors}" in items[INFO]["value"]["text"]


def test_countryside_barn_stays_separate_when_imagery_is_missing(build):
    barn = footprint(east=40, width=20, function="Building (31001_2721)", floors=1)
    result = build(footprint(), barn)
    items = answers(result)
    local = result["raw"]["buildings"]
    assert local["match"] == "contains" and local["building"]["parts"] == 1
    assert local["nearest_neighbour_m"] == pytest.approx(25, abs=0.2)
    assert items[INFO]["status"] == "needs_human" and "Storeys: 2" in items[INFO]["value"]["text"]
    assert {"solar", "vision", "grid_operator"} <= result["raw"]["errors"].keys()
    for key in (PITCH, PV, THERMAL):
        assert items[key]["status"] == "missing" and items[key]["value"] is None


def test_base_imagery_flat_roof_is_only_a_suggestion(build, checklist_bridge):
    target = footprint(roof_form="Flat roof")
    result = build(target, solar_raw=solar_roof(target, quality="BASE", pitch=3))
    items = answers(result)
    assert items[TILE]["status"] == "missing"  # BASE cannot justify deriving a tile type.
    assert items[PITCH]["status"] == "needs_human" and "imagery quality BASE" in items[PITCH]["note"]
    _, convert = checklist_bridge
    pitch = convert(result)[items[PITCH]["item_id"]]
    assert pitch.status == "needs_human" and pitch.value is None and "3°" in pitch.note


ABSENT = ("filled", "No", "not_applicable")
UNCONFIRMED_ABSENCE = ("needs_human", "No", None)
UNKNOWN = ("missing", None, None)
REVIEW_PRESENCE = ("needs_human", "Yes", "needs_human")


@pytest.mark.parametrize(
    "image,detector,expected",
    [
        pytest.param(
            aerial("solar_rgb", False, False), "NO_ARRAYS_DETECTED", (ABSENT, ABSENT), id="negatives"
        ),
        pytest.param(
            aerial("dop20", False, None),
            "NO_ARRAYS_DETECTED",
            (UNCONFIRMED_ABSENCE, UNCONFIRMED_ABSENCE),
            id="unconfirmed-negatives",
        ),
        pytest.param(aerial("solar_rgb", None, None), None, (UNKNOWN, UNKNOWN), id="unknown-is-not-no"),
        pytest.param(
            aerial("solar_rgb", True, True),
            "ARRAYS_DETECTED",
            (("filled", "Yes", "needs_human"), REVIEW_PRESENCE),
            id="distinct-positive-signals",
        ),
        pytest.param(
            aerial("solar_rgb", None, True),
            "NO_ARRAYS_DETECTED",
            (REVIEW_PRESENCE, UNKNOWN),
            id="pv-disagreement-not-thermal",
        ),
    ],
)
def test_existing_systems_drive_only_their_own_followups(build, image, detector, expected):
    house = footprint()
    items = answers(build(house, solar_raw=solar_roof(house, detection=detector), vision_raw=image))
    for (primary, followup), wanted in zip(((PV, PV_DETAILS), (THERMAL, THERMAL_PHOTOS)), expected):
        answer = items[primary]
        actual = (
            answer["status"],
            (answer["value"] or {}).get("text"),
            items.get(followup, {}).get("status"),
        )
        assert actual == wanted


@pytest.mark.xfail(
    strict=True,
    raises=AssertionError,
    reason="PV reconciliation counts a vision negative even when vision rejected the crop as unrecognisable",
)
def test_unrecognisable_roof_cannot_corroborate_pv_absence(build):
    house = footprint()
    result = build(
        house,
        solar_raw=solar_roof(house, detection="NO_ARRAYS_DETECTED"),
        vision_raw=aerial("solar_rgb", False, False, visible=False),
    )
    assert by_id(result["items"], contract.fid(PV))["status"] == "needs_human"


def test_vision_timeout_and_malformed_solar_segment_leave_other_items_usable(build, monkeypatch):
    async def hangs(client, geo):
        await asyncio.Future()  # Only the production timeout can finish this fetch.

    monkeypatch.setenv("MODULE_TIMEOUT_S", "0.02")
    house = footprint()
    raw = solar_roof(house)
    del raw["solarPotential"]["roofSegmentStats"][0]["azimuthDegrees"]
    result = build(house, solar_raw=raw, vision_fetch=hangs)
    items = answers(result)
    assert "timeout" in result["raw"]["errors"]["vision"] and items[THERMAL]["status"] == "missing"
    assert "evaluation failed" in result["raw"]["errors"]["solar"] and items[PITCH]["status"] == "missing"
    assert items[TYPE]["status"] == "filled"


@pytest.mark.xfail(
    strict=True,
    raises=AssertionError,
    reason="A Solar box missing its southwest corner raises outside provider isolation and aborts the dossier",
)
def test_malformed_solar_box_does_not_abort_dossier(build):
    house = footprint()
    raw = solar_roof(house)
    del raw["boundingBox"]["sw"]
    try:
        result = build(house, solar_raw=raw)
    except KeyError as exc:
        if exc.args != ("sw",):
            raise
        raise AssertionError("Expected a usable dossier without the malformed Solar box") from exc
    assert result["geo"] is not None
    assert by_id(result["items"], contract.fid(INFO))["value"] is not None


def test_partial_address_does_not_prefill_building_or_roof(build, geocode_raw):
    partial = "Testweg, 80331 München"
    geocode_raw["formatted_address"] = partial
    geocode_raw["address_components"] = [
        c for c in geocode_raw["address_components"] if "street_number" not in c["types"]
    ]
    geocode_raw["geometry"]["location_type"] = "GEOMETRIC_CENTER"
    house = footprint()
    result = build(house, address=partial, solar_raw=solar_roof(house))
    items = answers(result)
    assert result["geo"]["precise"] is False
    for key in (TYPE, INFO, GAP, PITCH):
        assert items[key]["status"] == "needs_human" and items[key]["confidence"] <= contract.LOW


def test_invalid_geocode_has_no_provider_results(build, geocode_raw):
    del geocode_raw["geometry"]["location"]["lng"]
    house = footprint()
    result = build(house, solar_raw=solar_roof(house))
    assert result["geo"] is None and set(result["raw"]["errors"]) == {"geocode"}
    assert all(a["status"] == "missing" and a["value"] is None for a in answers(result).values())


def test_site_geo_ignores_whitespace_address(monkeypatch):
    from copilot.agents.site_geo import agent

    monkeypatch.setattr(agent, "fetch_dossier_sync", lambda _: pytest.fail("Blank address reached dossier"))
    output = unwrap(agent.run)(VisitContext(checklist_items=[], address=" \t "))
    assert not output.items and not output.flags
