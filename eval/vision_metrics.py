"""Shared metrics for the electrical vision step vs the golden labels (used by electrical_eval + compare_models)."""
from __future__ import annotations

from copilot.agents.electrical.schema import ElectricalObservation

FIELDS = ["photo_type", "board_material", "fuse_type", "meter_types", "meter_count", "free_meter_space",
          "obis_code", "meter_reading_kwh", "cover_closed", "main_fuse_a"]
# fields that decide a checklist answer / flag directly: a miss here changes the output
CRITICAL = ["photo_type", "board_material", "fuse_type", "free_meter_space", "cover_closed", "main_fuse_a",
            "meter_reading_kwh"]
# numbers that must never be guessed: golden says "not readable" (null) but the model gave a value
NO_GUESS = ["main_fuse_a", "meter_reading_kwh", "meter_number"]
IOU_HIT = 0.3   # a box counts as "pointing at the right thing" from this overlap on


# Score a field only on the photo types the agent actually reads it from (aggregate.py): e.g. board material on a
# meter close-up or "cover closed" on a cabinet photo is never used, so a different value there is not an error.
SCOPE = {
    "board_material": {"meter_cabinet_open"}, "fuse_type": {"meter_cabinet_open"},
    "free_meter_space": {"meter_cabinet_open"}, "meter_count": {"meter_cabinet_open"},
    "cover_closed": {"service_connection_box"}, "main_fuse_a": {"service_connection_box"},
}


def norm(v):
    return sorted(v) if isinstance(v, list) else v


def iou(a: list[float], b: list[float]) -> float:
    ix = max(0.0, min(a[2], b[2]) - max(a[0], b[0]))
    iy = max(0.0, min(a[3], b[3]) - max(a[1], b[1]))
    inter = ix * iy
    union = (a[2] - a[0]) * (a[3] - a[1]) + (b[2] - b[0]) * (b[3] - b[1]) - inter
    return inter / union if union > 0 else 0.0


def compare(gold: dict[str, ElectricalObservation], pred: dict[str, ElectricalObservation]) -> dict:
    """gold/pred keyed by file. Photos missing from gold count as not_electrical."""
    hits = {f: 0 for f in FIELDS}
    total = {f: 0 for f in FIELDS}
    misses, guesses, ious = [], [], []
    for file, o in pred.items():
        g = gold.get(file) or ElectricalObservation(file=file, photo_type="not_electrical")
        fields = [f for f in FIELDS if f not in SCOPE or g.photo_type in SCOPE[f]]
        for f in (fields if g.photo_type != "not_electrical" else ["photo_type"]):
            total[f] += 1
            ok = norm(getattr(o, f)) == norm(getattr(g, f))
            hits[f] += ok
            if not ok:
                misses.append({"file": file, "field": f, "expected": getattr(g, f), "got": getattr(o, f)})
        for f in NO_GUESS:
            if g.photo_type != "not_electrical" and getattr(g, f) is None and getattr(o, f) is not None:
                guesses.append({"file": file, "field": f, "got": getattr(o, f)})
        for r in g.regions:   # best same-label box the model gave for each golden box
            ious.append(max([iou(r.box, p.box) for p in o.regions if p.label == r.label], default=0.0))
    crit_hits = sum(hits[f] for f in CRITICAL)
    crit_total = sum(total[f] for f in CRITICAL)
    return {
        "fields": {f: f"{hits[f]}/{total[f]}" for f in FIELDS if total[f]},
        "field_acc": sum(hits.values()) / max(sum(total.values()), 1),
        "critical_acc": crit_hits / max(crit_total, 1),
        "guessed_numbers": guesses,
        "box_hit_rate": sum(i >= IOU_HIT for i in ious) / max(len(ious), 1),
        "box_mean_iou": sum(ious) / max(len(ious), 1),
        "misses": misses,
    }
