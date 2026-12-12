"""Orchestrator: geocode, then solar, then all other modules in parallel with a timeout. Returns ItemAnswers, raw data and licences.

Rule: an error, timeout or empty answer from a module becomes missing with a note, never an invented value.
"""
import asyncio
import dataclasses
import json
import re

import httpx

from . import buildings, config, geocode, grid_operator, heritage, lod2_3d, model3d, priors, solar, vision
from .contract import GOOD, HIGH, LOW, MEDIUM, ROOT, NoData, derived, fid, maps, missing, radio_opt, settle

MODULES = {"solar": solar, "buildings": buildings, "grid_operator": grid_operator,
           "heritage": heritage, "priors": priors, "vision": vision}
LOCATION_BOUND = ("solar", "buildings", "heritage")  # result depends on the exact building (not on the postcode)
FIXTURES = ROOT / "fixtures" / "demo.json"
UA = "site-visit-copilot-maps-agent/0.1"
FLAT_MAX_DEG = 10          # ponytail: thresholds are estimates, tune them with live data
AREA_RATIO = (0.6, 1.6)    # Solar groundArea / Hausumring-Grundflaeche


def _norm(a):
    return re.sub(r"[^\w]+", " ", a.lower()).strip()


def fixture(address, module):
    n = _norm(address)
    for key, mods in json.loads(FIXTURES.read_text("utf-8"))["addresses"].items():
        k = _norm(key)
        if n and k == n:
            return mods.get(module)
    return None


def redact(text):
    """httpx errors quote the request URL, which carries API keys (?key=...): never let them reach notes, errors or logs."""
    return re.sub(r"(key|api_key|apikey|token)=[^&\s'\"]+", r"\1=REDACTED", text, flags=re.I)


async def _call(name, mod, client, arg, address):
    """-> (raw | None, Fehlertext | None). Wirft nie."""
    try:
        if config.mock():
            raw = fixture(address, name)  # {} = deliberately empty answer, None = fixture missing
            return raw, None if raw is not None else f"{name}: mock mode, no fixture for this address"
        return await asyncio.wait_for(mod.fetch(client, arg), config.timeout_for(name)), None
    except asyncio.TimeoutError:
        return None, f"{name}: timeout after {config.timeout_for(name):g} s"
    except NoData as e:
        return None, f"{name}: {e}"
    except Exception as e:  # noqa: BLE001 - any module may fail, the rest keeps running
        return None, f"{name}: error {type(e).__name__}: {redact(str(e))}"


def _all_missing(mod, note):
    return [missing(i, note, item_type=getattr(mod, "ITEM_TYPE", None)) for i in mod.ITEMS]


async def _module(name, mod, client, geo, address):
    raw, err = await _call(name, mod, client, geo, address)
    if raw:
        try:
            return raw, mod.to_items(raw, geo), None
        except Exception as e:  # noqa: BLE001
            err = f"{name}: evaluation failed ({type(e).__name__}: {redact(str(e))})"
            return raw, _all_missing(mod, err), err  # raw data stays for debugging
    err = err or f"{name}: empty response, no data for this address"
    return None, _all_missing(mod, err), err


def _degrade(items):
    """Geocode did not hit the building (not ROOFTOP): nothing may count as certain."""
    for i in items:
        if i["status"] == "filled":
            i["status"] = "needs_human"
        if i["confidence"] is not None:
            i["confidence"] = min(i["confidence"], LOW)
        if i["status"] != "missing":
            i["note"] = "Geocoding is approximate only (not ROOFTOP), possibly the wrong building. " + i["note"]


def _crosscheck(items, raw):
    """Cross-check of the Solar API (pitch) against LoD2 and the footprint."""
    pitch = next((i for i in items if i["item_id"] == fid("faf31360")), None)
    b = (raw.get("buildings") or {}).get("building")
    sp = (raw.get("solar") or {}).get("solarPotential", {})
    segs = sp.get("roofSegmentStats", [])
    if not (pitch and pitch["status"] in ("filled", "needs_human") and b and segs):
        return
    top = max(segs, key=lambda s: s["stats"]["areaMeters2"])
    form = (b.get("roof_form") or "").lower()
    if "flat" in form and top["pitchDegrees"] > FLAT_MAX_DEG and b.get("parts", 1) == 1:  # for complexes the LoD2 roof form is only that of the largest part
        pitch.update(status="conflict", reason="sources_disagree", confidence=min(pitch["confidence"] or LOW, LOW))
        pitch["note"] += f" Conflict: LoD2 says {b['roof_form']}, the Solar API measures {top['pitchDegrees']:.0f}°."
        pitch["evidence"].append({"type": "maps", "ref": "lod2_by:roof_form", "quote": b["roof_form"], "supports": False})
    g = sp.get("wholeRoofStats", {}).get("groundAreaMeters2")
    if g and b.get("footprint_m2") and not AREA_RATIO[0] <= g / b["footprint_m2"] <= AREA_RATIO[1]:
        if pitch["status"] == "filled":
            pitch["status"] = "needs_human"
        pitch["note"] += (f" Warning: Solar ground area {g:.0f} m² vs. footprint {b['footprint_m2']:.0f} m², "
                          "possibly a different building or extensions.")


def _resolve_pv(items, raw, geo):
    """Existing PV (0c08e347) from two independent looks: Solar API detector and the vision model on the aerial image."""
    sol = raw.get("solar") or {}
    det = (sol.get("detectedArrays") or {}).get("detectionStatus", "")
    yes_det, no_det = det.endswith("ARRAYS_DETECTED") and "NO_" not in det, "NO_ARRAYS" in det
    if not (yes_det or no_det):
        return
    ans = (raw.get("vision") or {}).get("answer") or {}
    vis, vc = ans.get("pv_visible"), ans.get("pv_confidence") or 0
    vis_yes, vis_no = vis is True and vc >= 0.7, vis is False and vc >= 0.8
    year = (sol.get("imageryDate") or {}).get("year", "?")
    ev = [maps("solar_api:detectedArrays", det.removeprefix("DETECTION_STATUS_"))] + ([maps("aerial:vision", f"pv_visible={vis}, {vc:.0%}")] if vis is not None else [])
    yes, no = radio_opt("0c08e347", "Yes")[0], radio_opt("0c08e347", "No")[0]
    if yes_det and not vis_no:
        out = settle("0c08e347", yes, "filled", HIGH if vis_yes else GOOD, ev, "PV modules detected on the roof by the Solar API"
                     + (" and seen on the aerial image." if vis_yes else ".") + " Balcony PV kits are not covered.")
    elif yes_det:
        out = settle("0c08e347", yes, "needs_human", MEDIUM, ev, "The Solar API detects PV modules, the aerial image analysis does not see any. Please verify.")
    elif vis_yes:
        out = settle("0c08e347", yes, "needs_human", MEDIUM, ev, "The aerial image analysis sees PV modules, the Solar API detector does not. Please verify.")
    elif vis_no:
        out = settle("0c08e347", no, "filled", GOOD, ev, f"No PV modules on the roof: neither the Solar API detector nor the aerial image analysis finds any (imagery from {year}). "
                     "Systems installed since then and balcony kits are not covered.")
    else:
        out = settle("0c08e347", no, "needs_human", MEDIUM, ev, f"The Solar API detects no PV modules (imagery from {year}); no second look available. Please confirm.")
    if not geo.precise:
        _degrade([out])
    items[:] = [out if i["item_id"] == fid("0c08e347") else i for i in items]


async def build_dossier(address):
    raw, errors, items, lic = {}, {}, [], []
    async with httpx.AsyncClient(timeout=config.timeout_for("vision"), headers={"User-Agent": UA}, follow_redirects=True) as client:
        graw, err = await _call("geocode", geocode, client, address, address)
        geo = None
        if graw:
            try:
                geo = geocode.parse(graw)
            except Exception as e:  # noqa: BLE001
                err = f"geocode: Auswertung fehlgeschlagen ({type(e).__name__}: {redact(str(e))})"
        raw["geocode"] = graw
        if geo:
            lic.append(geocode.LICENSE)
            # Solar first: the roof Google actually analysed decides which building is meant
            solar_res = await _module("solar", solar, client, geo, address)
            box = solar.building_box(solar_res[0]) if solar_res[0] else None
            geo = dataclasses.replace(geo, hint=box) if box else geo
            m3d_task = None if config.mock() else asyncio.create_task(_call("model3d", model3d, client, (geo, solar_res[0]), address))  # extra for the 3D view, not an item
            lod_task = None if config.mock() else asyncio.create_task(_call("lod2_3d", lod2_3d, client, (geo, solar_res[0]), address))
            rest = await asyncio.gather(*(_module(n, m, client, geo, address) for n, m in MODULES.items() if n != "solar"))
            results = [solar_res, *rest]
            if lod_task:
                l3d, l3d_err = await lod_task
                raw["lod2_3d"] = l3d
                if l3d_err:
                    errors["lod2_3d"] = l3d_err
                if l3d:
                    lic.append(lod2_3d.LICENSE)
            if m3d_task:
                m3d, m3d_err = await m3d_task
                raw["model3d"] = m3d
                if m3d_err:
                    errors["model3d"] = m3d_err
                if m3d:
                    lic.append(model3d.LICENSE)
        else:
            errors["geocode"] = err or "geocode: empty response, address not found"
            why = f"Geocoding failed ({errors['geocode']}), no lookups without coordinates"
            results = [(None, _all_missing(m, f"{n}: {why}"), None) for n, m in MODULES.items()]
    for (name, mod), (mraw, mitems, merr) in zip(MODULES.items(), results):
        raw[name] = mraw
        if merr:
            errors[name] = merr
        if mraw:
            lic.append(mod.LICENSE)
        if geo and not geo.precise and name in LOCATION_BOUND:
            _degrade(mitems)
        items += mitems
    if raw.get("grid_operator"):  # fact visible even without a target item (ambiguous = needs_human)
        s, c, t, n = grid_operator.fact(raw["grid_operator"])
        raw["grid_operator"] = {**raw["grid_operator"], "fact": {"status": s, "confidence": c, "operator": t, "note": n}}
    _crosscheck(items, raw)
    if geo:
        _resolve_pv(items, raw, geo)
    raw["model3d"] = raw.get("model3d")
    raw["lod2_3d"] = raw.get("lod2_3d")
    return {"stage": "pre_visit", "mode": "mock" if config.mock() else "live", "address": address,
            "geo": geo and {"formatted": geo.formatted, "lat": geo.lat, "lng": geo.lng, "plz": geo.plz,
                            "city": geo.city, "state": geo.state, "precise": geo.precise, "hint": geo.hint, "view": geo.view_bbox()},
            "items": items, "raw": {**raw, "errors": errors}, "licenses": lic}
