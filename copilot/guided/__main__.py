"""Terminal test harness for guided capture (no UI needed).

  python -m copilot.guided demo [old_house|modern_house|gaps]   scripted walk-through on the Reonic photos
  python -m copilot.guided interactive [--part electrical]      you type photo paths / answers step by step

ELECTRICAL_OFFLINE=1 uses the hand-labelled golden observations (no API key, photos needn't exist locally).
"""
from __future__ import annotations

import argparse
import json
from pathlib import Path

from copilot.guided.session import GuidedSession

IMG = Path("data/images")

# (action, step_id or None, value). Photos named by their Reonic file name.
SCRIPTS = {
    # Old house: closed meter cabinet first (retake), board on wood + 2 meters + mixed fuses -> branches open.
    "old_house": [
        ("photo", None, "img_jjtt1yjjtt1yjjtt.jpg"),      # wood board, 2 meters, mixed fuses
        ("photo", None, "img_dojgfxdojgfxdojg.jpg"),      # meter close-up with glare -> retake
        ("photo", None, "img_a7y88la7y88la7y8.jpg"),      # readable Ferraris close-up
        ("photo", None, "img_7fn4l17fn4l17fn4.jpg"),      # 2nd meter (branch: meter_count >= 2)
        ("skip", None, "Wall photo not possible, cabinet in a narrow corridor"),  # branch: screw fuses
        ("photo", None, "img_z587n9z587n9z587.jpg"),      # HAK, closed cover -> fuse not guessed
        ("skip", None, None),                             # 'No label'
        ("answer", "q_meter_count", "1"),                 # consultant says 1, photo shows 2 -> conflict flag
        ("answer", "q_planned_loads", ["Heat pump"]),
    ],
    "modern_house": [
        ("photo", None, "img_r6syotr6syotr6sy.jpg"),      # meter close-up first -> saved for the next step
        ("photo", None, "img_sevd9xsevd9xsevd.jpg"),
        ("photo", None, "img_jqbxgmjqbxgmjqbx.jpg"),      # HAK with readable 35 A -> no label step
        ("answer", "q_meter_count", "1"),
        ("answer", "q_meter_location", "hallway"),
        ("answer", "q_planned_loads", ["Wallbox", "Heat pump"]),
    ],
    "gaps": [
        ("photo", None, "img_j2dsl7j2dsl7j2ds.jpg"),      # roof photo at the cabinet step -> retake
        ("photo", None, "img_rmd9u5rmd9u5rmd9.jpg"),      # cabinet from too far -> retake
        ("photo", None, "img_299wuk299wuk299w.jpg"),      # ok, but free meter space unclear (tip)
        ("photo", None, "img_dojgfxdojgfxdojg.jpg"),      # meter close-up with glare -> retake
        ("force", None, "img_dojgfxdojgfxdojg.jpg"),      # 'use anyway' -> reading still unreadable
        ("skip", None, "Display unreadable, no better angle"),
        ("skip", None, "Can't find the service connection box"),
        ("answer", "q_meter_count", "one"),               # not an option -> error shown, then retried
        ("answer", "q_meter_count", "1 meter"),
        ("answer", "q_planned_loads", ["Neither"]),
    ],
}


def _show_step(s: GuidedSession):
    cur = s.current()
    if cur is None:
        print("\n== all steps done. Add more photos or confirm. ==")
        return
    v = s.step_view(cur)
    print(f"\n[{v['title']}] {v['prompt']}")
    if v.get("hint"):
        print(f"   hint: {v['hint']}")
    if cur.kind == "question":
        print(f"   answer: {v['answer']}")


def _print_summary(out: dict, s: GuidedSession):
    titles = {i.id: i.title for i in s.checklist}
    print("\n================ SUMMARY ================")
    seen = set()
    for iid, r in out["items"].items():
        t = titles.get(iid, iid)
        if t in seen:
            continue
        seen.add(t)
        val = r["value"] if not isinstance(r["value"], dict) else list(r["value"].values())
        print(f"  {r['status']:<12} {t}: {val}" + (f"   ({r['note']})" if r["note"] else ""))
    print("\nFLAGS")
    for f in out["flags"]:
        print(f"  [{f['level']}] {f['text']}")
    print("\nOPEN:", ", ".join(out["open_items"]) or "-")


def demo(name: str):
    s = GuidedSession("electrical")
    for action, step_id, value in SCRIPTS[name]:
        _show_step(s)
        if action in ("photo", "force"):
            fb = s.submit_photo(IMG / value, step_id=step_id, force=action == "force")
            print(f"   >> photo {value}: {fb.status.upper()}  {fb.message}")
            for w in fb.warnings:
                print(f"      ! {w}")
        elif action == "answer":
            try:
                r = s.answer(step_id, value)
            except ValueError as e:
                print(f"   >> answer {value!r}: error, {e}")
                continue
            print(f"   >> answer {value!r}" + ("".join(f"\n      ! {c}" for c in r["conflicts"])))
        else:
            r = s.skip(step_id, value)
            print(f"   >> skipped: {r['reason']}")
    _show_step(s)
    _print_summary(s.confirm(), s)


def interactive(part: str):
    s = GuidedSession(part)
    print("Commands: a photo path | 'skip [reason]' | 'force <path>' | 'summary' | 'confirm' | 'quit'. "
          "For questions just type the answer (multi: comma separated).")
    while True:
        _show_step(s)
        line = input("> ").strip()
        if line in ("quit", "q"):
            return
        if line == "summary":
            _print_summary(s.summary(), s)
            continue
        if line == "confirm":
            _print_summary(s.confirm(), s)
            return
        try:
            cur = s.current()
            if line.startswith("skip"):
                print("   skipped:", s.skip(None, line[4:].strip() or None)["reason"])
            elif cur is not None and cur.kind == "question":
                val = [v.strip() for v in line.split(",")] if cur.answer.get("type") == "multi" else line
                r = s.answer(cur.id, val)
                for c in r["conflicts"]:
                    print("   !", c)
            else:
                force = line.startswith("force ")
                fb = s.submit_photo(Path(line[6:] if force else line), force=force)
                print(f"   {fb.status.upper()}: {fb.message}")
                for w in fb.warnings:
                    print("   !", w)
        except (ValueError, KeyError) as e:
            print("   error:", e)


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("mode", choices=["demo", "interactive"])
    ap.add_argument("script", nargs="?", default="old_house", choices=list(SCRIPTS))
    ap.add_argument("--part", default="electrical")
    ap.add_argument("--json", action="store_true", help="demo: print the confirmed summary as JSON")
    a = ap.parse_args()
    if a.mode == "demo":
        demo(a.script)
    else:
        interactive(a.part)
