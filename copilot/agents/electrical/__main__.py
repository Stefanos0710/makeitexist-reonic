"""Run the electrical agent on some photos and print the checklist answers + flags.

  python -m copilot.agents.electrical data/images/img_hsizg1hsizg1hsiz.jpg data/images/img_z587n9z587n9z587.jpg
  python -m copilot.agents.electrical --annotate data/images/img_1l7ird1l7ird1l7i.jpg   # + boxes -> out/annotated/
  ELECTRICAL_OFFLINE=1 python -m copilot.agents.electrical ...   # golden labels instead of the vision model
"""
import sys
from pathlib import Path

from copilot.agents.base import VisitContext
from copilot.agents.electrical import agent
from copilot.agents.electrical.vision import observe_all, offline
from copilot.checklist import flatten, load_checklist


def main(args: list[str]) -> None:
    do_annotate = "--annotate" in args
    paths = [a for a in args if not a.startswith("--")] or [str(p) for p in sorted(Path("data/images").glob("*.jpg"))]
    cl = flatten(load_checklist("data/checklist.example.en.json"))
    title = {i.id: i.title for i in cl}
    photos = [Path(p) for p in paths]
    out = agent.run(VisitContext(checklist_items=cl, photos=photos))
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
        where = sorted({f"{e.file}:{e.region}" if e.region else e.file for e in f.evidence if e.type == "photo"})
        print(f"  {f.level.upper():6} {f.text}")
        if where:
            print(f"{'':9}at: {', '.join(where)}")
    if do_annotate:
        from copilot.annotate import annotate
        context, irrelevant = agent.annotation_context(observe_all(photos))   # cached / golden, no new LLM calls
        written = annotate(photos, out.items, out.flags, titles=title, context=context, irrelevant=irrelevant,
                           banner_text="NOT RELEVANT for the electrical check")
        print(f"\nannotated photos: {len(written)} -> {written[0].parent if written else '-'}")


if __name__ == "__main__":
    main(sys.argv[1:])
