"""LoD2-BY 3D surfaces (roof, wall, ground polygons with real heights) of the buildings around the target -> exact, straight geometry for the 3D view.

Offline: reads data/lod2_3d/<x>_<y>.json written by `python -m maps_agent.import_lod2 <address>`. Not a checklist item.
No data for the area = NoData with the import command, the page then falls back to the approximate surface model.
"""
import json
import math

from shapely.geometry import Point, Polygon, box

from . import config
from .contract import NoData
from .import_lod2 import tiles_around

LICENSE = "3D buildings: LoD2-BY, © Bayerische Vermessungsverwaltung (LDBV), CC BY 4.0"
RADIUS_M = 95


def _footprint(b):
    """Ground polygon of a 3D building in lng/lat (union of its ground surfaces, exterior rings)."""
    polys = [Polygon([(p[0], p[1]) for p in s["rings"][0]]).buffer(0) for s in b["surfaces"] if s["t"] == "ground" and len(s["rings"][0]) >= 4]
    if not polys:
        polys = [Polygon([(p[0], p[1]) for p in s["rings"][0]]).buffer(0) for s in b["surfaces"] if s["t"] == "roof" and len(s["rings"][0]) >= 4]
    out = polys[0] if polys else None
    for p in polys[1:]:
        out = out.union(p)
    return out


def pick_target(buildings, geo):
    """Building whose footprint overlaps the Solar roof box most; otherwise the one containing the geocoded point, else the nearest within 25 m."""
    pt, ky = Point(geo.lng, geo.lat), 110540
    fps = [(b, _footprint(b)) for b in buildings]
    fps = [(b, f) for b, f in fps if f is not None and not f.is_empty]
    if geo.hint and fps:
        s, w, n, e = geo.hint
        hb = box(w, s, e, n)
        best = max(((f.intersection(hb).area, i) for i, (_, f) in enumerate(fps)), default=(0, 0))
        if best[0] > 0.3 * min(hb.area, fps[best[1]][1].area):
            return fps[best[1]][0]["id"]
    inside = [b for b, f in fps if f.contains(pt)]
    if inside:
        return inside[0]["id"]
    near = sorted((f.distance(pt) * ky, b["id"]) for b, f in fps)
    return near[0][1] if near and near[0][0] <= 25 else None


def load(lat, lng):
    out = {}
    for x, y in tiles_around(lat, lng, RADIUS_M + 20):
        f = config.lod3d_dir() / f"{x}_{y}.json"
        if f.exists():
            for b in json.loads(f.read_text("utf-8")).get("buildings", []):
                out[b["id"]] = b
    return list(out.values())


async def fetch(client, arg):
    geo, _ = arg
    ky, kx = 110540, 111320 * math.cos(math.radians(geo.lat))
    cands = load(geo.lat, geo.lng)
    if not cands:
        raise NoData(f'No 3D LoD2 data for this area. Import it once: python -m maps_agent.import_lod2 "{geo.formatted}"')
    near = []
    for b in cands:
        pts = [p for s in b["surfaces"] for p in s["rings"][0]]
        if pts and min(math.hypot((p[0] - geo.lng) * kx, (p[1] - geo.lat) * ky) for p in pts) <= RADIUS_M:
            near.append(b)
    tid = pick_target(near, geo)
    if tid is None:
        raise NoData("No LoD2 building with 3D surfaces at this address")
    target = next(b for b in near if b["id"] == tid)
    gz = min((p[2] for s in target["surfaces"] if s["t"] == "ground" for p in s["rings"][0]), default=None)
    if gz is None:
        gz = min(p[2] for s in target["surfaces"] for p in s["rings"][0])
    return {"buildings": near, "target_id": tid, "ground_z": round(gz, 2)}
