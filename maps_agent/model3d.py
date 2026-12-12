"""Google Solar API Data Layers (DSM elevation, RGB, building mask) around the roof -> a compact height grid for the 3D view.

Not a checklist item: the browser renders the roof from this grid (real measured shape, 10 to 50 cm resolution) with the aerial image as texture.
Heights are metres above the local ground (10th percentile of non-building pixels), sent as int16 centimetres. Cached 30 days (Google rule for Solar data).
"""
import base64
import io
import json
import logging
import math
import time

import numpy as np
import tifffile
from scipy import ndimage
from PIL import Image

from . import config
from .contract import ROOT, NoData

URL = "https://solar.googleapis.com/v1/dataLayers:get"
LICENSE = "3D view: Google Solar API Data Layers (DSM, RGB, mask), Nutzungsbedingungen von Google"
CACHE = ROOT / "cache" / "solar_layers"
TTL_S = 30 * 24 * 3600
MIN_R, MAX_R = 25, 60
logging.getLogger("tifffile").setLevel(logging.ERROR)  # Google's GDAL_NODATA tag is a float string, harmless


def _plan(geo):
    """-> (centre lat, centre lng, radius m, pixel m). Centred on the Solar roof box when known, wide enough for the whole roof plus surroundings."""
    ky, kx = 110540, 111320 * math.cos(math.radians(geo.lat))
    if not geo.hint:
        return geo.lat, geo.lng, MIN_R, 0.25
    s, w, n, e = geo.hint
    radius = min(MAX_R, max(MIN_R, math.ceil(max((n - s) * ky, (e - w) * kx) / 2 + 12)))
    return (s + n) / 2, (w + e) / 2, radius, 0.25 if radius <= 40 else 0.5  # the API accepts 0.1, 0.25, 0.5 or 1.0


def _decode(dsm_tif, rgb_tif, mask_tif):
    """GeoTIFF bytes -> (rel heights m, mask, rgb Image, ground elevation m, invalid share). tifffile, not PIL: PIL misreads Google's float32 DSM (values around 1e38)."""
    dsm = tifffile.imread(io.BytesIO(dsm_tif)).astype(np.float32)
    mask = (tifffile.imread(io.BytesIO(mask_tif)) > 0).astype(np.uint8)
    rgb = Image.fromarray(tifffile.imread(io.BytesIO(rgb_tif))[..., :3].astype(np.uint8))
    h, w = dsm.shape
    if mask.shape != dsm.shape or rgb.size != (w, h):
        raise NoData("Data layers have different sizes")
    bad = ~np.isfinite(dsm) | (dsm < -1000)
    if bad.all():
        raise NoData("DSM has no valid pixels")
    dsm[bad] = np.median(dsm[~bad])  # holes (nodata) become the median: flat, never invented relief
    ground_px = (mask == 0) & ~bad
    ground = float(np.percentile(dsm[ground_px] if ground_px.any() else dsm, 10))
    return np.clip(dsm - ground, -2.0, 60.0), mask, rgb, ground, float(bad.mean())


def _b64(arr):
    return base64.b64encode(arr.tobytes()).decode()


def target_region(mask, px, hint_xy):
    """Roof pixels of the target building: mask pixels inside the Solar roof box (grown by 2 m) that connect to its centre area. hint_xy = (x0, n0, x1, n1) metres."""
    h, w = mask.shape
    x = (np.arange(w) - (w - 1) / 2) * px
    n = -(np.arange(h) - (h - 1) / 2) * px
    x0, n0, x1, n1 = hint_xy
    box = (x[None, :] >= x0 - 2) & (x[None, :] <= x1 + 2) & (n[:, None] >= n0 - 2) & (n[:, None] <= n1 + 2)
    lab, k = ndimage.label(mask & box)
    if not k:
        return np.zeros_like(mask)
    sizes = ndimage.sum(np.ones_like(lab), lab, range(1, k + 1))
    return (lab == (1 + int(np.argmax(sizes)))).astype(np.uint8)  # largest component under the roof box


def local_ground(rel, mask, target, px):
    """Height of the ground in a 0.5 to 4 m ring around the target building (15th percentile of the ring pixels that are not building), 0 when unknown."""
    if not target.any():
        return 0.0
    near = ndimage.binary_dilation(target > 0, iterations=max(2, int(round(4 / px)))) & ~ndimage.binary_dilation(target > 0, iterations=max(1, int(round(0.5 / px))))
    ring = near & (mask == 0)
    if ring.sum() < 20:
        return 0.0
    return float(np.percentile(rel[ring], 15))        # low percentile: the ground shows between trees, a median would pick up canopy


def fit_faces(rel, target, px, segments, tol=0.30):
    """Fit one plane per Solar roof segment to the measured surface of the target roof.

    segments: [{pitch, az, xc, nc, hc, area, sun}] with the centre in metres (x east, n north) and hc = plane height above the local ground.
    Pixels are assigned to the plane they fit best (|residual| < tol), the planes are refitted by least squares on their pixels, then assigned again.
    Returns (face grid uint8 with 0 = no face, fitted heights, faces) where faces = [{id, pitch_deg, azimuth_deg, area_m2, solar_area_m2, rmse_m, share, sun_kwh_kw}].
    Pixels that fit no plane (chimneys, dormers, noise) keep the measured height and face 0.
    """
    h, w = rel.shape
    x = np.broadcast_to((np.arange(w) - (w - 1) / 2) * px, (h, w))
    n = np.broadcast_to(-(np.arange(h) - (h - 1) / 2)[:, None] * px, (h, w))
    ys, xs = np.nonzero(target)
    if not len(ys) or not segments:
        return np.zeros((h, w), np.uint8), rel.copy(), []
    px_x, px_n, px_h = x[ys, xs], n[ys, xs], rel[ys, xs]
    planes = []   # (a, b, c): height = a*x + b*n + c
    for s in segments:
        t = math.tan(math.radians(s["pitch"]))
        planes.append([-t * math.sin(math.radians(s["az"])), -t * math.cos(math.radians(s["az"])), 0.0])
        planes[-1][2] = s["hc"] - planes[-1][0] * s["xc"] - planes[-1][1] * s["nc"]
    near = np.array([[math.hypot(px_x[i] - s["xc"], px_n[i] - s["nc"]) for s in segments] for i in range(len(ys))]) if len(ys) * len(segments) < 3_000_000 else None

    def assign(planes, thr):
        res = np.stack([np.abs(a * px_x + b * px_n + c - px_h) for a, b, c in planes], axis=1)
        cost = res + (0.01 * near if near is not None else 0)          # near-identical planes: the closer segment wins
        k = np.argmin(cost, axis=1)
        ok = res[np.arange(len(k)), k] < thr
        return np.where(ok, k, -1)

    k = assign(planes, 0.6)
    for thr in (0.4, tol, tol):
        for i in range(len(planes)):
            sel = k == i
            if sel.sum() >= 12:
                A = np.c_[px_x[sel], px_n[sel], np.ones(sel.sum())]
                planes[i] = list(np.linalg.lstsq(A, px_h[sel], rcond=None)[0])
        k = assign(planes, thr)
    grid = np.zeros((h, w), np.uint8)
    fitted = rel.copy()
    faces = []
    for i, (a, b, c) in enumerate(planes):
        sel = k == i
        if sel.sum() < 12:
            continue
        fid = len(faces) + 1
        res = a * px_x[sel] + b * px_n[sel] + c - px_h[sel]
        pitch = math.degrees(math.atan(math.hypot(a, b)))
        grid[ys[sel], xs[sel]] = fid
        fitted[ys[sel], xs[sel]] = (a * px_x[sel] + b * px_n[sel] + c)
        sq = segments[i]
        faces.append({"id": fid, "pitch_deg": round(pitch, 1), "azimuth_deg": round((math.degrees(math.atan2(-a, -b)) + 360) % 360, 1) if pitch > 2 else None,
                      "area_m2": round(float(sel.sum()) * px * px / max(math.cos(math.radians(pitch)), 0.2), 1), "solar_area_m2": round(sq["area"], 1),
                      "rmse_m": round(float(np.sqrt(np.mean(res ** 2))), 2), "share": round(float(sel.sum()) / len(k), 3), "sun_kwh_kw": sq.get("sun"),
                      "solar_pitch_deg": round(sq["pitch"], 1), "solar_azimuth_deg": round(sq["az"], 1)})
    return grid, fitted, faces


def _segments(solar_raw, clat, clng, ground):
    """Solar roofSegmentStats -> fit_faces input (centre in local metres, plane height above the local ground), biggest 60 only."""
    kx, ky = 111320 * math.cos(math.radians(clat)), 110540
    out = []
    for s in ((solar_raw or {}).get("solarPotential") or {}).get("roofSegmentStats", []) or []:
        c = s.get("center") or {}
        if "latitude" not in c or s.get("planeHeightAtCenterMeters") is None:
            continue
        q = (s.get("stats") or {}).get("sunshineQuantiles") or []
        out.append({"pitch": s["pitchDegrees"], "az": s["azimuthDegrees"], "xc": (c["longitude"] - clng) * kx, "nc": (c["latitude"] - clat) * ky,
                    "hc": s["planeHeightAtCenterMeters"] - ground, "area": (s.get("stats") or {}).get("areaMeters2", 0), "sun": round(q[len(q) // 2]) if q else None})
    return sorted(out, key=lambda s: -s["area"])[:60]


def _hint_xy(geo, clat, clng):
    kx, ky = 111320 * math.cos(math.radians(clat)), 110540
    if geo.hint:
        s, w, n, e = geo.hint
        return ((w - clng) * kx, (s - clat) * ky, (e - clng) * kx, (n - clat) * ky)
    return ((geo.lng - clng) * kx - 3, (geo.lat - clat) * ky - 3, (geo.lng - clng) * kx + 3, (geo.lat - clat) * ky + 3)


def pack(rel, mask, rgb, ground, base, px, hint_xy, segments, rgb_sharp=None):
    """Everything the viewer needs: heights, mask, target building, face ids, fitted heights, face table, aerial JPEG."""
    h, w = rel.shape
    target = target_region(mask, px, hint_xy) if hint_xy else np.zeros_like(mask)
    off = local_ground(rel, mask, target, px)       # sloping sites: height 0 = the ground right around the target, not the lowest point of the crop
    rel = np.clip(rel - off, -2.0, 60.0)
    segments = [{**s, "hc": s["hc"] - off} for s in segments]
    base = {**base, "ground_local_offset_m": round(off, 2)}
    grid, fitted, faces = fit_faces(rel, target, px, segments)
    buf = io.BytesIO()
    (rgb_sharp or rgb).save(buf, "JPEG", quality=86)        # same extent as the height grid, the sharper image only changes the texture
    return {**base, "heights_b64": _b64((rel * 100).astype("<i2")), "fit_b64": _b64((fitted * 100).astype("<i2")), "mask_b64": _b64(mask),
            "target_b64": _b64(target), "face_b64": _b64(grid), "faces": faces, "rgb": "data:image/jpeg;base64," + base64.b64encode(buf.getvalue()).decode(),
            "target_max_m": round(float(rel[target > 0].max()), 1) if target.any() else None}


async def _sharp_rgb(client, key, lat, lng, radius, px):
    """RGB at 10 cm per pixel for the texture (only for radius <= 40 m, about 800 px); None when unavailable, the 25 cm image is used then."""
    if px <= 0.1 or radius > 40:
        return None
    try:
        r = await client.get(URL, params={"location.latitude": lat, "location.longitude": lng, "radiusMeters": radius, "view": "IMAGERY_LAYERS",
                                          "requiredQuality": "HIGH", "pixelSizeMeters": 0.1, "key": key})
        if r.status_code != 200:
            return None
        t = await client.get(r.json()["rgbUrl"] + "&key=" + key)
        return Image.fromarray(tifffile.imread(io.BytesIO(t.content))[..., :3].astype(np.uint8)) if t.status_code == 200 else None
    except Exception:  # noqa: BLE001 - texture quality only, never a reason to lose the model
        return None


async def fetch(client, arg):
    geo, solar_raw = arg
    key = config.require_key("GOOGLE_MAPS_API_KEY")
    lat, lng, radius, px = _plan(geo)
    f = CACHE / f"{lat:.5f}_{lng:.5f}_{radius}_v3.json"
    use_cache = config.cache_enabled()
    if use_cache and f.exists() and time.time() - f.stat().st_mtime < TTL_S:
        return json.loads(f.read_text("utf-8"))
    r = await client.get(URL, params={"location.latitude": lat, "location.longitude": lng, "radiusMeters": radius, "view": "IMAGERY_LAYERS",
                                      "requiredQuality": "HIGH", "pixelSizeMeters": px, "key": key})
    if r.status_code == 404 or (r.status_code == 400 and "quality" in r.text.lower()):
        raise NoData("Solar API has no HIGH quality data layers here")
    r.raise_for_status()
    d = r.json()
    layers = []
    for n in ("dsmUrl", "rgbUrl", "maskUrl"):
        t = await client.get(d[n] + "&key=" + key)  # the url already has ?id=: params= would drop it
        t.raise_for_status()
        layers.append(t.content)
    rel, mask, rgb, ground, invalid = _decode(*layers)
    sharp = await _sharp_rgb(client, key, lat, lng, radius, px)
    h, w = rel.shape
    base = {"w": w, "h": h, "ground_m": round(ground, 2), "invalid_share": round(invalid, 3), "max_height_m": round(float(rel.max()), 1), "pixel_m": px,
            "radius_m": radius, "center": [lat, lng], "imagery_date": d.get("imageryDate"), "quality": d.get("imageryQuality")}
    out = pack(rel, mask, rgb, ground, base, px, _hint_xy(geo, lat, lng), _segments(solar_raw, lat, lng, ground), sharp)
    if use_cache:
        CACHE.mkdir(parents=True, exist_ok=True)
        f.write_text(json.dumps(out), "utf-8")
    return out
