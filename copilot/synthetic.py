"""Hand labels of our generated test photos (eval/synthetic/spec.yaml), for offline mode and the demo photo tray.

The spec's `expect` blocks are the checked ground truth of each photo, so offline mode treats them exactly like
data/images/LABELS.csv (photo_sorter) and electrical_golden.json (electrical). Live mode never reads them."""
from __future__ import annotations

from functools import lru_cache
from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parents[1]
SPEC = ROOT / "eval/synthetic/spec.yaml"
PHOTOS = ROOT / "eval/synthetic/photos"

# sorter category -> electrical photo type, when the spec does not name one
PHOTO_TYPE = {"meter_cabinet_open": "meter_cabinet_open", "meter_reading": "meter_closeup",
              "service_connection_box": "service_connection_box", "existing_wallbox": "wallbox"}


@lru_cache(maxsize=1)
def photos() -> list[dict]:
    """Kept photos that exist: [{file, path, desc, sorter, electrical}]."""
    if not SPEC.exists():
        return []
    out = []
    for p in yaml.safe_load(SPEC.read_text()).get("photos", []):
        path = PHOTOS / f"{p['id']}.jpg"
        if p.get("drop") or not path.exists():
            continue
        e = p.get("expect", {})
        out.append({"file": path.name, "path": path, "desc": p.get("desc", ""),
                    "sorter": e.get("sorter", {}), "electrical": e.get("electrical")})
    return out


def sorter_labels() -> dict:
    from copilot.agents.photo_sorter.schema import PhotoSort
    return {p["file"]: PhotoSort(file=p["file"], category=p["sorter"].get("category", "other"),
                                 quality_issues=p["sorter"].get("quality_issues", []), description=p["desc"],
                                 confidence=0.9, hot_water=p["sorter"].get("hot_water", "none"))
            for p in photos()}


def electrical_golden() -> dict:
    from copilot.agents.electrical.schema import ElectricalObservation
    out = {}
    for p in photos():
        fields = dict(p["electrical"] or {})
        ptype = fields.pop("photo_type", None) or PHOTO_TYPE.get(p["sorter"].get("category", ""))
        if ptype:
            out[p["file"]] = ElectricalObservation(file=p["file"], photo_type=ptype, description=p["desc"],
                                                   confidence=0.9, **fields)
    return out
