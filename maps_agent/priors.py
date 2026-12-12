"""Energie-Atlas Bayern (LfU), Zensus 2022 census block at the point -> prior for hot water (b4da743f) and meter cabinet (9e18fc3f).

Census block level, not the single house: always needs_human, confidence low, never a value. WMS, no key.
"""
import re
import xml.etree.ElementTree as ET

from .contract import LOW, NoData, derived, item, maps, missing

URL = "https://www.lfu.bayern.de/gdi/wms/energieatlas/planungsgrundlagen_waerme"
ITEMS = ("b4da743f", "9e18fc3f")
LICENSE = "Priors: Zensus 2022 © Statistische Ämter des Bundes und der Länder; Energie-Atlas Bayern, LfU, CC BY 4.0"
HALF_DEG = 0.0005  # ~50 m: census block at the point


async def _fields(client, layer, geo):
    r = await client.get(URL, headers={"Accept-Encoding": "identity"}, params={
        "SERVICE": "WMS", "VERSION": "1.3.0", "REQUEST": "GetFeatureInfo", "LAYERS": layer, "QUERY_LAYERS": layer,
        "CRS": "EPSG:4326", "WIDTH": 101, "HEIGHT": 101, "I": 50, "J": 50, "FEATURE_COUNT": 1, "INFO_FORMAT": "text/xml",
        "BBOX": f"{geo.lat - HALF_DEG},{geo.lng - HALF_DEG},{geo.lat + HALF_DEG},{geo.lng + HALF_DEG}"})
    r.raise_for_status()
    root = ET.fromstring(r.content)
    f = next((e.attrib for e in root.iter() if e.tag.endswith("FIELDS")), None)
    if f is None or f.get("InformationzumBaublock", "").startswith("geheim"):
        return None
    return {k: v for k, v in f.items() if v not in ("--", "")}


async def fetch(client, geo):
    if not geo.in_bavaria:
        raise NoData("Address is not in Bavaria (Energie-Atlas Bayern)")
    age, heat = await _fields(client, "bblock_gebart_zensus", geo), await _fields(client, "bblock_heiztyp_zensus", geo)
    return {"age": age, "heating": heat}


def _get(d, prefix):
    return next((v for k, v in (d or {}).items() if k.startswith(prefix)), None)


def to_items(raw, geo):
    age, heat = raw.get("age"), raw.get("heating")
    no = "Energie-Atlas: no data for this census block (privacy suppression or not a residential block)."
    out = []
    # --- Warmwasser
    typ, carrier = _get(heat, "DominierenderHeizungstyp"), _get(heat, "DominierenderEnergietr")
    if typ:
        guess = ("hot water storage tank" if "zentral" in typ.lower()
                 else "more likely instantaneous heater / gas boiler" if "etagen" in typ.lower() or "einzel" in typ.lower() else "unclear")
        out.append(item("b4da743f", None, "needs_human", LOW, [maps("energieatlas:bblock_heiztyp_zensus", f"{typ}, {carrier}"), derived("hot_water_prior_v1")],
                        f"The census block is dominated by {typ} with {carrier} (Zensus 2022). Hot water prior: {guess}. Census block, not this house."))
    else:
        out.append(missing("b4da743f", no))
    # --- Zaehlerschrank
    cls = _get(age, "DominierendeBaualtersklasse")
    years = [int(y) for y in re.findall(r"\d{4}", cls or "")]
    if years:
        end = max(years)
        hint = ("Buildings in the block are mostly old (before 1990): meter cabinet probably outdated, replacement likely ('Yes' possible)"
                if end < 1990 else "Buildings in the block are rather new: meter cabinet probably up to date ('No' possible)")
        out.append(item("9e18fc3f", None, "needs_human", LOW, [maps("energieatlas:bblock_gebart_zensus", cls), derived("meter_cabinet_age_v1")],
                        f"Dominant construction period in the block: {cls} (Zensus 2022). {hint}. Hint only, check the meter on site."))
    else:
        out.append(missing("9e18fc3f", no))
    return out
