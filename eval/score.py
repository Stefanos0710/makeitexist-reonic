"""Score pipeline output against a hand-written expected.json (our own test cases = judging criterion).
expected.json: {"items": {item_id: {"value": ..., "status": ...}}, "must_flag": ["asbestos", "meter cabinet"]}
Prints per-item accuracy, status accuracy, flag recall. Push scores to Langfuse (Aditya)."""
from __future__ import annotations

import json
import sys
from pathlib import Path


def score(output: dict, expected: dict) -> dict:
    exp_items = expected.get("items", {})
    val_ok = status_ok = 0
    misses = []
    for iid, exp in exp_items.items():
        got = output.get("items", {}).get(iid, {})
        v = got.get("value")
        if isinstance(v, list) and isinstance(exp.get("value"), list):
            same = sorted(v) == sorted(exp["value"])
        else:
            same = v == exp.get("value")
        val_ok += same
        status_ok += got.get("status") == exp.get("status", "filled")
        if not same:
            misses.append({"item_id": iid, "expected": exp.get("value"), "got": v})
    flag_text = " ".join(f"{f['text']} {f.get('explanation') or ''}".lower() for f in output.get("flags", []))
    must = expected.get("must_flag", [])
    flag_hits = [m for m in must if m.lower() in flag_text]
    n = max(len(exp_items), 1)
    return {"value_acc": val_ok / n, "status_acc": status_ok / n,
            "flag_recall": len(flag_hits) / len(must) if must else 1.0,   # no flag expected: nothing to miss "misses": misses,
            "missed_flags": [m for m in must if m not in flag_hits]}


if __name__ == "__main__":
    out = json.loads(Path(sys.argv[1]).read_text())
    exp = json.loads(Path(sys.argv[2]).read_text())
    print(json.dumps(score(out, exp), indent=2))
