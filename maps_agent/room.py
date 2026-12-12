"""Room (or floor plan) from photos, for the 3D room view: size, openings, floor and wall colours and the furniture and fittings, read by a vision model.

Two modes with one output shape, `{"kind", "rooms": [room], ...}`:
- "room": 1-4 photos of ONE room -> one room with its items (sofa, bed, kitchen units, boiler, meter cabinet, ...), metres in the frame of the main photo.
- "plan": a photo / scan of a floor plan (Grundriss, Bauplan) -> every room as a rectangle with its doors and windows, no furniture.
Building plans of existing houses are not public in Bavaria (only owner, parties to the proceeding or with a legal interest, via the Lokalbaukommission), so the
installer or the customer supplies the plan; this module only reads what they upload.

Everything is an estimate. Two independent looks are merged: a value both agree on is averaged, anything seen by one look only is kept but marked `agreed: false`
(the viewer draws it as a ghost), never silently trusted. Sizes come from scale cues (door 2.0 m, ceiling ~2.5 m), so the result is labelled approximate.
No personal data is sent: the images and a fixed prompt. CLI: python -m maps_agent.room [--plan] photo.jpg [more.jpg ...]
"""
import asyncio
import json
import sys

from . import config
from .contract import NoData
from .facade import HEX, ask_json, image_content

RUNS = 2
MAX_IMAGES = 4
TIMEOUT_S = 150
EFFORT = "low"   # reading furniture off a photo needs little reasoning; keeps a call at about half a minute
KINDS = ["sofa", "armchair", "bed", "table", "desk", "chair", "shelf", "wardrobe", "cabinet", "counter", "tv", "lamp", "plant", "rug", "curtain", "radiator",
         "fridge", "stove", "sink", "toilet", "bathtub", "shower", "washer", "boiler", "water_tank", "heat_pump", "meter_cabinet", "fuse_box", "stairs",
         "fireplace", "mirror", "picture", "ceiling_lamp", "box", "cylinder"]
OPEN_KINDS = ["window", "door", "french_door", "opening"]
WALLS = ["back", "left", "right", "front"]
FLOORS = ["plank", "tile", "carpet", "concrete", "stone", "other"]
ROOM_TYPES = ["living", "bedroom", "kitchen", "dining", "bath", "hall", "office", "utility", "technical", "garage", "other"]
LICENSE = "Room model: estimated by an OpenAI vision model from the supplied images (sizes from scale cues), suggestion only"

_FRAME = """Frame of a single room: stand in the middle of the FRONT wall (the wall behind the camera of the main photo) and look at the BACK wall.
x grows to the right (0 = left wall), z grows towards you (0 = back wall). Metres. A wall opening's `at` is the coordinate of its centre along that wall: its x for the back and front walls, its z for the left and right walls."""

PROMPT_ROOM = """You see photo(s) of ONE room. Describe it so a 3D model of the room can be built. Answer with JSON only, exactly this shape (null for a detail you cannot see; never invent furniture in parts of the room no photo shows; but room w, d and h are ALWAYS numbers, estimate them from scale cues even when part of the room is outside the photos, and say so in `unseen`):
{"visible": true/false, "confidence": 0..1,
 "room": {"type": one of %s, "w": metres left to right, "d": metres back to front, "h": ceiling height in metres,
   "floor": {"material": one of %s, "color": "#rrggbb"}, "wall_color": "#rrggbb", "ceiling_color": "#rrggbb",
   "openings": [{"wall": one of %s, "kind": one of %s, "at": m, "w": m, "h": m, "sill": metres above the floor, "color": "#rrggbb" (frame or leaf)}],
   "items": [{"kind": one of %s, "label": short text, "x": m centre, "z": m centre, "w": m across its front, "d": m deep, "h": m high, "y": m above the floor (0 if it stands on the floor; wall pictures, mirrors, wall units higher),
              "facing": "front"|"back"|"left"|"right" (the side its front points to: a sofa's seat side, a bed's foot, a cabinet's doors), "color": "#rrggbb", "accent": "#rrggbb" or null}]},
 "unseen": "what you could not see (one sentence)"}
%s
Scale cues: a door is about 2.0 m high and 0.9 m wide, a ceiling about 2.5 m, a sofa 2.0 m long, a bed 1.4-2.0 m wide, kitchen units 0.6 m deep and 0.9 m high.
List every piece of furniture and fitting you can see: seating, beds, tables, storage, TV, lamps, plants, rugs, curtains, radiators, kitchen units and appliances, bathroom fixtures, heating and electrical equipment
(boiler, tank, heat pump, meter cabinet = Zaehlerschrank, fuse box). A lamp or ceiling fan hanging from the ceiling is a `ceiling_lamp`. Use the closest kind; kitchen unit runs are one `counter`, a kitchen island is a `counter`. Colours are the real colours in daylight.""" % (
    ROOM_TYPES, FLOORS, WALLS, OPEN_KINDS, KINDS, _FRAME)

PROMPT_PLAN = """You see a floor plan (Grundriss / Bauplan, a drawing, scan or photo of one level of a building). Answer with JSON only, exactly this shape (null for anything you cannot read):
{"visible": true/false, "confidence": 0..1, "scale": "printed" (dimensions or a scale bar are legible) | "estimated" (you scaled by door widths of 0.9 m),
 "rooms": [{"name": "label on the plan or null", "type": one of %s, "x": m, "z": m, "w": m, "d": m, "h": ceiling height or null,
            "openings": [{"wall": one of %s, "kind": one of %s, "at": m, "w": m}]}],
 "unseen": "what you could not read (one sentence)"}
Frame: the top-left outer corner of the plan is (0, 0); x grows to the right, z grows DOWN the page, metres. Every room is an axis-aligned rectangle (x, z) = its top-left corner (use the bounding rectangle of L-shaped rooms).
Wall names for a room's openings: back = its top wall, front = bottom, left, right. `at` = metres from the left end (top end for left / right walls) to the opening's centre.
Prefer printed dimensions and areas (m2) over estimates. Rooms must not overlap. Do not invent rooms, doors or windows you cannot see on the plan.""" % (ROOM_TYPES, WALLS, OPEN_KINDS)


def _num(v, lo, hi):
    return round(min(hi, max(lo, float(v))), 2) if isinstance(v, (int, float)) and not isinstance(v, bool) else None


def _hex(v):
    return v.lower() if isinstance(v, str) and HEX.match(v) else None


def _clean_open(o, wd, wdepth):
    if not isinstance(o, dict) or o.get("wall") not in WALLS or o.get("kind") not in OPEN_KINDS:
        return None
    L = wd if o["wall"] in ("back", "front") else wdepth
    at, w, h = _num(o.get("at"), 0, L), _num(o.get("w"), 0.4, 5.5), _num(o.get("h"), 0.5, 3.0)
    if at is None or w is None:
        return None
    kind = o["kind"]
    return {"wall": o["wall"], "kind": kind, "at": at, "w": w, "h": h or (2.0 if kind != "window" else 1.3),
            "sill": _num(o.get("sill"), 0, 2.0) if kind == "window" else 0.0, "color": _hex(o.get("color")), "agreed": True}


def _clean_item(it, w, d):
    if not isinstance(it, dict) or it.get("kind") not in KINDS:
        return None
    x, z, iw, idp, ih = (_num(it.get(k), lo, hi) for k, lo, hi in (("x", 0, w), ("z", 0, d), ("w", 0.03, 8), ("d", 0.01, 8), ("h", 0.01, 3.2)))
    if None in (x, z, iw, idp, ih):
        return None
    return {"kind": it["kind"], "label": str(it.get("label") or "")[:40], "x": x, "z": z, "w": iw, "d": idp, "h": ih, "y": _num(it.get("y"), 0, 2.8) or 0.0,
            "facing": it["facing"] if it.get("facing") in WALLS else "front", "color": _hex(it.get("color")), "accent": _hex(it.get("accent")), "agreed": True}


def _clean_room(r, plan):
    """Trust boundary: the model's JSON -> bounded numbers, known kinds, colours as hex; anything else is dropped, never repaired by guessing."""
    if not isinstance(r, dict):
        return None
    w, d = _num(r.get("w"), 1.0, 30), _num(r.get("d"), 1.0, 30)
    if w is None or d is None:
        return None
    fl = r.get("floor") or {}
    out = {"type": r.get("type") if r.get("type") in ROOM_TYPES else "other", "name": str(r.get("name") or "")[:40] or None, "w": w, "d": d, "h": _num(r.get("h"), 2.0, 5.0),
           "x": _num(r.get("x"), 0, 200) or 0.0 if plan else 0.0, "z": _num(r.get("z"), 0, 200) or 0.0 if plan else 0.0,
           "floor": {"material": fl.get("material") if fl.get("material") in FLOORS else None, "color": _hex(fl.get("color"))},
           "wall_color": _hex(r.get("wall_color")), "ceiling_color": _hex(r.get("ceiling_color")), "agreed": True}
    ops = [_clean_open(o, w, d) for o in (r.get("openings") or [])[:30]]
    out["openings"] = [o for o in ops if o]
    its = [] if plan else [_clean_item(i, w, d) for i in (r.get("items") or [])[:70]]
    out["items"] = [i for i in its if i]
    return out


def _clean(a, plan):
    if not isinstance(a, dict) or a.get("visible") is False:
        return None
    rooms = a.get("rooms") if plan else [a.get("room")]
    rs = [x for x in (_clean_room(r, plan) for r in (rooms or [])[:25]) if x]
    return {"confidence": _num(a.get("confidence"), 0, 1) or 0.0, "unseen": str(a.get("unseen") or "")[:300], "scale": a.get("scale") if a.get("scale") in ("printed", "estimated") else None,
            "rooms": rs} if rs else None


def _iou(a, b):
    ox = min(a["x"] + a["w"] / 2, b["x"] + b["w"] / 2) - max(a["x"] - a["w"] / 2, b["x"] - b["w"] / 2)
    oz = min(a["z"] + a["d"] / 2, b["z"] + b["d"] / 2) - max(a["z"] - a["d"] / 2, b["z"] - b["d"] / 2)
    inter = max(0, ox) * max(0, oz)
    return inter / (a["w"] * a["d"] + b["w"] * b["d"] - inter) if inter else 0.0


def _avg(*v):
    v = [x for x in v if x is not None]
    return round(sum(v) / len(v), 2) if v else None


def _col(a, b):
    if a and b:
        ra, rb = [int(a[i:i + 2], 16) for i in (1, 3, 5)], [int(b[i:i + 2], 16) for i in (1, 3, 5)]
        return "#" + "".join(f"{round((p + q) / 2):02x}" for p, q in zip(ra, rb)) if sum(abs(p - q) for p, q in zip(ra, rb)) < 150 else a
    return a or b


def _match(A, B, close, mix):
    """Pair items of two looks (same kind, `close`); pairs are mixed into one agreed item, the rest stay single-look items (agreed False)."""
    out, used = [], set()
    for a in A:
        j = next((k for k, b in enumerate(B) if k not in used and close(a, b)), None)
        if j is None:
            out.append({**a, "agreed": False})
        else:
            used.add(j)
            out.append(mix(a, B[j]))
    for k, b in enumerate(B):
        if k not in used and not any(close(o, b) for o in out):   # a leftover that overlaps an item already kept is the same object seen twice
            out.append({**b, "agreed": False})
    return out


def _mix_item(a, b):
    return {**a, **{k: _avg(a[k], b[k]) for k in ("x", "z", "w", "d", "h", "y")}, "color": _col(a["color"], b["color"]), "accent": _col(a["accent"], b["accent"]),
            "facing": a["facing"] if a["facing"] == b["facing"] else a["facing"], "agreed": True}


def _mix_open(a, b):
    return {**a, **{k: _avg(a[k], b[k]) for k in ("at", "w", "h", "sill")}, "agreed": True}


def _close_item(a, b):
    return a["kind"] == b["kind"] and (_iou(a, b) > 0.2 or (abs(a["x"] - b["x"]) ** 2 + abs(a["z"] - b["z"]) ** 2) ** 0.5 <= 0.9)


def _close_open(a, b):
    return a["wall"] == b["wall"] and a["kind"] == b["kind"] and abs(a["at"] - b["at"]) <= 0.8


def _mix_room(a, b):
    ok = all(abs(a[k] - b[k]) <= 0.3 * max(a[k], b[k]) for k in ("w", "d"))
    r = {**a, "w": _avg(a["w"], b["w"]), "d": _avg(a["d"], b["d"]), "h": _avg(a["h"], b["h"]), "x": _avg(a["x"], b["x"]), "z": _avg(a["z"], b["z"]), "agreed": ok,
         "floor": {"material": a["floor"]["material"] if a["floor"]["material"] == b["floor"]["material"] else a["floor"]["material"] or b["floor"]["material"],
                   "color": _col(a["floor"]["color"], b["floor"]["color"])},
         "wall_color": _col(a["wall_color"], b["wall_color"]), "ceiling_color": _col(a["ceiling_color"], b["ceiling_color"])}
    r["openings"] = _match(a["openings"], b["openings"], _close_open, _mix_open)
    r["items"] = _match(a["items"], b["items"], _close_item, _mix_item)
    return r


def merge(answers, plan=False):
    """Two independent looks -> one answer with `agreed` flags per room, opening and item. None when fewer than RUNS looks recognise a room."""
    ans = [a for a in (_clean(x, plan) for x in answers) if a]
    if not ans:
        return None
    if len(ans) < RUNS:   # one look only: everything is unconfirmed (drawn as a ghost), nothing is dropped
        r = ans[0]
        for room in r["rooms"]:
            room["agreed"] = False
            for k in ("openings", "items"):
                room[k] = [{**i, "agreed": False} for i in room[k]]
        return {"rooms": r["rooms"], "confidence": r["confidence"], "unseen": r["unseen"], "scale": r["scale"] or "estimated",
                "stats": {"items": sum(len(x["items"]) for x in r["rooms"]), "agreed": 0, "rooms": len(r["rooms"])}}
    A, B = ans[0], ans[1]
    if plan:   # rooms are matched by overlap of their rectangles
        ra = lambda r: {**r, "x": r["x"] + r["w"] / 2, "z": r["z"] + r["d"] / 2}  # noqa: E731  (centre form for _iou)
        rooms = _match(A["rooms"], B["rooms"], lambda p, q: _iou(ra(p), ra(q)) > 0.4, lambda p, q: {**_mix_room(p, q), "agreed": True})
        for r in rooms:   # _mix_room works on corner x/z and keeps the average; single-look rooms keep their own
            r["agreed"] = bool(r.get("agreed"))
    else:
        rooms = [_mix_room(A["rooms"][0], B["rooms"][0])]
    n = [i for r in rooms for i in r["items"]]
    return {"rooms": rooms, "confidence": min(A["confidence"], B["confidence"]), "unseen": A["unseen"], "scale": A["scale"] if A["scale"] == B["scale"] else "estimated",
            "stats": {"items": len(n), "agreed": sum(i["agreed"] for i in n), "rooms": len(rooms)}}


async def analyse(client, images, plan=False, model=None):
    """JPEG / PNG bytes -> {"kind", "answer": merged, "answers": raw looks, "model"}. Raises NoData when no room / plan is recognisable."""
    if not images or len(images) > MAX_IMAGES:
        raise NoData(f"Send 1 to {MAX_IMAGES} images")
    model = model or config.openai_model()
    content = image_content(PROMPT_PLAN if plan else PROMPT_ROOM, images)
    looks = await asyncio.gather(*(ask_json(client, content, model, EFFORT) for _ in range(RUNS)))
    merged = merge(looks, plan)
    if merged is None:
        raise NoData("No room recognisable in the images" if not plan else "No floor plan recognisable in the image")
    return {"kind": "plan" if plan else "room", "answer": merged, "answers": looks, "model": model, "license": LICENSE}


async def run(images, plan=False):
    """Entry for the API routes: decoded image bytes -> analyse() with its own HTTP client (the key stays on the server)."""
    import httpx
    try:
        async with httpx.AsyncClient(timeout=120) as c:
            return await asyncio.wait_for(analyse(c, images, plan), TIMEOUT_S)
    except asyncio.TimeoutError:
        raise NoData(f"Room analysis timed out after {TIMEOUT_S} s") from None


if __name__ == "__main__":
    args = sys.argv[1:]
    plan = "--plan" in args
    paths = [a for a in args if a != "--plan"]
    print(json.dumps(asyncio.run(run([open(p, "rb").read() for p in paths], plan))["answer"], indent=1))
