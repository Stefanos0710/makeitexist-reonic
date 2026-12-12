"""Google Solar API buildingInsights:findClosest -> roof pitch (faf31360), photo plan (1aa2942f), detected PV (0c08e347), maximum system size (6c27d96c)."""
import json
import time

from . import config
from .contract import HIGH, LOW, MEDIUM, ROOT, derived, freetext, item, maps, missing

URL = "https://solar.googleapis.com/v1/buildingInsights:findClosest"
ITEMS = ("faf31360", "1aa2942f", "0c08e347", "6c27d96c")
LICENSE = "Solar API: Google Maps Platform (Solar API), Nutzungsbedingungen von Google"
CACHE = ROOT / "cache" / "solar"
TTL_S = 30 * 24 * 3600  # Google rule: cache Solar data for 30 days at most
MIN_SEG_M2 = 5          # smaller segments get no photo plan entry of their own
KEEP = ("maxArrayPanelsCount", "maxArrayAreaMeters2", "panelCapacityWatts", "wholeRoofStats", "roofSegmentStats")
DIRS = ("North", "Northeast", "East", "Southeast", "South", "Southwest", "West", "Northwest")


async def fetch(client, geo):
    f = CACHE / f"{geo.lat:.5f}_{geo.lng:.5f}.json"
    use_cache = config.cache_enabled()
    if use_cache and f.exists() and time.time() - f.stat().st_mtime < TTL_S:
        return json.loads(f.read_text("utf-8"))
    params = {"location.latitude": geo.lat, "location.longitude": geo.lng,
              "requiredQuality": "BASE", "key": config.require_key("GOOGLE_MAPS_API_KEY")}
    r = await client.get(URL, params={**params, "additionalInsights": "DETECTED_ARRAYS"})
    if r.status_code == 400:  # DETECTED_ARRAYS may not be enabled: retry without it
        r = await client.get(URL, params=params)
    if r.status_code == 404:  # NOT_FOUND: no building within ~50 m / no coverage
        return None
    if r.is_error:
        raise RuntimeError(f"Solar API HTTP {r.status_code}: {r.json().get('error', {}).get('message', '')}")
    d = r.json()
    raw = {k: d[k] for k in ("imageryQuality", "imageryDate", "center", "boundingBox", "detectedArrays") if k in d}
    raw["solarPotential"] = {k: v for k, v in d.get("solarPotential", {}).items() if k in KEEP}  # without solarPanels
    if use_cache:
        CACHE.mkdir(parents=True, exist_ok=True)
        f.write_text(json.dumps(raw), "utf-8")
    return raw


def _dir(az):
    return DIRS[int((az % 360 + 22.5) // 45) % 8]


def to_items(raw, geo):
    sp = raw.get("solarPotential", {})
    segs = sorted(((i, s) for i, s in enumerate(sp.get("roofSegmentStats", []))
                   if s.get("stats", {}).get("areaMeters2", 0) >= MIN_SEG_M2), key=lambda t: -t[1]["stats"]["areaMeters2"])
    out = [_pv(raw), _size(sp)]
    if not segs:
        return [missing(i, "solar: response without usable roof segments") for i in ("faf31360", "1aa2942f")] + out
    q, d = raw.get("imageryQuality", "?"), raw.get("imageryDate", {})
    src = f"Google Solar API, imagery quality {q}, captured {d.get('year', '?')}-{d.get('month', 0):02d}"
    good = q in ("HIGH", "MEDIUM")  # BASE = satellite, coarser
    lines = [f"- {_dir(s['azimuthDegrees'])} ({s['azimuthDegrees']:.0f}°): {s['pitchDegrees']:.0f}° pitch, {s['stats']['areaMeters2']:.0f} m²"
             for _, s in segs]
    pitch = item("faf31360", freetext("\n".join(lines)), "filled" if good else "needs_human", HIGH if good else MEDIUM,
                 [maps(f"solar_api:roofSegmentStats[{i}].pitchDegrees", f"{s['pitchDegrees']:.1f}") for i, s in segs],
                 f"{src}. Measured from imagery, photos or the visit confirm it.")
    plan = "; ".join(f"{n}. {_dir(s['azimuthDegrees'])} ({s['pitchDegrees']:.0f}°, ~{s['stats']['areaMeters2']:.0f} m²)"
                     for n, (_, s) in enumerate(segs, 1))
    photos = item("1aa2942f", None, "needs_human", MEDIUM,
                  [maps(f"solar_api:roofSegmentStats[{i}].azimuthDegrees") for i, _ in segs] + [derived("photoplan_v1")],
                  f"Photo plan, one photo per roof face plus an overall view: {plan}. Photos are still missing, suggestion from {src}.")
    return [pitch, photos] + out


def _pv(raw):
    if raw.get("detectedArrays", {}).get("detectionStatus") == "DETECTION_STATUS_ARRAYS_DETECTED":
        return item("0c08e347", None, "needs_human", LOW, [maps("solar_api:detectedArrays.arrays")],
                    "The Solar API detects PV areas on the roof. A hint only, never proof; balcony PV kits are not detected.")
    return missing("0c08e347", "No PV detection from the Solar API (detectedArrays empty or unavailable). "
                               "'No PV' is therefore not proven.")


def _size(sp):
    """Upper bound from the Solar API (panel count x power). The customer's wish is a different thing, so never filled."""
    n, w = sp.get("maxArrayPanelsCount"), sp.get("panelCapacityWatts")
    if not (n and w):
        return missing("6c27d96c", "The Solar API returns no maximum panel count for this roof.")
    kwp = n * w / 1000
    opt = "< 5 kWp" if kwp < 5 else "5-7 kWp" if kwp < 7 else "7-10 kWp" if kwp < 10 else "10-15 kWp" if kwp < 15 else "10-15 kWp or more"
    return item("6c27d96c", None, "needs_human", MEDIUM, [maps("solar_api:maxArrayPanelsCount", str(n)), derived("max_kwp_v1", f"{kwp:.1f} kWp")],
                f"The roof fits at most about {kwp:.1f} kWp ({n} panels of {w:g} W, upper bound per Solar API, largest matching option: {opt}). "
                "The customer's wish can be smaller; the customer decides.")


def building_box(raw):
    """(south, west, north, east) of the analysed roof: union of the segment boxes (or the boundingBox of the response)."""
    boxes = [s["boundingBox"] for s in raw.get("solarPotential", {}).get("roofSegmentStats", []) if "boundingBox" in s]
    if raw.get("boundingBox"):
        boxes = [raw["boundingBox"]]
    if not boxes:
        return None
    return (min(b["sw"]["latitude"] for b in boxes), min(b["sw"]["longitude"] for b in boxes),
            max(b["ne"]["latitude"] for b in boxes), max(b["ne"]["longitude"] for b in boxes))
