"""CLI runner for the Roof agent.

Usage:
  ROOF_OFFLINE=1 python -m copilot.agents.roof data/images/img_ud0zlwud0zlwud0z.jpg data/images/img_j2dsl7j2dsl7j2ds.jpg
  python -m copilot.agents.roof <photos...>
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

from copilot.agents.base import VisitContext
from copilot.agents.roof.agent import run
from copilot.checklist import flatten, load_checklist


def main(argv: list[str]) -> None:
    if not argv:
        print("Usage: python -m copilot.agents.roof <photo1.jpg> [photo2.jpg ...]", file=sys.stderr)
        sys.exit(1)

    checklist_items = flatten(load_checklist("data/checklist.example.en.json"))
    ctx = VisitContext(
        checklist_items=checklist_items,
        photos=[Path(a) for a in argv],
    )
    out = run(ctx)
    payload = {
        "items": [i.model_dump() for i in out.items],
        "flags": [f.model_dump() for f in out.flags],
        "photo_labels": [p.model_dump() for p in ctx.photo_labels],
    }
    print(json.dumps(payload, indent=2))


if __name__ == "__main__":
    main(sys.argv[1:])
