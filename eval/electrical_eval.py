"""Score the vision step (current OPENAI_VISION_MODEL) against the hand-labelled golden file.

  python eval/electrical_eval.py            # runs the vision model on all 48 photos (cached), prints accuracy
Every non-golden photo must come back as not_electrical. Boxes are scored by overlap (IoU) with the golden boxes.
To compare several models (accuracy, boxes, cost, speed) use eval/compare_models.py."""
from __future__ import annotations

import json
import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from copilot.agents.electrical.vision import load_golden, observe_all  # noqa: E402
from copilot.tracing import VISION_MODEL  # noqa: E402
from eval.vision_metrics import compare  # noqa: E402


def main():
    if os.getenv("ELECTRICAL_OFFLINE") == "1" or not os.getenv("OPENAI_API_KEY"):
        sys.exit("Needs OPENAI_API_KEY (offline mode would just compare the golden file with itself).")
    photos = sorted(Path("data/images").glob("*.jpg"))
    pred = {o.file: o for o in observe_all(photos)}
    r = compare(load_golden(synthetic=False), pred)
    print(f"model: {VISION_MODEL}")
    print(json.dumps(r["fields"], indent=1))
    print(f"field accuracy {r['field_acc']:.0%}   critical fields {r['critical_acc']:.0%}   "
          f"boxes hit {r['box_hit_rate']:.0%} (mean IoU {r['box_mean_iou']:.2f})   guessed numbers {len(r['guessed_numbers'])}")
    print(f"\n{len(r['misses'])} mismatches:")
    for m in r["misses"]:
        print(f"  {m['file']:28} {m['field']:18} expected={m['expected']!r} got={m['got']!r}")
    for g in r["guessed_numbers"]:
        print(f"  GUESSED {g['file']:20} {g['field']} = {g['got']!r} (golden: not readable)")
    Path("out").mkdir(exist_ok=True)
    Path("out/electrical_eval.json").write_text(json.dumps({"model": VISION_MODEL, **r}, indent=1, default=str))


if __name__ == "__main__":
    main()
