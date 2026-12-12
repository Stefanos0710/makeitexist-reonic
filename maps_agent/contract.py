"""ItemAnswer contract (stage pre_visit) and shared helpers.

Item ids in the code are the 8-character prefixes from the ownership doc; the full UUIDs
come from checklist_map.json (empty = the prefix is emitted).
"""
import json
from functools import lru_cache
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent

# numeric confidence as in example.visit-T1.json (0.4, 0.9, null)
HIGH, GOOD, MEDIUM, LOW = 0.9, 0.8, 0.6, 0.3  # GOOD = lowest confidence that may be `filled`
MIN_FILLED = 0.8  # "filled" only with high confidence, otherwise needs_human
STATUSES = {"filled", "missing", "conflict", "needs_human", "not_applicable"}

ITEM_TYPES = {
    "faf31360": "Freetext",  # Roof pitch
    "1aa2942f": "Image",     # Photos of the roof surfaces
    "95a7efc3": "Radio",     # Property type
    "c492d8da": "Freetext",  # More information about the building
    "a2aa5384": "Radio",     # Distance to neighbouring buildings
    "e38f2040": "Radio",     # Is the building listed
    "0c08e347": "Radio",     # Existing PV system
    "b4da743f": "Checkbox",  # How is hot water supplied
    "9e18fc3f": "Radio",     # Meter cabinet replacement
    "d9a11fbf": "Radio",     # Tile type
    "1de0a7b5": "Radio",     # Is there a solar thermal system
    "6c27d96c": "Radio",     # Desired system size in kWp
    "bd6aa2b7": "Radio",     # Can scaffolding be put up
    "f2e029d6": "Radio",     # Ownership
    "aaa8f15f": "Image",     # Heat pump location outdoors
    "b3d365c5": "Image",     # Scaffolding area
    "f730f804": "Freetext",  # Details of the existing PV system
    "4a8e978c": "Image",     # Photos of the solar thermal system
    "ba7ef50f": "Freetext",  # More information about the outdoor area
}


class NoData(Exception):
    """Expected, explainable absence of data (key missing, outside Bavaria, ...). The text becomes the note."""


@lru_cache
def _map():
    p = ROOT / "checklist_map.json"
    return json.loads(p.read_text(encoding="utf-8")) if p.exists() else {}


def fid(short):
    return _map().get("item_ids", {}).get(short) or short


def maps(ref, quote=None):
    return {"type": "maps", "ref": ref, **({"quote": quote} if quote else {})}


def derived(rule, quote=None):
    return {"type": "derived", "ref": f"rule:{rule}", **({"quote": quote} if quote else {})}


def item(item_id, value, status, confidence, evidence=(), note="", reason=None, item_type=None):
    """One ItemAnswer. Enforces the contract rules so no module can bypass them."""
    itype = ITEM_TYPES.get(item_id) or item_type
    if not itype:
        raise KeyError(f"item_type for {item_id} unknown")
    if status not in STATUSES:
        raise ValueError(status)
    if status != "filled" and not note:
        raise ValueError(f"{item_id}: note is required for status={status}")
    if status == "filled" and (value is None or confidence is None or confidence < MIN_FILLED):
        raise ValueError(f"{item_id}: filled needs a value and confidence >= {MIN_FILLED}")
    out = {
        "item_id": fid(item_id), "item_type": itype, "value": value, "status": status,
        "confidence": confidence, "evidence": [dict(e) for e in evidence], "note": note,
        "stage": "pre_visit", "agent": "maps",
    }
    if reason:
        out["reason"] = reason
    return out


def missing(item_id, note, reason=None, item_type=None):
    return item(item_id, None, "missing", None, (), note, reason, item_type)


def radio(item_id, key):
    """-> (value | None, label). value only if the partId is entered in checklist_map.json."""
    part = _map().get("parts", {}).get(item_id, {}).get(key, {})
    label = part.get("text", key)
    if not part.get("partId"):
        return None, label
    return {"kind": "radio", "partId": part["partId"], "text": label}, label


def freetext(text):
    return {"kind": "freetext", "text": text}


def radio_opt(item_id, text):
    """-> (value | None, label) for an option of any Radio item, looked up by its checklist text (e.g. "Yes")."""
    for part in _map().get("all_parts", {}).get(item_id, {}).get("parts", []):
        if part["text"].lower() == text.lower():
            return {"kind": "radio", "partId": part["partId"], "text": part["text"]}, part["text"]
    return None, text


def settle(item_id, value, status, confidence, evidence, note, reason=None):
    """item() that never raises for `filled` without a value: no partId in the map means the pre-selection stays a suggestion."""
    if status == "filled" and value is None:
        status, confidence = "needs_human", min(confidence or LOW, MEDIUM)
        note += " (option id missing in checklist_map.json, kept as suggestion)"
    return item(item_id, value, status, confidence, evidence, note, reason)
