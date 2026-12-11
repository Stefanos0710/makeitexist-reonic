"""Run the electrical agent on some photos and print the checklist answers + flags.

  python -m copilot.agents.electrical data/images/img_hsizg1hsizg1hsiz.jpg data/images/img_z587n9z587n9z587.jpg
  ELECTRICAL_OFFLINE=1 python -m copilot.agents.electrical ...   # golden labels instead of the vision model
"""
import sys
from pathlib import Path

from copilot.agents.base import VisitContext
from copilot.agents.electrical import agent
from copilot.agents.electrical.vision import offline
from copilot.checklist import flatten, load_checklist


def main(paths: list[str]) -> None:
    cl = flatten(load_checklist("data/checklist.example.en.json"))
    title = {i.id: i.title for i in cl}
    out = agent.run(VisitContext(checklist_items=cl, photos=[Path(p) for p in paths]))
    print(f"mode: {'OFFLINE (golden labels)' if offline() else 'vision model'}\n")
    seen = set()
    for r in out.items:
        if title[r.item_id] in seen:
            continue
        seen.add(title[r.item_id])
        v = r.value if not isinstance(r.value, dict) else [f for fs in r.value.values() for f in fs]
        print(f"[{r.status:11}] {title[r.item_id][:48]:48} = {v}")
        if r.note:
            print(f"{'':15}note: {r.note}")
    print("\nFLAGS")
    for f in out.flags:
        print(f"  {f.level.upper():6} {f.text}")


if __name__ == "__main__":
    main(sys.argv[1:] or [str(p) for p in sorted(Path("data/images").glob("*.jpg"))])
