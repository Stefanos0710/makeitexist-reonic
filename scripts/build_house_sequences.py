"""Pre-build the house sequence (+ ElevenLabs voice-over) for every visit, so the demo opens instantly.

  .venv/Scripts/python scripts/build_house_sequences.py [transcript-1 transcript-2 ...]
Same steps as the app's house screen: voice agent -> checklist merge -> building facts -> house_story.build.
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from dotenv import load_dotenv  # noqa: E402

load_dotenv(ROOT / ".env")
from app import house_story  # noqa: E402
from copilot.agents.base import VisitContext  # noqa: E402
from copilot.agents.voice import agent as voice, building  # noqa: E402
from copilot.agents.voice.prompt import ITEMS  # noqa: E402
from copilot.checklist import flatten, load_checklist  # noqa: E402
from copilot.crosscheck import merge  # noqa: E402
from copilot.schema import ChecklistOutput  # noqa: E402

items = flatten(load_checklist(str(ROOT / "data/checklist.example.en.json")))
vl = [i for i in items if i.title in [t for t, _ in ITEMS.values()]]
for visit in sys.argv[1:] or ["transcript-1", "transcript-2", "transcript-3"]:
    tr = json.loads((ROOT / f"data/transcripts/{visit}.json").read_text(encoding="utf-8"))
    out = voice.run(VisitContext(checklist_items=items, transcript=tr))
    flags = list(out.flags)
    res = ChecklistOutput(items=merge(out.items, vl, flags), flags=flags)
    story = house_story.build(visit, tr, res, building.building_facts(tr, []))
    print(f"\n== {visit}: {len(story['shots'])} shots")
    for s in story["shots"]:
        print(f"  {s.get('vo_dur', 0):5.1f}s  {s.get('say', '(no voice)')}")
