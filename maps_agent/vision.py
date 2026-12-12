"""Aerial image + OpenAI vision -> tile type (d9a11fbf), solar thermal (1de0a7b5), and a PV sighting for the existing-PV item.

Image: Google Solar Data Layers RGB (about 10 cm/pixel, allowed in the EEA), centred on the building from the Solar box;
fallback DOP20 (20 cm/pixel, Bavaria, WMS without key). The tile type stays a suggestion (the shape is hard to see from above);
solar thermal "No" counts as filled only when the model is sure on the sharper Solar image. Needs OPENAI_API_KEY and OPENAI_MODEL.
Street View is deliberately not used (terms of use unclear).
"""
import asyncio
import base64
import io
import json
import math

from PIL import Image

from . import config
from .contract import GOOD, LOW, MEDIUM, NoData, derived, maps, missing, radio_opt, settle, item

DOP = "https://geoservices.bayern.de/od/wms/dop/v1/dop20"
LAYERS = "https://solar.googleapis.com/v1/dataLayers:get"
OPENAI = "https://api.openai.com/v1/chat/completions"
ITEMS = ("d9a11fbf", "1de0a7b5")
LICENSE = "Aerial images: Google Solar API Data Layers; © Bayerische Vermessungsverwaltung (LDBV), DOP20, CC BY 4.0; analysis: OpenAI model, suggestion only"
PX = 800  # long image side in pixels for the DOP20 fallback
TILES = ["Beaver tail", "Flat tile", "Pantile", "Frankfurt pan tile", "Other"]
PROMPT = ("Vertical aerial image of one house (the building in the centre). Answer with JSON only: "
          '{"tile_type": one of %s or null, "tile_confidence": 0..1, "tile_color": text, '
          '"solar_thermal": true/false/null, "solar_thermal_confidence": 0..1, '
          '"pv_visible": true/false/null, "pv_confidence": 0..1, "evidence": short text, "roof_visible": true/false}. '
          "Every *_confidence says how sure you are of YOUR ANSWER (1 = certain), also when the answer is false or null, not the probability of true. "
          "solar_thermal means thermal collectors for hot water (usually 1-3 small panels, often with a tank symbol or pipes), NOT photovoltaic. "
          "pv_visible means photovoltaic modules (dark blue or black grid-patterned rectangles on the roof). "
          "A uniformly dark roof covering (slate, dark tiles, bitumen) is NOT photovoltaic: PV shows a regular grid of cell lines or module frames, "
          "often only on part of the roof, with edges brighter than the surrounding roof. Slate, metal, shingles, green roofs or flat roofs are tile_type Other. "
          "Look at the whole roof, including dormers and garage roofs of this property. Use null and a low confidence when unsure.") % TILES


async def _solar_rgb(client, geo):
    """Solar Data Layers RGB around the building -> JPEG bytes, or None when unavailable."""
    s, w, n, e = geo.view_bbox()
    ky, kx = 110540, 111320 * math.cos(math.radians(geo.lat))
    radius = min(100, math.ceil(max((n - s) * ky, (e - w) * kx) / 2))
    r = await client.get(LAYERS, params={"location.latitude": (s + n) / 2, "location.longitude": (w + e) / 2, "radiusMeters": radius,
                                         "view": "IMAGERY_LAYERS", "requiredQuality": "HIGH", "pixelSizeMeters": 0.1,
                                         "key": config.require_key("GOOGLE_MAPS_API_KEY")})
    if r.status_code != 200:
        return None
    t = await client.get(r.json()["rgbUrl"] + "&key=" + config.require_key("GOOGLE_MAPS_API_KEY"))  # url already has ?id=: params= would drop it
    if t.status_code != 200:
        return None
    buf = io.BytesIO()
    Image.open(io.BytesIO(t.content)).convert("RGB").save(buf, "JPEG", quality=90)
    return buf.getvalue()


async def _dop20(client, geo):
    s_, w_, n_, e_ = geo.view_bbox()
    ratio = ((e_ - w_) * math.cos(math.radians(geo.lat))) / (n_ - s_)  # width/height in metres
    wpx, hpx = (PX, round(PX / ratio)) if ratio >= 1 else (round(PX * ratio), PX)
    img = await client.get(DOP, params={
        "SERVICE": "WMS", "VERSION": "1.3.0", "REQUEST": "GetMap", "LAYERS": "by_dop20c", "STYLES": "", "CRS": "EPSG:4326",
        "BBOX": f"{s_},{w_},{n_},{e_}", "WIDTH": wpx, "HEIGHT": hpx, "FORMAT": "image/jpeg"})
    img.raise_for_status()
    if not img.headers.get("content-type", "").startswith("image/"):
        raise RuntimeError("DOP20 returned no image")
    return img.content


ST_NO_MIN = 0.85  # solar thermal "No" is filled only at this confidence (both runs)
RUNS = 2  # independent looks; a fact only counts when they agree


def _agree(answers):
    """Merge independent model answers: a field is kept only when all runs agree, with the lowest confidence; otherwise null / 0."""
    out = dict(answers[0])
    for fld, conf in (("tile_type", "tile_confidence"), ("solar_thermal", "solar_thermal_confidence"), ("pv_visible", "pv_confidence")):
        vals = [a.get(fld) for a in answers]
        if len({json.dumps(v) for v in vals}) > 1:
            out[fld], out[conf] = None, 0
        else:
            out[conf] = min(a.get(conf) or 0 for a in answers)
    out["roof_visible"] = all(a.get("roof_visible") is not False for a in answers)
    return out


async def fetch(client, geo):
    key, model = config.require_key("OPENAI_API_KEY"), config.openai_model()
    img, source = await _solar_rgb(client, geo) if geo.hint else None, "solar_rgb"
    if img is None:
        if not geo.in_bavaria:
            raise NoData("No Solar RGB image and the address is not in Bavaria (no DOP20 fallback)")
        img, source = await _dop20(client, geo), "dop20"
    uri = "data:image/jpeg;base64," + base64.b64encode(img).decode()
    async def ask():
        body = {"model": model, "response_format": {"type": "json_object"}, "temperature": 0.7,
                "messages": [{"role": "user", "content": [{"type": "text", "text": PROMPT},
                                                          {"type": "image_url", "image_url": {"url": uri, "detail": "high"}}]}]}
        r = await client.post(OPENAI, headers={"Authorization": f"Bearer {key}"}, json=body)
        if r.status_code == 400 and "temperature" in r.text:  # reasoning models only accept the default temperature
            body.pop("temperature")
            r = await client.post(OPENAI, headers={"Authorization": f"Bearer {key}"}, json=body)
        if r.is_error:
            raise RuntimeError(f"OpenAI HTTP {r.status_code}: {r.json().get('error', {}).get('message', '')}")
        return json.loads(r.json()["choices"][0]["message"]["content"])
    answers = await asyncio.gather(*(ask() for _ in range(RUNS)))
    return {"answer": _agree(answers), "answers": answers, "model": model, "image": source}


def to_items(raw, geo):
    a = raw["answer"]
    if a.get("roof_visible") is False:
        return [missing(i, "Aerial image: roof not recognisable (covered or wrong crop).") for i in ITEMS]
    sharp = raw.get("image") == "solar_rgb"
    src = f"{'Solar RGB (10 cm)' if sharp else 'DOP20 (20 cm)'} aerial image, analysed by {raw['model']}"
    ev = [maps(f"aerial:{raw.get('image')}", a.get("evidence")), derived("vision_v1")]
    tile = a.get("tile_type") if a.get("tile_type") in TILES else None
    tv, _ = radio_opt("d9a11fbf", tile) if tile else (None, None)
    t = (item("d9a11fbf", tv, "needs_human", MEDIUM if (a.get("tile_confidence") or 0) >= 0.7 else LOW, ev,
              f"{src}: suggestion {tile}, colour {a.get('tile_color')}. Tile shape is hard to see from above, the on-site photo decides.")
         if tile else missing("d9a11fbf", f"{src}: tile type not recognisable (colour: {a.get('tile_color') or 'unknown'})."))
    st, conf = a.get("solar_thermal"), a.get("solar_thermal_confidence") or 0
    if st is None:
        s = missing("1de0a7b5", f"{src}: solar thermal cannot be assessed.")
    elif st:
        v, _ = radio_opt("1de0a7b5", "Yes")
        s = settle("1de0a7b5", v, "needs_human", MEDIUM, ev, f"{src}: collectors seen ({a.get('evidence') or 'no details'}). Suggestion Yes, please confirm.")
    else:
        v, _ = radio_opt("1de0a7b5", "No")
        ok = sharp and conf >= ST_NO_MIN  # benchmark: unclear glazing/collector roofs came back at 0.8
        s = settle("1de0a7b5", v, "filled" if ok else "needs_human", GOOD if ok else MEDIUM, ev,
                   f"{src}: no solar thermal collectors on the roof (model confidence {conf:.0%})."
                   + ("" if ok else " Image or confidence not sharp enough to rule it out, please confirm."))
    return [t, s]
