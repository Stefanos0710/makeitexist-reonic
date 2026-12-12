"""Score the live agents on the held-out generated photos (eval/synthetic/spec.yaml, `drop: true` skipped).

  python eval/synthetic/score.py

Three checks per photo, all live (needs OPENAI_API_KEY; vision results are cached like the main pipeline):
  sorter      photo_sorter category / hot_water / quality issues
  electrical  electrical vision fields (numbers compared as numbers, meter numbers without spaces)
  flags       the full pipeline on that one photo: flag texts that must / must not appear
Also lists "guessed" numbers: the photo has no readable value but the model returned one (must never happen).
Writes out/synthetic_scores.json."""
from __future__ import annotations

import json
import os
import sys
from pathlib import Path

import yaml

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

from copilot.tracing import VISION_MODEL  # noqa: E402  (also loads .env)

HERE = Path(__file__).resolve().parent
NO_GUESS = ["meter_reading_kwh", "meter_number", "main_fuse_a"]


def same(field: str, want, got) -> bool:
    if field == "meter_reading_kwh" and want is not None and got is not None:
        try:
            return abs(float(str(want).replace(",", ".")) - float(str(got).replace(",", "."))) < 0.05
        except ValueError:
            return False
    if field == "meter_number" and want is not None and got is not None:
        return str(want).replace(" ", "").upper() == str(got).replace(" ", "").upper()
    if isinstance(want, list):
        return sorted(want) == sorted(got or [])
    return want == got


def main() -> None:
    if not os.getenv("OPENAI_API_KEY") or "1" in (os.getenv("ELECTRICAL_OFFLINE"), os.getenv("SORTER_OFFLINE")):
        sys.exit("Needs OPENAI_API_KEY and live mode: offline labels do not know these photos.")
    from copilot import orchestrator
    from copilot.agents.base import VisitContext
    from copilot.agents.electrical.vision import observe_all
    from copilot.agents.photo_sorter.agent import sort_all
    from copilot.checklist import flatten, load_checklist

    spec = yaml.safe_load((HERE / "spec.yaml").read_text())
    photos = [p for p in spec["photos"] if not p.get("drop") and (HERE / "photos" / f"{p['id']}.jpg").exists()]
    missing = [p["id"] for p in spec["photos"] if not p.get("drop") and p not in photos]
    paths = [HERE / "photos" / f"{p['id']}.jpg" for p in photos]
    sorts = {s.file: s for s in sort_all(paths)}
    obs = {o.file: o for o in observe_all(paths)}
    checklist = flatten(load_checklist("data/checklist.example.en.json"))

    hits = {"sorter": [0, 0], "electrical": [0, 0], "flags": [0, 0]}
    misses, guesses, rows = [], [], {}
    for p, path in zip(photos, paths):
        e, name, row = p["expect"], path.name, {}
        for field, want in e.get("sorter", {}).items():
            got = getattr(sorts[name], field)
            ok = same(field, want, got)
            hits["sorter"][0] += ok
            hits["sorter"][1] += 1
            if not ok:
                misses.append((p["id"], f"sorter.{field}", want, got))
        for field, want in e.get("electrical", {}).items():
            got = getattr(obs[name], field)
            ok = same(field, want, got)
            hits["electrical"][0] += ok
            hits["electrical"][1] += 1
            if not ok:
                misses.append((p["id"], f"electrical.{field}", want, got))
            if field in NO_GUESS and want is None and got is not None:
                guesses.append((p["id"], field, got))
        if "flags" in e:
            out = orchestrator.run(VisitContext(checklist_items=checklist, photos=[path]))
            texts = [f.text.lower() for f in out.flags]
            row["flags"] = [f.text for f in out.flags]
            for must in e["flags"].get("must", []):
                ok = any(must.lower() in t for t in texts)
                hits["flags"][0] += ok
                hits["flags"][1] += 1
                if not ok:
                    misses.append((p["id"], "flag missing", must, row["flags"]))
            for bad in e["flags"].get("must_not", []):
                ok = not any(bad.lower() in t for t in texts)
                hits["flags"][0] += ok
                hits["flags"][1] += 1
                if not ok:
                    misses.append((p["id"], "unwanted flag", bad, row["flags"]))
        rows[p["id"]] = row

    print(f"model {VISION_MODEL}: {len(photos)} photos scored" + (f", {len(missing)} not generated yet: {missing}" if missing else ""))
    for k, (h, t) in hits.items():
        print(f"  {k:11} {h}/{t}" + (f"  {h / t:.0%}" if t else ""))
    print(f"  guessed numbers: {len(guesses)}")
    for m in misses:
        print(f"  MISS {m[0]:36} {m[1]:28} expected={m[2]!r} got={m[3]!r}")
    for g in guesses:
        print(f"  GUESSED {g[0]:33} {g[1]} = {g[2]!r}")
    Path("out").mkdir(exist_ok=True)
    Path("out/synthetic_scores.json").write_text(json.dumps(
        {"hits": hits, "misses": misses, "guesses": guesses, "photos": rows}, indent=1, default=str))


if __name__ == "__main__":
    main()
