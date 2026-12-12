"""Importer: LoD2-BY (CityGML, 2 km tiles) -> data/buildings/<x>_<y>.geojson (WGS84), one polygon per building,
and data/lod2_3d/<x>_<y>.json with the real 3D roof, wall and ground polygons of the buildings within 130 m of the imported points (for the 3D view).

Usage:  python -m maps_agent.import_lod2 "Prinzregentenstraße 60, 81675 München" 48.1374,11.5755 ...
Each tile (~100 MB) is downloaded once, reduced to buildings and deleted again. Queries then run offline.
Footprint = GroundSurface from LoD2 (Bavaria: house outline geometry). Source: LDBV, CC BY 4.0.
"""
import asyncio
import json
import math
import sys
import tempfile
import xml.etree.ElementTree as ET
from pathlib import Path
from threading import Lock
from uuid import uuid4

import httpx
from pyproj import Transformer
from shapely.geometry import Point, Polygon, mapping
from shapely.ops import transform, unary_union

from . import config, geocode

URLS = ("https://download1.bayernwolke.de/a/lod2/citygml/{}.gml", "https://download2.bayernwolke.de/a/lod2/citygml/{}.gml")
TILE_KM = 2
_TO_UTM = Transformer.from_crs(4326, 25832, always_xy=True)
_TO_WGS = Transformer.from_crs(25832, 4326, always_xy=True)
NS = {"b": "http://www.opengis.net/citygml/building/1.0", "g": "http://www.opengis.net/gml",
      "n": "http://www.opengis.net/citygml/generics/1.0"}
ROOFS = {"1000": "Flat roof", "2100": "Mono-pitch roof", "2200": "Offset mono-pitch roof", "3100": "Gable roof", "3200": "Hip roof",
         "3300": "Half-hipped roof", "3400": "Mansard roof", "3500": "Pyramid roof", "3600": "Conical roof", "3700": "Dome roof",
         "3800": "Sawtooth roof", "3900": "Barrel roof", "4000": "Tower roof", "5000": "Mixed form", "9999": "Other"}
FUNCTIONS = {"31001_1000": "Residential building", "31001_1010": "Residential house", "31001_1020": "Residential home"}
_index_write_lock = Lock()


def tile_of(lat, lng):
    e, n = _TO_UTM.transform(lng, lat)
    return int(e // (TILE_KM * 1000)) * TILE_KM, int(n // (TILE_KM * 1000)) * TILE_KM


def tiles_around(lat, lng, radius_m):
    """Tiles touched by the box +-radius_m around the point (neighbours near a tile edge)."""
    e, n = _TO_UTM.transform(lng, lat)
    f = lambda v: int((v // (TILE_KM * 1000)) * TILE_KM)  # noqa: E731
    return sorted({(f(x), f(y)) for x in (e - radius_m, e + radius_m) for y in (n - radius_m, n + radius_m)})


def _function(code):
    if code in FUNCTIONS:
        return FUNCTIONS[code]
    return f"Residential building, other ({code})" if code.startswith("31001_1") else f"Building ({code})"


R3D_M = 130
SURFACES = {"RoofSurface": "roof", "WallSurface": "wall", "GroundSurface": "ground", "OuterCeilingSurface": "roof", "OuterFloorSurface": "ground", "ClosureSurface": "wall"}


def _surfaces(el):
    """All boundary polygons of a building with 3D coordinates -> [{t, rings: [[[lng, lat, z], ...], ...]}] (exterior ring first, then holes)."""
    out = []
    for tag, kind in SURFACES.items():
        for surf in el.iter(f"{{{NS['b']}}}{tag}"):
            for poly in surf.iter(f"{{{NS['g']}}}Polygon"):
                rings = []
                for ring in list(poly.findall("g:exterior", NS)) + list(poly.findall("g:interior", NS)):
                    pl = ring.find(".//g:posList", NS)
                    if pl is None:
                        continue
                    v = [float(x) for x in pl.text.split()]
                    lng, lat = _TO_WGS.transform(v[0::3], v[1::3])
                    rings.append([[round(a, 7), round(b, 7), round(c, 2)] for a, b, c in zip(lng, lat, v[2::3])])
                if rings:
                    out.append({"t": kind, "rings": rings})
    return out


def parse_tile(path, pts_utm=()):
    """-> (footprint features, 3D buildings near pts_utm [(E, N), ...])."""
    feats, b3d = [], []
    for _, el in ET.iterparse(path, events=("end",)):
        if el.tag != f"{{{NS['b']}}}Building":
            continue
        attrs = {a.get("name"): a.findtext("n:value", namespaces=NS) for a in el.findall("n:stringAttribute", NS)}
        rings = []
        for gs in el.iter(f"{{{NS['b']}}}GroundSurface"):
            pl = gs.find(".//g:exterior//g:posList", NS)
            if pl is not None:
                v = [float(x) for x in pl.text.split()]
                rings.append(Polygon(zip(v[0::3], v[1::3])).buffer(0))
        el_ground, el_eave = attrs.get("HoeheGrund"), attrs.get("NiedrigsteTraufeDesGebaeudes")
        if rings:
            utm = unary_union(rings)
            if pts_utm and any(utm.distance(Point(e, n)) <= R3D_M for e, n in pts_utm):
                gz = [float(a) for a in (attrs.get("HoeheGrund"),) if a]
                b3d.append({"id": el.get("{http://www.opengis.net/gml}id"), "function": _function(el.findtext("b:function", "", NS)),
                            "roof_form": ROOFS.get(el.findtext("b:roofType", "", NS)), "ground_z": gz[0] if gz else None, "surfaces": _surfaces(el)})
            geom = transform(_TO_WGS.transform, utm)
            h, fl = el.findtext("b:measuredHeight", namespaces=NS), el.findtext("b:storeysAboveGround", namespaces=NS)
            feats.append({"type": "Feature", "geometry": mapping(geom), "properties": {
                "id": el.get("{http://www.opengis.net/gml}id"),
                "function": _function(el.findtext("b:function", "", NS)),
                "roof_form": ROOFS.get(el.findtext("b:roofType", "", NS)),
                "floors": int(fl) if fl else None,
                "height_m": round(float(h), 1) if h else None,
                "eave_m": round(float(el_eave) - float(el_ground), 1) if el_ground and el_eave else None}})
        el.clear()
    return feats, b3d


def _covered(path, pt):
    if not path.exists():
        return False
    return [round(pt[0], 4), round(pt[1], 4)] in json.loads(path.read_text("utf-8")).get("points", [])


def _write_index(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    staged = path.with_name(f".{path.name}.{uuid4().hex}.tmp")
    try:
        staged.write_text(json.dumps(data), "utf-8")
        staged.replace(path)
    finally:
        staged.unlink(missing_ok=True)


async def import_tile(x, y, out_dir, client, pts=()):
    """Footprints (always) and 3D surfaces near pts [(lat, lng), ...] of one tile; downloads only what is missing."""
    out, out3 = Path(out_dir) / f"{x}_{y}.geojson", config.lod3d_dir() / f"{x}_{y}.json"
    mine = [p for p in pts if tile_of(*p) == (x, y) or (x, y) in tiles_around(p[0], p[1], R3D_M)]
    todo = [p for p in mine if not _covered(out3, p)]
    if out.exists() and not todo:
        return out, "already present"
    pts_utm = [_TO_UTM.transform(lng, lat) for lat, lng in todo]
    with tempfile.TemporaryDirectory() as tmp:
        gml = Path(tmp) / "t.gml"
        for url in URLS:
            async with client.stream("GET", url.format(f"{x}_{y}")) as r:
                if r.status_code == 404:
                    return None, "no LoD2 tile (outside Bavaria?)"
                if r.is_error:
                    continue
                with gml.open("wb") as fh:
                    async for chunk in r.aiter_bytes(1 << 20):
                        fh.write(chunk)
                break
        else:
            raise RuntimeError(f"Download of {x}_{y} failed")
        parsing = asyncio.create_task(asyncio.to_thread(parse_tile, gml, pts_utm))
        try:
            feats, b3d = await asyncio.shield(parsing)
        except asyncio.CancelledError:
            # The worker still owns the CityGML file until parsing completes.
            await asyncio.gather(parsing, return_exceptions=True)
            raise
    with _index_write_lock:
        if not out.exists():
            _write_index(out, {"type": "FeatureCollection", "features": feats})
        if todo:
            old = json.loads(out3.read_text("utf-8")) if out3.exists() else {"points": [], "buildings": []}
            have = {b["id"] for b in old["buildings"]}
            for lat, lng in todo:
                point = [round(lat, 4), round(lng, 4)]
                if point not in old["points"]:
                    old["points"].append(point)
            old["buildings"].extend(b for b in b3d if b["id"] not in have)
            _write_index(out3, old)
    return out, f"{len(feats)} buildings, {len(b3d)} with 3D surfaces"


async def main(args):
    pts = []
    async with httpx.AsyncClient(timeout=600, follow_redirects=True) as client:
        for a in args:
            if "," in a and a.replace(",", "").replace(".", "").replace("-", "").replace(" ", "").isdigit():
                pts.append(tuple(float(v) for v in a.split(",")))
            else:
                g = geocode.parse(await geocode.fetch(client, a))
                pts.append((g.lat, g.lng))
        tiles = sorted({t for lat, lng in pts for t in tiles_around(lat, lng, 150)})
        for x, y in tiles:
            print(f"Tile {x}_{y} ...", flush=True)
            print("  ", (await import_tile(x, y, config.buildings_dir(), client, pts))[1], flush=True)


if __name__ == "__main__":
    asyncio.run(main(sys.argv[1:]) if len(sys.argv) > 1 else sys.exit(__doc__))
