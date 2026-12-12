"""Orchestrator: geocode, then solar, then all other modules in parallel with a timeout. Returns ItemAnswers, raw data and licences.

Rule: an error, timeout or empty answer from a module becomes missing with a note, never an invented value.
"""
import asyncio
import dataclasses
import difflib
import json
import math
import re
import unicodedata

import httpx
from shapely.geometry import Polygon

from . import buildings, config, facade, geocode, grid_operator, heritage, lod2_3d, model3d, parcel, priors, roof3d, solar, vision
from .contract import GOOD, HIGH, LOW, MEDIUM, ROOT, NoData, derived, fid, freetext, item, maps, missing, radio_opt, settle

MODULES = {"solar": solar, "buildings": buildings, "grid_operator": grid_operator,
           "heritage": heritage, "priors": priors, "vision": vision}
LOCATION_BOUND = ("solar", "buildings", "heritage")  # result depends on the exact building (not on the postcode)
FIXTURES = ROOT / "fixtures" / "demo.json"
UA = "site-visit-copilot-maps-agent/0.1"
FLAT_MAX_DEG = 10          # ponytail: thresholds are estimates, tune them with live data
AREA_RATIO = (0.6, 1.6)    # Solar groundArea / Hausumring-Grundflaeche


def _norm(a):
    folded = unicodedata.normalize("NFKD", a.casefold())
    unaccented = "".join(char for char in folded if not unicodedata.combining(char))
    return re.sub(r"[^\w]+", " ", unaccented).strip()


def _fixture_addresses():
    return json.loads(FIXTURES.read_text("utf-8"))["addresses"]


def fixture(address, module):
    n = _norm(address)
    for key, mods in _fixture_addresses().items():
        k = _norm(key)
        if n and k == n:
            return mods.get(module)
    return None


def _fixture_suggestion(address):
    needle = _norm(address)
    numbers = re.findall(r"\d+", needle)
    if len(numbers) < 2:
        return None
    candidates = {_norm(key): key for key in _fixture_addresses() if re.findall(r"\d+", key) == numbers}
    matches = difflib.get_close_matches(needle, candidates, n=2, cutoff=0.86)
    return candidates[matches[0]] if len(matches) == 1 else None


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


def _array_m2(sol):
    """Total area of the PV arrays the Solar API detected, in m² (local projection)."""
    area = 0.0
    for a in (sol.get("detectedArrays") or {}).get("arrays", []):
        ring = (a.get("polygonGeojson") or {}).get("coordinates", [[]])[0]
        if len(ring) >= 4:
            kx, ky = 111320 * math.cos(math.radians(ring[0][1])), 110540
            area += Polygon([(x * kx, y * ky) for x, y, *_ in ring]).area
    return area


YEAR = re.compile(r"\b(1[5-9]\d\d|20[0-2]\d)(?:\s*[/-]\s*(\d{2,4}))?\b")


def _build_year(items, raw, geo):
    """Listed building with this very address: the BLfD description names the construction period (e.g. '1899/1900')."""
    info = next((i for i in items if i["item_id"] == fid("c492d8da")), None)
    hit = next((h for h in (raw.get("heritage") or {}).get("hits", []) if h["layer"] == "einzeldenkmalO" and heritage._same_address(h, geo)), None)
    m = hit and YEAR.search(hit.get("beschreibung") or "")
    if not (info and info["value"] and m):
        return
    info["value"]["text"] += f"\n- Built: {m.group(0)} (BLfD monument list)"
    info["evidence"].append(maps(f"blfd_wms:einzeldenkmalO#{hit.get('aktennummer')}.beschreibung", m.group(0)))
    info["note"] = info["note"].replace("Year of construction is not in the data.", "Year of construction from the monument list.")


def _derive(items, raw, precise=True):
    """Follow-up items that depend only on items already answered: 'No' to a system means its detail/photo item does not apply."""
    by = {i["item_id"]: i for i in items}
    out = []

    def answer(short):
        i = by.get(fid(short))
        return i and i["status"] in ("filled", "needs_human") and i["value"] and i["value"].get("text"), i

    pv, pvi = answer("0c08e347")
    if pv == "No" and pvi["status"] == "filled":
        out.append(item("f730f804", None, "not_applicable", pvi["confidence"], [derived("follows_0c08e347", "Existing PV: No")],
                        "No existing PV system on the roof (see 'Existing PV system'), so there are no details to record. Ask about balcony kits."))
    elif pv == "Yes":
        m2 = _array_m2(raw.get("solar") or {})
        txt = (f"~{m2:.0f} m² of PV modules detected on the roof, roughly {m2 / 7:.1f}-{m2 / 5:.1f} kWp (5-7 m² per kWp). "
               "Inverter type and year installed: ask the customer / check the nameplate." if m2 else None)
        out.append(item("f730f804", freetext(txt) if txt else None, "needs_human", MEDIUM if m2 else None,
                        [maps("solar_api:detectedArrays.arrays", f"{m2:.0f} m²"), derived("pv_kwp_from_area_v1")] if m2 else [derived("follows_0c08e347")],
                        "Estimated from the module area on the aerial image, not measured. Confirm kWp, inverter and year on site." if m2 else
                        "Existing PV system suspected, no module area available. Record kWp, inverter type and year on site."))
    st, sti = answer("1de0a7b5")
    if st == "No" and sti["status"] == "filled":
        out.append(item("4a8e978c", None, "not_applicable", sti["confidence"], [derived("follows_1de0a7b5", "Solar thermal: No")],
                        "No solar thermal collectors on the roof (see 'Is there a solar thermal system?'), so no photos are needed."))
    elif st == "Yes":
        out.append(item("4a8e978c", None, "needs_human", MEDIUM, [derived("follows_1de0a7b5", "Solar thermal: Yes")],
                        "Solar thermal collectors seen on the aerial image: photograph them from outside."))
    items += out
    if precise:  # approximate geocode: the Solar roof may be another building
        _flat_roof_tiles(items, raw)


FLAT_TILE_MAX_DEG = 5  # tiles need about 10°+ of pitch; below 5° the roof is a flat roof with membrane/gravel/green cover


def _flat_roof_tiles(items, raw):
    """A measured flat roof (HIGH imagery, >= 90 % of the area under 5°) has no roof tiles: tile type = Other."""
    sol = raw.get("solar") or {}
    segs = sol.get("solarPotential", {}).get("roofSegmentStats", [])
    total = sum(s["stats"]["areaMeters2"] for s in segs)
    flat = sum(s["stats"]["areaMeters2"] for s in segs if s["pitchDegrees"] < FLAT_TILE_MAX_DEG)
    i = next((x for x in items if x["item_id"] == fid("d9a11fbf")), None)
    if not (i and total and flat / total >= 0.9 and sol.get("imageryQuality") == "HIGH"):
        return
    value, _ = radio_opt("d9a11fbf", "Other")
    pct = max(s["pitchDegrees"] for s in segs if s["pitchDegrees"] < FLAT_TILE_MAX_DEG)
    out = settle("d9a11fbf", value, "filled", GOOD, [maps("solar_api:roofSegmentStats.pitchDegrees", f"<= {pct:.0f}°"), derived("flat_roof_no_tiles_v1")],
                 f"Flat roof (Solar API measures {flat / total:.0%} of the roof area under {FLAT_TILE_MAX_DEG}°): no roof tiles, covering is "
                 "membrane, gravel, metal or green roof. Note the covering on site.")
    if i["status"] == "conflict" or (i["value"] and i["value"].get("text") not in (None, "Other") and (i["confidence"] or 0) >= GOOD):
        return  # never overrule a confident vision answer, a human resolves it
    items[:] = [out if x is i else x for x in items]


async def build_dossier(address):
    mock = config.mock()
    if mock:
        normalized = _norm(address)
        address = next((key for key in _fixture_addresses() if _norm(key) == normalized), address)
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
            fac_task = asyncio.create_task(_call("facade", facade, client, geo, address)) if facade.enabled() else None  # on by default (mock mode reads the fixture)
            rest = await asyncio.gather(*(_module(n, m, client, geo, address) for n, m in MODULES.items() if n != "solar"))
            results = [solar_res, *rest]
            if not mock:
                # The building lookup can import the 3D surfaces for this address.
                l3d, l3d_err = await _call("lod2_3d", lod2_3d, client, (geo, solar_res[0]), address)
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
            if fac_task:
                fac, fac_err = await fac_task
                raw["facade"] = fac
                if fac_err:
                    errors["facade"] = fac_err
                if fac:
                    lic.append(facade.LICENSE)
            if raw.get("model3d"):     # lot outline for the 3D view (open data WMS, no key)
                par, par_err = await _call("parcel", parcel, client, tuple(raw["model3d"]["center"]), address)
                raw["parcel"] = par
                if par_err:
                    errors["parcel"] = par_err
                if par:
                    lic.append(parcel.LICENSE)
            if raw.get("model3d") and raw.get("lod2_3d"):     # roof objects, trees, PV layout, dimensions for the 3D view
                try:
                    raw["roof3d"] = roof3d.build(raw["model3d"], raw["lod2_3d"])
                except Exception as e:  # noqa: BLE001 - the 3D extras never cost the dossier
                    errors["roof3d"] = f"roof3d: {type(e).__name__}: {redact(str(e))}"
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
    if geo and geo.precise and raw.get("facade"):  # only a precise geocode, else Street View may show the neighbour's house
        try:
            facade.apply(items, raw)
        except Exception as e:  # noqa: BLE001 - the street-side extras never cost the dossier
            errors["facade_items"] = f"facade: evaluation failed ({type(e).__name__}: {redact(str(e))})"
    _derive(items, raw, bool(geo and geo.precise))
    if geo and geo.precise:
        _build_year(items, raw, geo)
    raw["model3d"] = raw.get("model3d")
    raw["lod2_3d"] = raw.get("lod2_3d")
    if geo:
        geocode_status = "found"
    elif err and (not mock or graw is not None):
        geocode_status = "unavailable"
    else:
        geocode_status = "not_found"
    return {"stage": "pre_visit", "mode": "mock" if mock else "live", "address": address,
            "geocode_status": geocode_status,
            "address_suggestion": _fixture_suggestion(address) if mock and not geo else None,
            "geo": geo and {"formatted": geo.formatted, "lat": geo.lat, "lng": geo.lng, "plz": geo.plz,
                            "city": geo.city, "state": geo.state, "precise": geo.precise, "hint": geo.hint, "view": geo.view_bbox()},
            "items": items, "raw": {**raw, "errors": errors}, "licenses": lic}
