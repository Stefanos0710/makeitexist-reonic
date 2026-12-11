"""Simulated customer call, end to end, without the UI.

  python scripts/simulate_call.py transcript-1            # call + checklist before/after
  python scripts/simulate_call.py transcript-1 --audio    # + out/media/calls/transcript-1.mp3 (two voices)

transcript -> voice agent -> open questions -> ElevenLabs assistant calls the simulated homeowner
(eval/personas/<visit>.md) -> answers back into the checklist -> what changed + what is still open."""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from dotenv import load_dotenv  # noqa: E402

load_dotenv(".env")

from copilot.agents.base import VisitContext  # noqa: E402
from copilot.agents.voice import agent as voice  # noqa: E402
from copilot.agents.voice import assistant, simulate  # noqa: E402
from copilot.agents.voice.prompt import ITEMS  # noqa: E402
from copilot.checklist import flatten, load_checklist  # noqa: E402
from copilot.crosscheck import merge  # noqa: E402
from copilot.schema import ChecklistOutput  # noqa: E402

CHECKLIST = flatten(load_checklist("data/checklist.example.en.json"))
VOICE_LIST = [i for i in CHECKLIST if i.title in [t for t, _ in ITEMS.values()]]


def analyse(transcript: dict, notes: list[str]) -> ChecklistOutput:
    out = voice.run(VisitContext(checklist_items=CHECKLIST, transcript=transcript, voice_notes=notes))
    flags = list(out.flags)
    return ChecklistOutput(items=merge(out.items, VOICE_LIST, flags), flags=flags)


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("visit", help="transcript-1 | transcript-2 | transcript-3")
    ap.add_argument("--audio", action="store_true")
    args = ap.parse_args()
    transcript = json.loads(Path(f"data/transcripts/{args.visit}.json").read_text(encoding="utf-8"))

    before = analyse(transcript, [])
    variables = assistant.dynamic_variables(before, VOICE_LIST, transcript.get("meetingName", args.visit))
    print("OPEN QUESTIONS\n" + variables["open_questions"])
    turns = simulate.simulate_call(variables, simulate.load_persona(args.visit))
    print("\nCALL")
    for t in turns:
        print(f"  {'AGENT   ' if t['role'] == 'agent' else 'CUSTOMER'} {t['message']}")
    if args.audio:
        print("\naudio:", simulate.render_audio(turns, f"out/media/calls/{args.visit}.mp3"))

    after = analyse(transcript, simulate.turns_to_notes(turns))
    print("\nCHANGED BY THE CALL")
    for it in VOICE_LIST:
        b, a = before.items.get(it.id), after.items.get(it.id)
        if b and a and (b.status, b.value) != (a.status, a.value) and it.type != "Freetext":
            print(f"  {it.title[:50]:50} {b.status} -> {a.status}: {a.value!r}")
    print("\nSTILL OPEN:", assistant.open_questions(after, VOICE_LIST) or "nothing")


if __name__ == "__main__":
    main()
