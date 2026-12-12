"""Lot (Flurstück) outline of the target house for the 3D view: traced from the Bavarian ALKIS Parzellarkarte (WMS, open data, CC BY 4.0, no key).

The map image draws every lot as a pink area inside black boundary lines, buildings in grey. The lot is the region around the model centre that the black lines
enclose (buildings are holes in it). Not the legal boundary: the Parzellarkarte is a presentation of the cadastre without Flurstück numbers or boundary points,
traced here at ~9 cm per pixel, so it can be off by a pixel or two; the official cadastre (ALKIS Flurkarte, Vermessungsamt) is paid. Frame = the viewer's:
x east, z south, metres, origin = the 3D model centre.  No personal data: only the model centre coordinates are sent.
"""
import io
import math

import numpy as np
from PIL import Image
from scipy import ndimage
from shapely.geometry import box
from shapely.ops import unary_union

from .contract import NoData

URL = "https://geoservices.bayern.de/od/wms/alkis/v1/parzellarkarte"
LICENSE = "Lot outline: Geobasisdaten Bayerische Vermessungsverwaltung, www.geodaten.bayern.de, ALKIS-Parzellarkarte, CC BY 4.0 (outline traced from the map image, data changed)"
HALF_M = 45.0          # the window around the model centre
SIZE = 960             # pixels per side -> 9.4 cm per pixel
MAX_AREA_M2 = 4000.0   # a "lot" bigger than this leaked through a gap in the boundary lines


def trace(png, mpp):
    """Parzellarkarte image (RGB, north up) -> {"lot": [[x, z], ...], "area_m2", "clipped"} for the lot around the image centre. Raises NoData when no closed lot is found."""
    a = np.asarray(Image.open(io.BytesIO(png)).convert("RGB")).astype(int)
    H, W = a.shape[:2]
    r, g, b = a[..., 0], a[..., 1], a[..., 2]
    line = a.max(axis=2) < 110                                                    # black boundary and building outlines
    pink = (r > 225) & (r - g > 12) & (abs(g - b) < 14) & ~line                   # the lot fill
    if not pink.any():
        raise NoData("Parzellarkarte: no lot fill near the building")
    _, idx = ndimage.distance_transform_edt(~pink, return_indices=True)
    sj, si = idx[0][H // 2, W // 2], idx[1][H // 2, W // 2]                       # the pink pixel nearest to the centre (the centre itself is inside the building)
    lab, _ = ndimage.label(~line)                                                 # regions the black lines enclose
    region = lab == lab[sj, si]
    region = ndimage.binary_fill_holes(region)                                    # buildings are holes in the lot, the lot still contains them
    area = region.sum() * mpp * mpp
    clipped = bool(region[0].any() or region[-1].any() or region[:, 0].any() or region[:, -1].any())
    if area > MAX_AREA_M2 or area < 20:                                           # a gap in the boundary lines lets the fill run out into the street
        raise NoData(f"Parzellarkarte: no closed lot around the building (region {area:.0f} m2)")
    runs = []                                                                     # row runs -> rectangles -> one polygon
    for j in range(H):
        row = np.diff(np.concatenate(([0], region[j].astype(np.int8), [0])))
        for x0, x1 in zip(np.flatnonzero(row == 1), np.flatnonzero(row == -1)):
            runs.append(box(x0, j, x1, j + 1))
    poly = unary_union(runs)
    if poly.geom_type != "Polygon":
        poly = max(poly.geoms, key=lambda p: p.area)
    ring = list(poly.simplify(2.0).exterior.coords)[:-1]
    return {"lot": [[round((x - W / 2) * mpp, 2), round((y - H / 2) * mpp, 2)] for x, y in ring], "area_m2": round(poly.area * mpp * mpp), "clipped": clipped}


async def fetch(client, centre):
    """centre = (lat, lng) of the 3D model -> lot polygon in the viewer frame."""
    lat, lng = centre
    dy, dx = HALF_M / 110540, HALF_M / (111320 * math.cos(math.radians(lat)))
    r = await client.get(URL, params={"SERVICE": "WMS", "VERSION": "1.1.1", "REQUEST": "GetMap", "LAYERS": "by_alkis_parzellarkarte_farbe", "STYLES": "", "SRS": "EPSG:4326",
                                      "BBOX": f"{lng - dx},{lat - dy},{lng + dx},{lat + dy}", "WIDTH": SIZE, "HEIGHT": SIZE, "FORMAT": "image/png"})
    if r.status_code != 200 or not r.headers.get("content-type", "").startswith("image/"):
        raise NoData(f"Parzellarkarte not available (HTTP {r.status_code})")
    return trace(r.content, 2 * HALF_M / SIZE)
