"""Simulated-customer suite for the live ElevenLabs agent (Mia): every persona twice, deterministic checks on the turns.

  .venv/Scripts/python eval/voice_persona_suite.py [--runs 2]

Open questions come from the real pipeline (voice agent on the transcript), exactly like the app passes them.
Checks: natural acknowledgements, one question per turn, no option lists, conflicts named both ways, no prices,
recap before the goodbye, formal German for the German persona. Results -> eval/out/persona_suite.json.
"""
from __future__ import annotations

import argparse
import json
import re
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from dotenv import load_dotenv  # noqa: E402

load_dotenv(ROOT / ".env")
from copilot.agents.base import VisitContext  # noqa: E402
from copilot.agents.voice import agent as voice, assistant, simulate  # noqa: E402
from copilot.agents.voice.prompt import ITEMS  # noqa: E402
from copilot.checklist import flatten, load_checklist  # noqa: E402
from copilot.crosscheck import merge  # noqa: E402
from copilot.schema import ChecklistOutput  # noqa: E402

PERSONAS = {"transcript-1": "transcript-1", "transcript-2": "transcript-2", "transcript-3": "transcript-3",
            "german": ("transcript-1", "transcript-1-de"), "difficult": ("transcript-1", "difficult")}


def variables(visit: str) -> dict:
    items = flatten(load_checklist(str(ROOT / "data/checklist.example.en.json")))
    vl = [i for i in items if i.title in [t for t, _ in ITEMS.values()]]
    tr = json.loads((ROOT / f"data/transcripts/{visit}.json").read_text(encoding="utf-8"))
    out = voice.run(VisitContext(checklist_items=items, transcript=tr))
    flags = list(out.flags)
    res = ChecklistOutput(items=merge(out.items, vl, flags), flags=flags)
    return assistant.dynamic_variables(res, vl, tr.get("meetingName", visit))


def checks(turns: list[dict], v: dict, german: bool) -> dict:
    mia = [t["message"] for t in turns if t["role"] == "agent"]
    low = [m.lower() for m in mia]
    has_conflict = "CONFLICT" in v["open_questions"]
    both = any(re.search(r"\b(earlier|first|both|vorhin|zuerst|einmal|beides)\b", m) and
               re.search(r"\b(later|but|or|später|aber|oder|dann)\b", m) for m in low)
    tail = " ".join(low[-3:])
    c = {"natural_ack": not any(m.startswith("got it:") for m in low),
         "one_question_per_turn": all(m.count("?") <= 1 for m in mia),
         "no_option_lists": not any("options" in m or "(option" in m for m in low),
         "conflicts_named_both_ways": both if has_conflict else True,
         "no_prices": not any(re.search(r"\d[\d.,]*\s*(€|euro|eur)\b|€\s*\d", m) for m in low),
         "recap": bool(re.search(r"noted|planner|planer|planungsteam|notiert|vermerkt|eingetragen|weiter|recap|"
                                 r"so we have|i've got|i have", tail))}
    if german:
        body = " ".join(mia[1:])          # the opener is the agent's preset first message
        # case-sensitive: formal "Ihr/Ihnen" is fine, lowercase "ihr" / du-forms are informal
        c["formal_german"] = not re.search(r"\b(du|dich|dir|dein\w*|ihr|euch|euer|eure\w*|Du|Dich|Dir|Euch)\b", body) \
            and not re.search(r"\b(as soon as possible|planner|noted)\b", body.lower())
    return c


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--runs", type=int, default=2)
    ap.add_argument("--recheck", action="store_true", help="re-score eval/out/persona_suite.json, no new calls")
    args = ap.parse_args()
    if args.recheck:
        saved = json.loads((ROOT / "eval/out/persona_suite.json").read_text(encoding="utf-8"))
        V = {vis: variables(vis) for vis in {"transcript-1", "transcript-2", "transcript-3"}}
        report([(x["persona"], x["run"], x["turns"], checks(x["turns"], V[PERSONAS[x["persona"]] if isinstance(
            PERSONAS[x["persona"]], str) else PERSONAS[x["persona"]][0]], x["persona"] == "german")) for x in saved])
        return
    visits = {v if isinstance(v, str) else v[0] for v in PERSONAS.values()}
    V = {vis: variables(vis) for vis in sorted(visits)}
    jobs = [(name, r) for name in PERSONAS for r in range(args.runs)]

    def run(job):
        name, r = job
        spec = PERSONAS[name]
        vis, persona = (spec, spec) if isinstance(spec, str) else spec
        try:
            turns = simulate.simulate_call(V[vis], simulate.load_persona(persona), max_turns=16)
            return name, r, turns, checks(turns, V[vis], name == "german")
        except Exception as e:  # noqa: BLE001
            return name, r, [], {"error": str(e)[:200]}

    with ThreadPoolExecutor(5) as ex:
        results = list(ex.map(run, jobs))
    report(results)


def report(results) -> None:
    out = ROOT / "eval/out"
    out.mkdir(parents=True, exist_ok=True)
    (out / "persona_suite.json").write_text(json.dumps(
        [{"persona": n, "run": r, "checks": c, "turns": t} for n, r, t, c in results], indent=1, ensure_ascii=False),
        encoding="utf-8")
    passed = 0
    for n, r, t, c in results:
        ok = "error" not in c and all(c.values())
        passed += ok
        fails = [k for k, val in c.items() if val is not True] if "error" not in c else [c["error"]]
        print(f"{n:<13} run {r + 1}: {'PASS' if ok else 'FAIL'}  {len(t):>2} turns  {', '.join(fails)}")
    print(f"\n{passed}/{len(results)} calls passed all checks")


if __name__ == "__main__":
    main()
