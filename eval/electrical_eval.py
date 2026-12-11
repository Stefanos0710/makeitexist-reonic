"""Score the vision step against the hand-labelled golden file (data/images/electrical_golden.json).

  python eval/electrical_eval.py            # runs the vision model on all 48 photos (cached), prints accuracy
Every non-golden photo must come back as not_electrical. Results also go to Langfuse as scores if configured."""
from __future__ import annotations

import json
import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from copilot.agents.electrical.schema import ElectricalObservation  # noqa: E402
from copilot.agents.electrical.vision import load_golden, observe_all  # noqa: E402

FIELDS = ["photo_type", "board_material", "fuse_type", "meter_types", "meter_count", "free_meter_space",
          "obis_code", "meter_reading_kwh", "cover_closed", "main_fuse_a"]


def norm(v):
    return sorted(v) if isinstance(v, list) else v


def main():
    if os.getenv("ELECTRICAL_OFFLINE") == "1" or not os.getenv("OPENAI_API_KEY"):
        sys.exit("Needs OPENAI_API_KEY (offline mode would just compare the golden file with itself).")
    gold = load_golden()
    photos = sorted(Path("data/images").glob("*.jpg"))
    pred = {o.file: o for o in observe_all(photos)}
    hits = {f: 0 for f in FIELDS}
    total = {f: 0 for f in FIELDS}
    misses = []
    for p in photos:
        g = gold.get(p.name) or ElectricalObservation(file=p.name, photo_type="not_electrical")
        o = pred[p.name]
        fields = FIELDS if g.photo_type != "not_electrical" else ["photo_type"]
        for f in fields:
            total[f] += 1
            ok = norm(getattr(o, f)) == norm(getattr(g, f))
            hits[f] += ok
            if not ok:
                misses.append({"file": p.name, "field": f, "expected": getattr(g, f), "got": getattr(o, f)})
    report = {f: f"{hits[f]}/{total[f]}" for f in FIELDS if total[f]}
    print(json.dumps(report, indent=1))
    print(f"\n{len(misses)} mismatches:")
    for m in misses:
        print(f"  {m['file']:28} {m['field']:18} expected={m['expected']!r} got={m['got']!r}")
    Path("out").mkdir(exist_ok=True)
    Path("out/electrical_eval.json").write_text(json.dumps({"report": report, "misses": misses}, indent=1, default=str))


if __name__ == "__main__":
    main()
