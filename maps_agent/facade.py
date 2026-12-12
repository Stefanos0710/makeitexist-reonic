"""Facade look for the 3D model: wall material and colour, windows per storey, door, garage, shutters, roof covering, read from ground-level photos.

Not a checklist item: the 3D viewer uses it to dress the LoD2 walls like the real house. Everything it returns is a suggestion (`needs_human`
in spirit): colours, layout and materials come from a vision model, the viewer labels them as an estimate.

Sources
- site photos: the installer's own photos of the front of the house (no licence issue). `analyse(client, [jpeg bytes])`, CLI below.
- Street View Static API: ON by default (the team decided 2026-12-12 to use it; MAPS_STREETVIEW=0 switches it off). Google's terms for analysing Street View imagery are
  restrictive (see CLAUDE.md), which is a risk the team accepted. The image is fetched, analysed and thrown away: only the extracted attributes and the pano id/date are kept (pano ids may be cached).
Needs OPENAI_API_KEY and a vision model (MAPS_VISION_MODEL / OPENAI_MODEL). No personal data is sent: the image and a fixed prompt, no address.

CLI: python -m maps_agent.facade front.jpg [more.jpg ...]   -> prints the merged answer
"""
import asyncio
import base64
import copy
import json
import math
import os
import re
import sys

from . import buildings, config
from .contract import GOOD, HIGH, LOW, MEDIUM, NoData, fid, freetext, item, maps, radio_opt
from .vision import TILES

META = "https://maps.googleapis.com/maps/api/streetview/metadata"
IMAGE = "https://maps.googleapis.com/maps/api/streetview"
OPENAI = "https://api.openai.com/v1/chat/completions"
LICENSE = ("Facade look: Google Street View Static API imagery (c) Google, analysed once by an OpenAI model, only the extracted attributes are kept, "
           "suggestion only")
MAX_DIST_M = 60          # a pano further away than this does not show the facade well
OFFSET_M = 20            # second vantage point: a pano this far along the street from the first (Street View panos are ~10-15 m apart)
SIDE_PROBE_M, SIDE_RADIUS_M, MIN_TURN_DEG, MAX_SIDES = 25, 20, 60, 3   # other sides (corner houses): panos found 25 m from the house on the other three sides, turned by >= 60 deg
CAM_H_M, ROOF_AIM_M = 2.5, 7.0          # camera height of Street View, assumed height of the roof centre; ponytail: use the LoD2 eave/ridge height when known
ROOF_PITCH_MIN, ROOF_PITCH_MAX = 15, 55  # tilt of the second (roof) shot in degrees
RUNS = 2                 # independent looks; a fact only counts when they agree (as in vision.py)
LAYOUT_MIN_CONF, LAYOUT_MAX_OBSTRUCTED = 0.6, 0.35   # below / above this the window layout is not used: colours and materials survive trees, positions do not
MATERIALS = ["render", "brick", "clinker", "timber", "siding", "stone", "other"]
COVERINGS = ["clay_tile", "concrete_tile", "slate", "shingle", "metal", "flat", "other"]
HEX = re.compile(r"^#[0-9a-fA-F]{6}$")

PROMPT = """You see ground-level photo(s) of ONE house (the main building in the centre; ignore neighbours). Describe how its FRONT facade looks so a 3D model can be dressed like it.
With two photos, photo 1 shows the facade and photo 2 is the same view tilted up to show the roof: read windows, door, garage and walls from photo 1, the roof fields from photo 2 (or from photo 1 where photo 2 hides it).
Answer with JSON only, exactly this shape (use null for anything you cannot see, never guess a hidden side):
{"visible": true/false, "obstructed": 0..1 (share of the facade hidden by trees, cars, fences, scaffolding),
 "storeys": integer number of levels visible above the street, a garage or semi-basement level counts, attic windows do not,
 "wall": {"material": one of %s, "color": "#rrggbb" (sunlit wall surface, not shadow), "plinth_color": "#rrggbb" or null,
          "upper_material": same list or null, "upper_color": "#rrggbb" or null  (only when the upper storey is clad differently, e.g. siding over brick)},
 "trim_color": "#rrggbb" (fascia, corner boards, window surrounds), "frame_color": "#rrggbb" (window frames),
 "shutters": {"present": true/false, "color": "#rrggbb" or null},
 "roof": {"covering": one of %s, "color": "#rrggbb",
          "seen": 0..1 (share of the roof surface of THIS house that is visible, not hidden by trees or the facade),
          "tile": one of %s or null (clay/concrete tiles only: Beaver tail = small flat scales in staggered rows, Flat tile = flat smooth plain tiles, Pantile = S-shaped waves,
                  Frankfurt pan tile = large profiled tiles with side grooves; slate, metal, shingle and flat roofs are Other; null when you cannot make out the shape),
          "pv": true/false/null (photovoltaic modules: dark grid-patterned rectangles lying ON the roof; false only when a roof surface is clearly visible without any, null when unsure),
          "solar_thermal": true/false/null (thermal collectors for hot water, usually 1-3 small panels, NOT photovoltaic; same rule as pv)},
 "rows": [one entry per LEVEL from the ground up, including a level that has no windows (empty list), e.g. a ground level with only a garage door or a basement level: {"windows": [{"x": 0..1, "w": 0..1, "h": metres 0.5-2.6, "kind": "window" or "french_door"}]}],
 "door": {"x": 0..1, "w": 0..1, "color": "#rrggbb"} or null (main entrance),
 "garage": {"x": 0..1, "w": 0..1, "color": "#rrggbb"} or null,
 "extras": {"porch": true/false, "balcony": true/false, "bay_window": true/false, "dormers": integer},
 "confidence": 0..1 (how sure you are of the whole description), "evidence": short text}
Positions: x is the CENTRE and w the width of the element as a fraction of the whole building width, measured from the left outer corner of the house (0) to the right outer corner (1) as seen in the photo.
List every window of the front facade, row by row. If the house is only partly in the picture, set x/w relative to the visible part and lower confidence.
Colours: the real colour of the material in daylight, not blown-out highlights or deep shadow.""" % (MATERIALS, COVERINGS, TILES)


def _hex(v):
    return v.lower() if isinstance(v, str) and HEX.match(v) else None


def _frac(v):
    return round(min(1.0, max(0.0, float(v))), 3) if isinstance(v, (int, float)) and not isinstance(v, bool) else None


def _clean(a):
    """Trust boundary: the model's JSON -> only valid, bounded fields (anything else is dropped, never repaired by guessing)."""
    if not isinstance(a, dict) or a.get("visible") is False:
        return None
    w = a.get("wall") or {}
    mat = lambda v: v if v in MATERIALS else None  # noqa: E731
    out = {"obstructed": _frac(a.get("obstructed")) or 0.0, "confidence": _frac(a.get("confidence")) or 0.0, "evidence": str(a.get("evidence") or "")[:300],
           "storeys": a["storeys"] if isinstance(a.get("storeys"), int) and 1 <= a["storeys"] <= 5 else None,
           "wall": {"material": mat(w.get("material")), "color": _hex(w.get("color")), "plinth_color": _hex(w.get("plinth_color")),
                    "upper_material": mat(w.get("upper_material")), "upper_color": _hex(w.get("upper_color"))},
           "trim_color": _hex(a.get("trim_color")), "frame_color": _hex(a.get("frame_color"))}
    sh = a.get("shutters") or {}
    out["shutters"] = {"present": sh.get("present") if isinstance(sh.get("present"), bool) else None, "color": _hex(sh.get("color"))}
    r = a.get("roof") or {}
    flag = lambda v: v if isinstance(v, bool) else None  # noqa: E731
    out["roof"] = {"covering": r.get("covering") if r.get("covering") in COVERINGS else None, "color": _hex(r.get("color")),
                   "seen": _frac(r.get("seen")) or 0.0, "tile": r.get("tile") if r.get("tile") in TILES else None,
                   "pv": flag(r.get("pv")), "solar_thermal": flag(r.get("solar_thermal"))}
    rows = []
    for row in (a.get("rows") or [])[:5]:
        ws = []
        for x in (row or {}).get("windows") or []:
            cx, cw = _frac((x or {}).get("x")), _frac((x or {}).get("w"))
            if cx is None or not cw or cw < 0.015 or cw > 0.6:
                continue
            h = x.get("h")
            ws.append({"x": cx, "w": cw, "h": round(min(2.6, max(0.5, float(h))), 2) if isinstance(h, (int, float)) and not isinstance(h, bool) else None,
                       "kind": "french_door" if x.get("kind") == "french_door" else "window"})
        rows.append(sorted(ws, key=lambda q: q["x"]))
    out["rows"] = rows if any(rows) else None
    for k in ("door", "garage"):
        d = a.get(k)
        cx, cw = (_frac(d.get("x")), _frac(d.get("w"))) if isinstance(d, dict) else (None, None)
        out[k] = {"x": cx, "w": cw, "color": _hex(d.get("color"))} if cx is not None and cw and 0.02 <= cw <= 0.7 else None
    e = a.get("extras") or {}
    out["extras"] = {k: bool(e.get(k)) for k in ("porch", "balcony", "bay_window")} | {"dormers": e["dormers"] if isinstance(e.get("dormers"), int) and 0 <= e["dormers"] <= 8 else None}
    return out


def _rgb(h):
    return [int(h[i:i + 2], 16) for i in (1, 3, 5)]


def _mean_hex(vals, tol=70):
    """Average of colours that agree (RGB distance <= tol); None when the looks disagree or there is nothing."""
    vals = [v for v in vals if v]
    if len(vals) != RUNS:
        return None
    a, b = _rgb(vals[0]), _rgb(vals[1])
    if math.dist(a, b) > tol:
        return None
    return "#" + "".join(f"{round((p + q) / 2):02x}" for p, q in zip(a, b))


def _same(vals):
    return vals[0] if len(vals) == RUNS and vals[0] is not None and all(v == vals[0] for v in vals) else None


def merge(answers):
    """Independent looks -> one answer: a field survives only when all looks agree (categorical) or are close (colours, positions)."""
    ans = [a for a in (_clean(x) for x in answers) if a]
    if len(ans) < RUNS:
        return None
    g = lambda f: [f(a) for a in ans]  # noqa: E731
    out = {"confidence": min(g(lambda a: a["confidence"])), "obstructed": max(g(lambda a: a["obstructed"])), "evidence": ans[0]["evidence"],
           "storeys": _same(g(lambda a: a["storeys"])),
           "wall": {"material": _same(g(lambda a: a["wall"]["material"])), "color": _mean_hex(g(lambda a: a["wall"]["color"])),
                    "plinth_color": _mean_hex(g(lambda a: a["wall"]["plinth_color"])),
                    "upper_material": _same(g(lambda a: a["wall"]["upper_material"])), "upper_color": _mean_hex(g(lambda a: a["wall"]["upper_color"]))},
           "trim_color": _mean_hex(g(lambda a: a["trim_color"])), "frame_color": _mean_hex(g(lambda a: a["frame_color"])),
           "shutters": {"present": _same(g(lambda a: a["shutters"]["present"])), "color": _mean_hex(g(lambda a: a["shutters"]["color"]))},
           "roof": {"covering": _same(g(lambda a: a["roof"]["covering"])), "color": _mean_hex(g(lambda a: a["roof"]["color"])),
                    "seen": min(g(lambda a: a["roof"]["seen"])), "tile": _same(g(lambda a: a["roof"]["tile"])),
                    "pv": _same(g(lambda a: a["roof"]["pv"])), "solar_thermal": _same(g(lambda a: a["roof"]["solar_thermal"]))}}
    for k in ("door", "garage"):
        d = g(lambda a: a[k])
        out[k] = ({"x": round((d[0]["x"] + d[1]["x"]) / 2, 3), "w": round((d[0]["w"] + d[1]["w"]) / 2, 3), "color": _mean_hex([q["color"] for q in d])}
                  if all(d) and abs(d[0]["x"] - d[1]["x"]) < 0.12 else None)
    rows = g(lambda a: a["rows"])   # the window layout only when both looks count the same windows in every storey and place them within 12 % of the width
    out["rows"] = None
    if all(rows) and len(rows[0]) == len(rows[1]) and all(len(p) == len(q) for p, q in zip(*rows)) and \
            all(abs(p["x"] - q["x"]) < 0.12 for pr, qr in zip(*rows) for p, q in zip(pr, qr)):
        out["rows"] = [[{"x": round((p["x"] + q["x"]) / 2, 3), "w": round((p["w"] + q["w"]) / 2, 3), "kind": p["kind"],
                         "h": p["h"] if p["h"] == q["h"] else (round((p["h"] + q["h"]) / 2, 2) if p["h"] and q["h"] else None)} for p, q in zip(pr, qr)]
                       for pr, qr in zip(*rows)]
    out["extras"] = {k: _same(g(lambda a: a["extras"][k])) for k in ("porch", "balcony", "bay_window", "dormers")}
    out["layout_ok"] = bool(out["rows"]) and out["confidence"] >= LAYOUT_MIN_CONF and out["obstructed"] <= LAYOUT_MAX_OBSTRUCTED   # the viewer places windows / door / garage only then
    return out


def image_content(prompt, images):
    """Chat message content: the prompt and JPEG / PNG bytes as data URLs (shared with room.py)."""
    mime = lambda b: "image/png" if b[:4] == b"\x89PNG" else "image/jpeg"  # noqa: E731
    return [{"type": "text", "text": prompt}] + [
        {"type": "image_url", "image_url": {"url": f"data:{mime(b)};base64," + base64.b64encode(b).decode(), "detail": "high"}} for b in images]


async def ask_json(client, content, model=None, effort=None):
    """One vision call that must answer with a JSON object. `effort` ("low" | "medium" | "high") only where the model supports it."""
    key, model = config.require_key("OPENAI_API_KEY"), model or config.openai_model()
    body = {"model": model, "response_format": {"type": "json_object"}, "temperature": 0.4, "messages": [{"role": "user", "content": content}]}
    if effort:
        body["reasoning_effort"] = effort
    r = await client.post(OPENAI, headers={"Authorization": f"Bearer {key}"}, json=body)
    for bad in ("temperature", "reasoning_effort"):   # reasoning models only accept the default temperature; others have no effort setting
        if r.status_code == 400 and bad in r.text and bad in body:
            body.pop(bad)
            r = await client.post(OPENAI, headers={"Authorization": f"Bearer {key}"}, json=body)
    if r.is_error:
        raise RuntimeError(f"OpenAI HTTP {r.status_code}: {r.json().get('error', {}).get('message', '')}")
    return json.loads(r.json()["choices"][0]["message"]["content"])


async def analyse(client, images, model=None):
    """JPEG bytes of the same house (1-3 photos) -> {"answer": merged, "answers": raw looks, "model": ...}. Raises NoData when the house is not recognisable."""
    model = model or config.openai_model()
    content = image_content(PROMPT, images)
    looks = list(await asyncio.gather(*(ask_json(client, content, model) for _ in range(RUNS))))
    merged = merge(looks)
    if merged is None:
        raise NoData("The facade is not recognisable in the image (covered, too far away or no house in the centre)")
    if not merged["rows"] and merged["confidence"] >= LAYOUT_MIN_CONF and merged["obstructed"] <= LAYOUT_MAX_OBSTRUCTED:
        # a clear photo but the two reads count or place the windows differently: one more read, and the layout stands only if two of the three agree
        looks.append(await ask_json(client, content, model))
        for pair in ([looks[0], looks[2]], [looks[1], looks[2]]):
            alt = merge(pair)
            if alt and alt["rows"]:
                merged = {**merged, "rows": alt["rows"], "layout_ok": True, "layout_votes": "2 of 3"}
                break
    return {"answer": merged, "answers": looks, "model": model}


# ---------- Street View ----------

def _plan(geo, loc):
    """Camera look from the pano position at the building: heading, distance, field of view that frames the whole house."""
    ky, kx = 110540, 111320 * math.cos(math.radians(geo.lat))
    s, w, n, e = geo.hint or (geo.lat - 8e-5, geo.lng - 8e-5, geo.lat + 8e-5, geo.lng + 8e-5)
    dy, dx = ((s + n) / 2 - loc["lat"]) * ky, ((w + e) / 2 - loc["lng"]) * kx
    dist = math.hypot(dx, dy)
    width = max((n - s) * ky, (e - w) * kx)
    fov = min(100, max(40, 2 * math.degrees(math.atan(width * 0.62 / max(dist, 6)))))
    return {"heading": round((math.degrees(math.atan2(dx, dy)) + 360) % 360, 1), "dist": round(dist, 1), "fov": round(fov)}


async def streetview(client, geo, at=None, skip=(), radius=MAX_DIST_M, veto=None):
    """-> ([jpeg bytes], camera, pano). Fetched only to be analysed, never stored. `at` = (lat, lng) to look for the pano there instead of at the house; `skip` = pano ids not wanted;
    `veto(loc, camera)` = a reason (str) to refuse the pano before any image is fetched."""
    key = config.require_key("GOOGLE_MAPS_API_KEY")
    lat, lng = at or (geo.lat, geo.lng)
    m = (await client.get(META, params={"location": f"{lat},{lng}", "radius": radius, "source": "outdoor", "key": key})).json()
    if m.get("status") != "OK":
        raise NoData(f"No Street View within {MAX_DIST_M} m ({m.get('status')})")
    if m.get("pano_id") in skip:
        raise NoData("Same Street View pano as the first vantage point")
    loc = m["location"]
    cam = _plan(geo, loc)
    if cam["dist"] < 6 or cam["dist"] > MAX_DIST_M:
        raise NoData(f"Street View position is {cam['dist']} m from the building: no usable view of the facade")
    if veto and (why := veto(loc, cam)):
        raise NoData(f"Street View position refused: {why}")
    cam["roof_pitch"] = round(min(ROOF_PITCH_MAX, max(ROOF_PITCH_MIN, math.degrees(math.atan((ROOF_AIM_M - CAM_H_M) / cam["dist"])))))

    async def shot(pitch):
        r = await client.get(IMAGE, params={"size": "640x480", "pano": m["pano_id"], "heading": cam["heading"], "pitch": pitch, "fov": cam["fov"], "source": "outdoor", "key": key})
        ok = r.status_code == 200 and r.headers.get("content-type", "").startswith("image/")
        return r.content if ok else (None, r.status_code)

    front, up = await asyncio.gather(shot(8), shot(cam["roof_pitch"]))   # facade, and the same view tilted up so the roof is in the frame
    if isinstance(front, tuple):
        raise NoData(f"Street View image not available (HTTP {front[1]})")
    return [front] + ([up] if isinstance(up, bytes) else []), {"lat": round(loc["lat"], 6), "lng": round(loc["lng"], 6), **cam}, \
        {"id": m["pano_id"], "date": m.get("date"), "copyright": m.get("copyright")}


def enabled():
    return os.getenv("MAPS_STREETVIEW", "1") != "0"


def _centre(geo):
    s, w, n, e = geo.hint or (geo.lat, geo.lng, geo.lat, geo.lng)
    return (s + n) / 2, (w + e) / 2


def _blocked(loc, geo, viz):
    """True when a neighbouring building footprint (LoD2) lies between the pano and the house: the photo would show that one, not the target. Any footprint counts, garages too: for another
    side of the house we would rather skip than read the neighbour's windows."""
    from shapely.geometry import LineString, Polygon
    ky, kx = 110540, 111320 * math.cos(math.radians(geo.lat))
    xy = lambda ring: [((x - geo.lng) * kx, (y - geo.lat) * ky) for x, y in ring]  # noqa: E731
    target = Polygon(xy(viz["target"][0])).centroid
    line = LineString([((loc["lng"] - geo.lng) * kx, (loc["lat"] - geo.lat) * ky), (target.x, target.y)])
    return any(line.intersects(Polygon(xy(r[0])).buffer(-0.5)) for r in viz["neighbours"] if r)


async def _sides(client, geo, looks, viz):
    """Panos that see the house from another direction than the views taken (a corner house's second street): [(images, camera, pano)] with a free line of sight, else []."""
    if not viz:
        return []
    heads, ids = [c["heading"] for _, c, _ in looks], {p["id"] for _, _, p in looks}
    turn = lambda a, b: abs((a - b + 180) % 360 - 180)  # noqa: E731
    ky, (clat, clng) = 110540, _centre(geo)
    kx = 111320 * math.cos(math.radians(clat))

    def veto(loc, cam):
        if min(turn(cam["heading"], h) for h in heads) < MIN_TURN_DEG:
            return "same side as a view already taken"
        return "another building is in the line of sight" if _blocked(loc, geo, viz) else None

    async def probe(quarter):
        b = math.radians(looks[0][1]["heading"] + 180 + quarter)         # bearing from the house: 90 / 180 / 270 deg away from the first pano
        try:
            return await streetview(client, geo, (clat + SIDE_PROBE_M * math.cos(b) / ky, clng + SIDE_PROBE_M * math.sin(b) / kx), ids, SIDE_RADIUS_M, veto)
        except Exception:  # noqa: BLE001 - no pano there, or one that does not qualify
            return None
    out = []
    for g in [g for g in await asyncio.gather(*(probe(q) for q in (90, 180, 270))) if g]:
        if all(turn(g[1]["heading"], o[1]["heading"]) >= MIN_TURN_DEG for o in out):   # two probes can find the same street
            out.append(g)
    return out[:MAX_SIDES]


# What the clearer view could not see is taken from the other view; the layout (positions, door, garage) is camera-bound and stays with the clearer one.
FILL = [("storeys",), ("wall", "material"), ("wall", "color"), ("wall", "plinth_color"), ("wall", "upper_material"), ("wall", "upper_color"), ("trim_color",), ("frame_color",),
        ("shutters", "present"), ("shutters", "color"), ("roof", "covering"), ("roof", "color"), ("roof", "tile"), ("roof", "pv"), ("roof", "solar_thermal")]
CHECKED = {("storeys",), ("roof", "covering"), ("roof", "tile"), ("roof", "pv"), ("roof", "solar_thermal")}   # these feed checklist suggestions: two views that disagree say nothing


def _at(a, path):
    for k in path[:-1]:
        a = a[k]
    return a, path[-1]


def combine(best, others):
    """Clearer look + the other looks -> `best` with its gaps filled (colours, materials, roof facts) from looks that are confident enough (MIN_CONF).
    A fact that decides a checklist suggestion (storeys, roof covering / tile, PV, solar thermal) and is read differently in two views becomes unknown."""
    out = copy.deepcopy(best)
    out["filled"] = []
    for o in others:
        if o["confidence"] < MIN_CONF:
            continue
        for path in FILL:
            (mine, k), (other, _) = _at(out, path), _at(o, path)
            theirs = other[k]
            if theirs is None:
                continue
            if mine[k] is None and path not in out["filled"]:
                mine[k] = theirs
                out["filled"].append(path)
            elif mine[k] is not None and mine[k] != theirs and path in CHECKED:
                mine[k] = None
    out["filled"] = [".".join(p) for p in out["filled"] if _at(out, p)[0][p[-1]] is not None]
    return out


async def fetch(client, geo):
    """Module entry for the dossier: Street View -> facade attributes (raw["facade"]), or NoData with the reason."""
    if not enabled():
        raise NoData("Street View facade analysis is switched off (MAPS_STREETVIEW=0)")
    looks = [await streetview(client, geo)]
    ky, kx = 110540, 111320 * math.cos(math.radians(geo.lat))
    along = math.radians(looks[0][1]["heading"] + 90)                    # the street runs across the line of sight
    for sign in (1, -1):                                                 # a second vantage point: trees and cars that hide the facade from one pano often do not from the next
        at = (looks[0][1]["lat"] + sign * OFFSET_M * math.cos(along) / ky, looks[0][1]["lng"] + sign * OFFSET_M * math.sin(along) / kx)
        try:
            looks.append(await streetview(client, geo, at, {looks[0][2]["id"]}))
            break
        except Exception:  # noqa: BLE001 - best effort, the first vantage point stands
            continue
    try:
        viz = (await buildings.fetch(client, geo))["viz"]                  # the neighbours, to know whether anything stands in the line of sight (LoD2 imported for the area)
    except Exception:  # noqa: BLE001 - no footprints: no other sides, the street side is unaffected
        viz = None
    sides = await _sides(client, geo, looks, viz)
    res = await asyncio.gather(*(analyse(client, imgs) for imgs, _, _ in looks + sides), return_exceptions=True)
    res, side_res = res[:len(looks)], res[len(looks):]
    ok = [(r, cam, pano) for r, (_, cam, pano) in zip(res, looks) if isinstance(r, dict)]
    quality = lambda t: (t[0]["answer"]["layout_ok"], t[0]["answer"]["confidence"] * (1 - t[0]["answer"]["obstructed"]))  # noqa: E731
    candidates = []
    if ok:
        r, cam, pano = max(ok, key=quality)
        # Only the original same-side views may fill each other's gaps; another roof slope's absence is not a contradiction.
        candidates.append(({**r, "answer": combine(r["answer"], [x["answer"] for x, _, p in ok if p is not pano])}, cam, pano))
    side_ok = [(r, cam, pano) for r, (_, cam, pano) in zip(side_res, sides) if isinstance(r, dict)]
    candidates.extend(side_ok)
    if not candidates:
        raise res[0]                                                     # no vantage point gave a usable look: the first one's reason
    r, cam, pano = max(candidates, key=quality)
    other = []
    ids, heads = {pano["id"]}, [cam["heading"]]
    for x, c, p in candidates:
        if x["answer"]["layout_ok"] and p["id"] not in ids and all(abs((c["heading"] - h + 180) % 360 - 180) >= MIN_TURN_DEG for h in heads):
            other.append({"camera": c, "pano": p, "answer": x["answer"]})
            ids.add(p["id"])
            heads.append(c["heading"])
    return {"source": "streetview", "camera": cam, "pano": pano, **r, "sides": other,
            "vantages": [{"pano": p["id"], "date": p.get("date"), "heading": c["heading"], "confidence": x["answer"]["confidence"],
                          "obstructed": x["answer"]["obstructed"], "layout_ok": x["answer"]["layout_ok"], "chosen": p is pano} for x, c, p in ok + side_ok]}


# ---------- checklist items from the street-side look ----------
# Street View never fills an item on its own: it only sees the street-facing side. It suggests a value where an item is empty, backs up or
# contradicts what the aerial sources said, and adds facade facts to the building info. A "No" from the street proves nothing about the hidden slope.
SEEN_MIN = 0.3            # share of the roof the photo must show before a roof item is judged from it
MIN_CONF = 0.4            # below this the whole look is ignored
NON_TILE = ("slate", "shingle", "metal", "flat")


def _tile(r):
    if r["covering"] in NON_TILE:
        return "Other" if r["tile"] in (None, "Other") else None   # a tile shape on a slate roof contradicts itself: say nothing
    return r["tile"]


def _put(items, old, new):
    """Replace `old` by `new` in the list, or append when the item does not exist yet."""
    if old is None:
        items.append(new)
    else:
        items[items.index(old)] = new


def _corroborate(items, short, answer, ev, what, conf, bump=False):
    """Street-side value for an item an aerial source may already have answered: no value -> suggestion, same -> more evidence, different -> conflict."""
    cur = next((i for i in items if i["item_id"] == fid(short)), None)
    have = cur and cur["value"] and cur["value"].get("text")
    if not have:
        value, _ = radio_opt(short, answer)
        new = item(short, value, "needs_human", conf, ev, f"{what}: suggestion {answer}, seen from the street side only. Please confirm on site.")
        _put(items, cur, new)
        return
    if have == answer:
        cur["evidence"] += ev
        if cur["status"] == "filled":
            cur["confidence"] = max(cur["confidence"], HIGH)
        elif bump:
            cur["confidence"] = max(cur["confidence"] or 0, GOOD)
        cur["note"] += f" {what} agrees."
    else:
        cur["evidence"] += [{**e, "supports": False} for e in ev]
        cur.update(status="conflict", reason="sources_disagree", confidence=min(cur["confidence"] or LOW, LOW))
        cur["note"] += f" Conflict: {what} says {answer}, the other source says {have}."


def _facts(a):
    """Agreed facade facts as one line; nothing negative ('no garage') because the looks only see the front."""
    w, e = a["wall"], a["extras"]
    mat = w["material"] and (f"{w['upper_material']} over {w['material']}" if w["upper_material"] else w["material"])
    parts = [mat, a["storeys"] and f"{a['storeys']} levels visible above the street", a["garage"] and "garage in the front facade",
             a["shutters"]["present"] and "shutters", e["porch"] and "porch", e["balcony"] and "balcony", e["bay_window"] and "bay window",
             e["dormers"] and f"{e['dormers']} dormers"]
    return ", ".join(p for p in parts if p)


def apply(items, raw):
    """raw["facade"] -> updates the items in place (tile type, existing PV, solar thermal, building info)."""
    fac = raw.get("facade") or {}
    a = fac.get("answer")
    if not a or a["confidence"] < MIN_CONF:
        return
    date = (fac.get("pano") or {}).get("date")
    what = f"Street View{f' ({date})' if date else ''}"
    conf = MEDIUM if a["confidence"] >= LAYOUT_MIN_CONF and a["obstructed"] <= LAYOUT_MAX_OBSTRUCTED else LOW
    r = a["roof"]
    if r["seen"] >= SEEN_MIN:
        tile = _tile(r)
        t = next((i for i in items if i["item_id"] == fid("d9a11fbf")), None)
        if tile and not (t and t["status"] == "filled"):   # filled = measured flat roof, nothing to add
            _corroborate(items, "d9a11fbf", tile, [maps("streetview:facade.roof.tile", tile)], what, conf, bump=True)
        if r["pv"]:
            _corroborate(items, "0c08e347", "Yes", [maps("streetview:facade.roof.pv", "modules on the street-facing roof")], what, conf)
        if r["solar_thermal"]:
            _corroborate(items, "1de0a7b5", "Yes", [maps("streetview:facade.roof.solar_thermal", "collectors on the street-facing roof")], what, conf)
    facts = _facts(a)
    info = next((i for i in items if i["item_id"] == fid("c492d8da")), None)
    if facts:
        line, ev = f"- Facade ({what} estimate): {facts}", [maps("streetview:facade", facts)]
        if info and info["value"]:
            info["value"]["text"] += "\n" + line
            info["evidence"] += ev
            floors = ((raw.get("buildings") or {}).get("building") or {}).get("floors")
            if a["storeys"] and floors and abs(a["storeys"] - floors) >= 1:
                info["note"] += f" Street View counts {a['storeys']} levels, LoD2 {floors} storeys: check basement and attic."
        else:
            new = item("c492d8da", freetext(line), "needs_human", conf, ev, f"{what} estimate only, no building data from other sources.")
            _put(items, info, new)


if __name__ == "__main__":
    import httpx

    async def main(paths):
        async with httpx.AsyncClient(timeout=120) as c:
            r = await analyse(c, [open(p, "rb").read() for p in paths])
        print(json.dumps(r["answer"], indent=1))

    asyncio.run(main(sys.argv[1:]))
