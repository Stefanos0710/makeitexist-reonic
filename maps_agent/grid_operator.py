"""Postcode -> distribution grid operator (vnbdigitaler, static JSON on GitHub Pages, no key).

The fact is determined once and mapped to all ids in GRID_OPERATOR_ITEM_IDS (PV and heat pump grid block).
The current checklist has no grid operator item: then the fact only appears in raw.grid_operator.
The Marktstammdatenregister fallback (MASTR_API_KEY) is a placeholder and not connected yet.
"""
import asyncio

from . import config
from .contract import NoData, freetext, item, maps, missing

BASE = "https://the78mole.github.io/vnbdigitaler/daten/v1"
LICENSE = "Grid operator: vnbdigitaler (the78mole), CC BY 4.0; low voltage only, no guarantee"
ITEMS = config.grid_item_ids()  # empty as long as the checklist has no grid operator item
ITEM_TYPE = "Freetext"          # assumption for the configured ids


async def fetch(client, geo):
    if not geo.plz:
        raise NoData("Geocoding returned no postcode")
    r = await client.get(f"{BASE}/plz/{geo.plz}.json")
    if r.status_code == 404:  # PLZ unbekannt
        return {"plz": geo.plz, "vnb": [], "stand": None}
    r.raise_for_status()
    d = r.json()
    ops = await asyncio.gather(*(client.get(f"{BASE}/vnb/{i}.json") for i in d["vnb_ids"]))
    vnb = [{k: o.json().get(k) for k in ("vnb_id", "name", "website", "netzanschluss_url", "tab_url")}
           for o in ops if o.status_code == 200]
    return {"plz": d["plz"], "vnb": vnb, "stand": d.get("stand")}


def fact(raw):
    """-> (status, confidence, text, note). Determined once, applies to all target ids."""
    vnb = raw["vnb"]
    if not vnb:
        return "missing", None, None, (f"Postcode {raw['plz']} not in vnbdigitaler. "
                                       "Marktstammdatenregister fallback not connected yet (placeholder MASTR_API_KEY).")
    if len(vnb) > 1:
        names = " / ".join(v["name"] for v in vnb)
        return "needs_human", None, None, f"Postcode {raw['plz']} is ambiguous: {names}. The grid operator is on the electricity bill; the consultant confirms."
    return "filled", 0.8, vnb[0]["name"], f"Postcode mapping, low voltage only, no guarantee (as of {raw['stand']})."


def to_items(raw, geo):
    status, conf, text, note = fact(raw)
    ev = [maps(f"vnbdigitaler:plz/{raw['plz']}.json")]
    if status == "missing":
        return [missing(i, note, item_type=ITEM_TYPE) for i in ITEMS]
    return [item(i, freetext(text) if text else None, status, conf, ev, note, item_type=ITEM_TYPE) for i in ITEMS]
