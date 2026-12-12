"""Local building index -> property type (95a7efc3), storeys/height (c492d8da), neighbour distance (a2aa5384),
ownership (f2e029d6), scaffolding (bd6aa2b7).

Index = data/buildings/<x>_<y>.geojson (WGS84, one polygon per building) from LoD2-BY, created by the importer
(python -m maps_agent.import_lod2 "address"). Properties: function, roof_form, floors, height_m, eave_m.
For precise Bavarian addresses, missing tiles are imported during the first live lookup.
"""
import asyncio
import glob
import json
import math
import re
from functools import lru_cache
from pathlib import Path

from shapely.geometry import Point, box, shape
from shapely.ops import transform, unary_union
from shapely.strtree import STRtree

from . import config
from .contract import GOOD, HIGH, LOW, MEDIUM, NoData, derived, freetext, item, maps, missing, radio, radio_opt, settle

ITEMS = ("95a7efc3", "c492d8da", "a2aa5384", "f2e029d6", "bd6aa2b7", "ba7ef50f", "aaa8f15f", "b3d365c5")
LICENSE = "Building data: © Bayerische Vermessungsverwaltung (LDBV), LoD2-BY (footprint, height, roof form), CC BY 4.0"
RADIUS_M = 100       # search radius for neighbours
NEAREST_MAX_M = 25   # geocoded point outside every footprint: nearest footprint only up to here
MFH_MIN_EAVE_M = 9  # LoD2 storey counts include mansard/attic levels; 3+ full storeys need about 9 m to the eaves
ATTACHED_M = 0.3     # distance below this = shared wall (semi-detached/terraced)


class MissingTiles(NoData):
    def __init__(self, tiles, address):
        self.tiles = tiles
        names = ", ".join(f"{x}_{y}" for x, y in tiles)
        super().__init__(f'Building index: LoD2 tiles {names} missing. Import: python -m maps_agent.import_lod2 "{address}"')


@lru_cache
def _load(files):
    feats = []
    for f in files:
        with open(f, encoding="utf-8") as fh:
            feats += json.load(fh)["features"]
    if not feats:
        raise NoData("Building index is empty")
    geoms = [shape(x["geometry"]) for x in feats]
    return feats, geoms, STRtree(geoms)


def _index(directory, geo=None):
    """Load the tiles around the address, or the whole index for a local query without an address."""
    if geo is not None:
        from .import_lod2 import tiles_around

        paths = {(x, y): Path(directory) / f"{x}_{y}.geojson" for x, y in tiles_around(geo.lat, geo.lng, RADIUS_M)}
        missing = [tile for tile, path in paths.items() if not path.is_file()]
        if missing:
            raise MissingTiles(missing, geo.formatted)
        return _load(tuple(paths.values()))
    files = tuple(sorted(glob.glob(f"{directory}/*.geojson")))
    if not files:
        raise NoData("Building index missing: no *.geojson in the index folder (BUILDINGS_DIR, default data/buildings)")
    return _load(files)


async def fetch(client, geo, *, import_missing=True):
    if not geo.in_bavaria:
        raise NoData("Address is not in Bavaria (LoD2-BY covers Bavaria only)")
    directory = config.buildings_dir()
    try:
        feats, geoms, tree = _index(directory, geo)
    except MissingTiles as missing:
        if not import_missing or client is None or not geo.precise or not geo.number:
            raise
        from .import_lod2 import import_tile

        results = await asyncio.gather(*(
            import_tile(x, y, directory, client, [(geo.lat, geo.lng)]) for x, y in missing.tiles
        ), return_exceptions=True)
        for result in results:
            if isinstance(result, BaseException):
                raise result
        feats, geoms, tree = _index(directory, geo)
    return query(feats, geoms, tree, geo.lat, geo.lng, geo.hint)


def _partner(props):
    """Can the neighbouring building be the other half of a semi-detached/terraced house? Garages, commercial buildings and sheds cannot."""
    fn = (props.get("function") or "").lower()
    return "resident" in fn or "wohn" in fn or "9998" in fn or not fn


def _rings(g, kx, ky, lat, lng):
    """Exterior rings of a (multi)polygon back in WGS84 [[lng, lat], ...] for the map."""
    polys = g.geoms if hasattr(g, "geoms") else [g]
    return [[[round(x / kx + lng, 6), round(y / ky + lat, 6)] for x, y in p.exterior.coords] for p in polys]


EDGE_MARGIN_M = 0.75  # LoD2 footprints come from the cadastre, accurate to about 0.3 m; double that as margin to a bucket edge
ROOMY_SIDE_M = 4  # free depth that counts as room for scaffolding plus a working strip
SIDE_REACH_M = 15  # free depth is measured up to this distance from each side of the building's bounding box


def side_clearance(target, others):
    """Free depth in metres to the nearest other building, per compass side, measured straight out from the target's bounding box
    (SIDE_REACH_M = open). The plot boundary is not known, so this is the space between buildings, not the free garden."""
    x0, y0, x1, y1 = target.bounds
    corridors = {"north": (box(x0, y1, x1, y1 + SIDE_REACH_M), lambda b: b[1] - y1), "south": (box(x0, y0 - SIDE_REACH_M, x1, y0), lambda b: y0 - b[3]),
                 "east": (box(x1, y0, x1 + SIDE_REACH_M, y1), lambda b: b[0] - x1), "west": (box(x0 - SIDE_REACH_M, y0, x0, y1), lambda b: x0 - b[2])}
    out = {}
    for name, (corridor, depth) in corridors.items():
        hits = [depth(g.intersection(corridor).bounds) for g in others if g.intersects(corridor)]
        out[name] = round(max(0.0, min(hits)), 1) if hits else SIDE_REACH_M
    return out


def query(feats, geoms, tree, lat, lng, hint=None):
    """Target building + distance to the nearest neighbour in metres (local projection, error << 1 dm).

    hint = (south, west, north, east) of the roof from the Solar API: then the footprint with the largest overlap counts,
    wherever the geocoded point lies. Without hint: the footprint containing the point, otherwise the nearest one.
    """
    kx, ky = 111320 * math.cos(math.radians(lat)), 110540
    proj = lambda g: transform(lambda x, y, z=None: ((x - lng) * kx, (y - lat) * ky), g)  # noqa: E731
    cand = tree.query(box(lng - RADIUS_M / kx, lat - RADIUS_M / ky, lng + RADIUS_M / kx, lat + RADIUS_M / ky))
    polys = {int(i): proj(geoms[i]) for i in cand}
    pt = Point(0, 0)
    t = None
    if hint:
        hb = box((hint[1] - lng) * kx, (hint[0] - lat) * ky, (hint[3] - lng) * kx, (hint[2] - lat) * ky)
        ov = sorted(((p.intersection(hb).area, i) for i, p in polys.items() if p.intersects(hb)), reverse=True)
        if ov and ov[0][0] >= 0.3 * min(hb.area, polys[ov[0][1]].area):
            t, match, off = ov[0][1], "solar_box", round(polys[ov[0][1]].distance(pt), 1)
    if t is None:
        inside = [i for i, p in polys.items() if p.contains(pt)]
        if inside:
            t, match, off = min(inside, key=lambda i: polys[i].area), "contains", 0.0
        else:
            near = sorted((p.distance(pt), i) for i, p in polys.items() if p.distance(pt) <= NEAREST_MAX_M)
            if not near:
                return None
            (off, t), match = near[0], "nearest"
    members = {t}  # LoD2 splits complexes into part polygons: everything under the Solar roof belongs to the same building
    if match == "solar_box":
        members |= {i for i, p in polys.items() if p.area and p.intersection(hb).area >= 0.5 * p.area}
    target = unary_union([polys[i] for i in members])
    main = max(members, key=lambda i: polys[i].area)
    others = [(target.distance(p), i) for i, p in polys.items()
              if i not in members and target.intersection(p).area < 0.5 * min(target.area, p.area)]  # ignore duplicate footprints
    nn = min(others)[0] if others else None
    props = feats[main].get("properties", {})
    from shapely.ops import nearest_points
    near_line = None
    if others:
        a_, b_ = nearest_points(target, polys[min(others)[1]])
        near_line = [[round(a_.x / kx + lng, 6), round(a_.y / ky + lat, 6)], [round(b_.x / kx + lng, 6), round(b_.y / ky + lat, 6)]]
    viz = {"target": _rings(target, kx, ky, lat, lng), "nearest": near_line,
           "neighbours": [_rings(polys[i], kx, ky, lat, lng) for _, i in sorted(others)[:120]]}
    return {
        "match": match, "match_offset_m": round(off, 1),
        "building": {**{k: props.get(k) for k in ("function", "roof_form", "floors", "height_m", "eave_m")},
                     "footprint_m2": round(target.area, 1), "parts": len(members)},
        "nearest_neighbour_m": None if nn is None else round(nn, 1),  # None = none within the radius
        "attached": any(d <= ATTACHED_M and _partner(feats[i].get("properties", {})) for d, i in others),
        "radius_m": RADIUS_M, "viz": viz,
        "sides": side_clearance(target, [polys[i] for _, i in others]),
    }


def bucket(d):
    return ("gt50" if d is None else "lt5" if d < 5 else "5-10" if d < 10 else "10-20" if d < 20
            else "20-50" if d < 50 else "gt50")  # None = no neighbour within the radius


ALKIS = json.loads((Path(__file__).with_name("alkis_functions.json")).read_text("utf-8"))["codes"]
_NAMED = {"residential building": "1000", "residential house": "1010", "residential home": "1020"}  # labels the importer writes


def function_info(fn):
    """LoD2 function text -> (ALKIS code | None, readable label, kind). kind: res, home, mixed, garage, barn, unknown, nonres."""
    m = re.search(r"31001_(\d{4})", fn or "")
    code = m.group(1) if m else _NAMED.get((fn or "").lower())
    if not code:
        return None, fn or "unknown", "unknown"
    label = f"{ALKIS.get(code, 'Building')} (ALKIS {code})"
    c = int(code)
    kind = ("res" if code in ("1000", "1010") or 1210 <= c <= 1223 or code in ("1311", "1312") else
            "home" if 1020 <= c <= 1025 else
            "mixed" if 1100 <= c <= 1131 or code in ("2310", "2320", "3100") else
            "garage" if code == "2463" else
            "barn" if code in ("2720", "2721", "2724", "2726", "2727", "2729") else
            "unknown" if code == "9998" else "nonres")
    return code, label, kind


def _ptype(b, attached):
    fn, fl = b.get("function") or "", b.get("floors")
    _, label, kind = function_info(fn)
    if kind == "garage":
        return "garage", None, f"LoD2 building function: {label}"
    if kind == "barn":
        return "barn", None, f"LoD2 building function: {label}; a barn or farm building"
    if kind == "nonres":
        return None, None, f"Building function per LoD2: {label}, not a residential building"
    if kind in ("mixed", "home"):
        return "mfh", None, f"LoD2 building function: {label}; housing with several units is likely, but an apartment is also possible"
    if attached and fl is not None and fl >= 3 and kind == "unknown":
        return None, None, f"Building function per LoD2: {label}; {fl} storeys in a closed row, could be flats, offices or public use"
    if attached and fl is not None and fl >= 4:  # a tall residential block is multi-family, attached or not
        return "mfh", None, f"{label} with {fl} storeys in a closed row: multi-family"
    if attached and (b.get("eave_m") or 0) >= MFH_MIN_EAVE_M:  # 9 m+ to the eaves is a town house block, not a semi-detached house
        return "mfh", None, f"{label} in a closed row with {b['eave_m']:g} m to the eaves: an apartment building is more likely than a semi-detached house"
    if attached:
        return "semi", None, "Building shares a wall with a neighbouring building; a terraced house is also possible, but there is no option for it"
    if kind == "unknown":
        return None, None, f"Building function per LoD2: {label}, residential use not confirmed"
    if fl is None:
        return None, None, "Residential building, but LoD2 has no storey count: single- vs multi-family cannot be told apart"
    return ("efh" if fl <= 2 else "mfh"), None, f"Residential building with {fl} storeys; rule of thumb up to 2 = single-family, 3 or more = multi-family (suggestion only)"


def to_items(raw, geo):
    b, nn = raw["building"], raw["nearest_neighbour_m"]
    fuzzy = raw["match"] == "nearest"  # geocoded point was not inside a footprint and Solar confirms nothing: maybe the neighbouring house
    geom_conf = LOW if fuzzy else HIGH
    where = f"Footprint {raw['match_offset_m']} m from the geocoded point, possibly the wrong building. " if fuzzy else ""
    ev = [maps("hu_by:footprint", f"{b['footprint_m2']} m²")]

    key, reason, why = _ptype(b, raw["attached"])
    key_ptype = key
    value, label = (radio("95a7efc3", key) if key in ("efh", "mfh", "semi") else radio_opt("95a7efc3", key.capitalize())) if key else (None, None)
    hint = f"Suggestion {label}" + ("" if value else " (partId missing in checklist_map.json)") + ". " if key else ""
    fn, fl, fp = b.get("function") or "", b.get("floors"), b["footprint_m2"]
    clear_res = function_info(fn)[0] in ("1000", "1010")  # LoD2 names a plain residential function (not mixed/unspecified)
    sure = not fuzzy and clear_res and ((key == "efh" and fl is not None and fl <= 2 and fp <= 300 and not raw["attached"])
                                        or (key == "mfh" and fl is not None and fl >= 4 and (b.get("eave_m") or 0) >= MFH_MIN_EAVE_M))
    ptype = settle("95a7efc3", value, "filled" if sure else "needs_human", GOOD if sure else (LOW if key else None),
                   ev + [maps("lod2_by:function", b.get("function")), derived("property_type_v1")],
                   (f"{where}{label}: LoD2 residential building, {fl} storeys, footprint {fp:g} m², "
                    f"{'detached' if not raw['attached'] else 'multi-storey block'}, same building as the Solar roof." if sure else f"{where}{hint}{why}."),
                   reason) if key else item("95a7efc3", None, "needs_human", None, ev + [maps("lod2_by:function", b.get("function")), derived("property_type_v1")], f"{where}{why}.", reason)

    facts = [("Building function", function_info(b.get("function"))[1]), ("Storeys", b.get("floors")),
             ("Building height", None if b.get("height_m") is None else f"{b['height_m']:g} m"),
             ("Eaves height", None if b.get("eave_m") is None else f"{b['eave_m']:g} m"),
             ("Roof form", b.get("roof_form")), ("Footprint", f"{b['footprint_m2']:g} m²")]
    solid = not fuzzy and raw["match"] == "solar_box" and b.get("floors") is not None and b.get("height_m") is not None
    info = settle("c492d8da", freetext("\n".join(f"- {k}: {v if v is not None else 'not in LoD2'}" for k, v in facts)),
                  "filled" if solid else "needs_human", GOOD if solid else (LOW if fuzzy else MEDIUM), ev + [maps("lod2_by:floors"), maps("lod2_by:height_m")],
                  f"{where}Measured building geometry from LoD2-BY (height usually accurate to 20-30 cm), same building as the Solar roof. "
                  + ("" if solid else "Building identity or storey/height data not confirmed, please check. ") + "Year of construction is not in the data.")

    key = bucket(nn)
    value, label = radio("a2aa5384", key)
    dist = "no neighbouring building within %d m" % raw["radius_m"] if nn is None else f"{nn:g} m"
    edges = (5, 10, 20, 50)
    clear = nn is None or min(abs(nn - e) for e in edges) >= EDGE_MARGIN_M  # near a bucket edge a human decides
    sure = not fuzzy and raw["match"] == "solar_box" and clear
    gap = settle("a2aa5384", value, "filled" if sure else "needs_human", GOOD if sure else (LOW if fuzzy else MEDIUM),
                 [maps("hu_by:nearest_neighbour_m", dist), derived("distance_bucket_v1")],
                 f"{where}Distance between building and neighbouring building (footprints, measured): {dist}, bucket {label}."
                 + ("" if sure else " Close to a bucket edge or building identity not confirmed, please check.")
                 + " The distance at the heat pump position may differ; an on-site measurement overrides the pre-fill.")
    return [ptype, info, gap, _ownership(key_ptype, where), _scaffold(b, nn, where, fuzzy, raw), _outdoor(raw, nn, where, fuzzy)] + _site_plans(raw.get("sides"), where, fuzzy)


def _outdoor(raw, nn, where, fuzzy):
    """Measured facts for the heat pump outdoor planning notes (ba7ef50f): free depth per side, nearest neighbour, shared wall."""
    sides = raw.get("sides")
    if not sides:
        return missing("ba7ef50f", "No free-space data around the building (building index without side clearances).")
    lines = [f"- Free space to the next building: " + ", ".join(f"{k} {_fmt(v)}" for k, v in sorted(sides.items(), key=lambda kv: -kv[1])),
             f"- Nearest neighbouring building: {'none within %d m' % raw['radius_m'] if nn is None else f'{nn:g} m'}",
             f"- Shares a wall with a neighbouring building: {'yes' if raw['attached'] else 'no'}"]
    sure = not fuzzy and raw["match"] == "solar_box" and not raw["attached"]  # in a closed row the box-based side depths are rough
    return settle("ba7ef50f", freetext("\n".join(lines)), "filled" if sure else "needs_human", GOOD if sure else (LOW if fuzzy else MEDIUM),
                  [maps(f"hu_by:side_clearance_{k}", _fmt(v)) for k, v in sides.items()] + [maps("hu_by:nearest_neighbour_m", str(nn))],
                  f"{where}Measured between building footprints (LoD2-BY). Plot boundary, terrain and the neighbours' windows are not in the data, "
                  "check them on site." + ("" if sure else " Building in a closed row or identity not confirmed: side depths are rough, please check."))


def _ownership(ptype_key, where):
    if ptype_key == "efh":
        return item("f2e029d6", None, "needs_human", LOW, [derived("ownership_from_building_type_v1")],
                    f"{where}Detached single-family house: usually owner-occupied ('Owner and primary residence'), "
                    "a guess only. Ownership is not in any open source, clarify in conversation.")
    return missing("f2e029d6", "Ownership cannot be derived from open data (not a detached single-family house, or type unclear).")


def _scaffold(b, nn, where, fuzzy, raw):
    gap = "no neighbour in range" if nn is None else f"{nn:g} m to the neighbouring building"
    h = "eaves height unknown" if b.get("eave_m") is None else f"eaves height {b['eave_m']:g} m"
    sides = raw.get("sides") or {}
    roomy = sorted(k for k, v in sides.items() if v >= ROOMY_SIDE_M)
    ev = [maps("hu_by:nearest_neighbour_m", gap), maps("lod2_by:eave_m", h), derived("scaffold_hint_v1")] + [maps(f"hu_by:side_clearance_{k}", _fmt(v)) for k, v in sides.items()]
    if nn is None or nn >= 6:
        value, _ = radio_opt("bd6aa2b7", "Yes")
        # Yes is filled for a detached building of normal height with at least two roomy sides; the checklist question is whether it is possible, not where.
        sure = (not fuzzy and raw["match"] == "solar_box" and not raw["attached"] and len(roomy) >= 2
                and b.get("eave_m") is not None and b["eave_m"] <= 12)
        return settle("bd6aa2b7", value, "filled" if sure else "needs_human", GOOD if sure else (LOW if fuzzy else MEDIUM), ev,
                      f"{where}Yes: detached building, {h}, {gap}, at least {ROOMY_SIDE_M:g} m free on {', '.join(roomy) or 'no'} sides, enough room for scaffolding (about 1.5 m)."
                      + ("" if sure else " Suggestion only (identity, free sides or height not clear enough).") + " Ground and access are checked on site.")
    tight = nn < 2
    return item("bd6aa2b7", None, "needs_human", LOW, ev,
                f"{where}Weak hint: {gap}, {h}. "
                + ("Less than 2 m to the neighbour: scaffolding probably only possible with restrictions. " if tight else "Room is limited, check on site. ")
                + "Access and ground can only be checked on site.")


def _fmt(d):
    return f"{SIDE_REACH_M}+ m" if d >= SIDE_REACH_M else f"{d:g} m"


def _site_plans(sides, where, fuzzy):
    """Photo plans for two Image items, derived from the free depth per side: where the outdoor unit and the scaffolding could go.
    Only a pointer for the site visit: plot boundary, street side, windows and underground are not in the data."""
    if not sides:
        return [missing(i, "No free-space data around the building (building index without side clearances).") for i in ("aaa8f15f", "b3d365c5")]
    ev = [maps(f"hu_by:side_clearance_{k}", _fmt(v)) for k, v in sides.items()] + [derived("site_plan_v1")]
    ranked = sorted(sides.items(), key=lambda kv: -kv[1])
    listing = ", ".join(f"{k} {_fmt(v)}" for k, v in ranked)
    best, depth = ranked[0]
    conf = LOW if fuzzy else MEDIUM
    open_sides = [k for k, v in ranked if v >= SIDE_REACH_M]
    pick = (f"{', '.join(open_sides)} sides are all open ({SIDE_REACH_M}+ m), choose by the route to the indoor unit and the street side"
            if len(open_sides) > 1 else f"start on the {best} side ({_fmt(depth)} to the next building)")
    hp = item("aaa8f15f", None, "needs_human", conf, ev,
              f"{where}Photo the intended spot for the outdoor unit. Most free space between buildings: {listing}. Suggestion: {pick}; "
              "keep at least 3 m to the neighbour's windows (noise rules) and check the plot boundary and the route to the indoor unit.")
    ok = [k for k, v in ranked if v >= 2.5]
    sc = item("b3d365c5", None, "needs_human", conf, ev,
              f"{where}Photo the area where scaffolding would stand. Sides with at least 2.5 m between buildings: {', '.join(ok) or 'none'} ({listing}). "
              "Plot boundary, slopes and ground bearing capacity are unknown, to be checked on site.")
    return [hp, sc]
