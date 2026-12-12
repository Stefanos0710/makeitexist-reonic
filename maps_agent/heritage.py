"""BLfD monument WMS, GetFeatureInfo at the coordinates -> Is the building listed (e38f2040).

Hit with the monument's own address = Yes (filled). No hit at address point and roof centre = No (filled).
Ensemble only, or a monument under another address = needs_human. The service is not official, hence the notes.
Tested live: INFO_FORMAT=application/vnd.ogc.gml works, text/xml returns HTTP 400.
"""
import re
import xml.etree.ElementTree as ET

from .contract import GOOD, HIGH, MEDIUM, NoData, maps, radio_opt, settle

URL = "https://geoservices.bayern.de/od/wms/gdi/v1/denkmal"
ITEMS = ("e38f2040",)
LICENSE = "Heritage data: © Bayerisches Landesamt für Denkmalpflege (BLfD), CC BY-ND; not official"
LAYERS = "einzeldenkmalO,bauensembleO"  # Baudenkmal, Ensemble
HALF_DEG = 0.00004                       # ~4 m around the point
KEEP = ("aktennummer", "funktion", "adresse", "verfahrensstand", "nur_erscheinung", "beschreibung")


async def _hits(client, lat, lng):
    r = await client.get(URL, params={
        "SERVICE": "WMS", "VERSION": "1.3.0", "REQUEST": "GetFeatureInfo", "LAYERS": LAYERS, "QUERY_LAYERS": LAYERS,
        "CRS": "EPSG:4326", "WIDTH": 101, "HEIGHT": 101, "I": 50, "J": 50, "FEATURE_COUNT": 5,
        # WMS 1.3.0 + EPSG:4326: Achsenreihenfolge lat,lon
        "BBOX": f"{lat - HALF_DEG},{lng - HALF_DEG},{lat + HALF_DEG},{lng + HALF_DEG}",
        "INFO_FORMAT": "application/vnd.ogc.gml"})
    r.raise_for_status()
    return parse_gml(r.text)


async def fetch(client, geo):
    if not geo.in_bavaria:
        raise NoData("Address is not in Bavaria (the BLfD monument list covers Bavaria only)")
    pts = [(geo.lat, geo.lng)]  # the geocoded point is often on the street: also query the roof centre (Solar box)
    if geo.hint:
        pts.append(((geo.hint[0] + geo.hint[2]) / 2, (geo.hint[1] + geo.hint[3]) / 2))
    seen, hits = set(), []
    for lat, lng in pts:
        for h in await _hits(client, lat, lng):
            if (h["layer"], h.get("aktennummer")) not in seen:
                seen.add((h["layer"], h.get("aktennummer")))
                hits.append(h)
    return {"hits": hits, "deeplink": _deeplink(geo)}


def parse_gml(text):
    root = ET.fromstring(text)
    if root.tag.endswith("ServiceExceptionReport"):
        raise RuntimeError("WMS ServiceException: " + "".join(root.itertext()).strip())
    hits = []
    for el in root.iter():
        if el.tag.endswith("_feature"):
            h = {"layer": el.tag.removesuffix("_feature")}
            for c in el:
                if c.tag in KEEP:
                    h[c.tag] = (c.text or "").strip()[:300]
            hits.append(h)
    return hits


def _deeplink(geo):
    if not (geo.plz and geo.street and geo.number):  # format per the source list, not tested
        return None
    return f"https://geoportal.bayern.de/bayernatlas/denkmal?location={geo.plz};{geo.street};{geo.number}&marker=true"


def _norm(t):
    t = (t or "").lower().replace("ß", "ss").replace("straße", "str").replace("strasse", "str").replace("str.", "str")
    return re.sub(r"[^a-z0-9]+", " ", t.replace("ä", "a").replace("ö", "o").replace("ü", "u")).strip()


def _same_address(hit, geo):
    """The monument's own address names this street and house number."""
    h, street = _norm(hit.get("adresse")), _norm(geo.street)
    num = re.escape(_norm(geo.number).split(" ")[0]) if geo.number else None
    return bool(street and num and street in h and re.search(rf"(^| ){num}( |$)", h))


def to_items(raw, geo):
    hits, link = raw["hits"], raw.get("deeplink")
    tail = f" To verify in BayernAtlas: {link}" if link else ""
    ev_none = [maps("blfd_wms:no_hit", "queried at address point" + (" and roof centre" if geo.hint else ""))]
    if not hits:
        value, _ = radio_opt("e38f2040", "No")
        sure = geo.hint is not None  # roof centre queried too: the building itself was covered
        return [settle("e38f2040", value, "filled" if sure else "needs_human", GOOD if sure else MEDIUM, ev_none,
                       "No monument or ensemble at the building in the Bavarian monument list (BLfD WMS, queried at the address point"
                       + (" and the roof centre" if sure else "") + ")." + ("" if sure else " Building identity not confirmed, so please verify.") + tail)]
    single = next((h for h in hits if h["layer"] == "einzeldenkmalO"), None)
    ens = next((h for h in hits if h["layer"] == "bauensembleO"), None)
    value, _ = radio_opt("e38f2040", "Yes")
    ev = [maps(f"blfd_wms:{h['layer']}#{h.get('aktennummer', '?')}", h.get("adresse") or h.get("funktion")) for h in hits]
    if single and _same_address(single, geo):
        what = f"Listed building {single.get('aktennummer')} ({single.get('funktion') or '?'}, {single.get('adresse')}), its address matches this one"
        return [settle("e38f2040", value, "filled", HIGH, ev, f"BLfD monument list: {what}." + tail)]
    if single:
        what = f"Listed building {single.get('aktennummer')} ({single.get('funktion') or '?'}, {single.get('adresse') or '?'}) at the point, but under a different address"
    else:
        what = f"Ensemble {ens.get('aktennummer')}; no individual monument at the point, ensemble protection may still apply"
    return [settle("e38f2040", value, "needs_human", MEDIUM, ev, f"BLfD monument list: {what}. Please verify." + tail)]
