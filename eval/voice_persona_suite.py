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
from copilot.agents.voice import agent as voice, assistant, call_answers, simulate  # noqa: E402
from copilot.agents.voice.prompt import ITEMS  # noqa: E402
from copilot.checklist import flatten, load_checklist  # noqa: E402
from copilot.crosscheck import merge  # noqa: E402
from copilot.schema import ChecklistOutput  # noqa: E402

PERSONAS = {"transcript-1": "transcript-1", "transcript-2": "transcript-2", "transcript-3": "transcript-3",
            "german": ("transcript-1", "transcript-1-de"), "difficult": ("transcript-1", "difficult"),
            "full-checklist": ("__all_open__", "full-checklist")}
ITEMS_ALL = flatten(load_checklist(str(ROOT / "data/checklist.example.en.json")))


def variables(visit: str) -> dict:
    """Open questions over the WHOLE checklist, exactly like the app passes them to Mia."""
    items = ITEMS_ALL
    if visit == "__all_open__":                 # nothing known yet: Mia has to ask everything
        return assistant.dynamic_variables(ChecklistOutput(items=merge([], items, []), flags=[]), items,
                                           "the full checklist test")
    tr = json.loads((ROOT / f"data/transcripts/{visit}.json").read_text(encoding="utf-8"))
    out = voice.run(VisitContext(checklist_items=items, transcript=tr))
    flags = list(out.flags)
    res = ChecklistOutput(items=merge(out.items, items, flags), flags=flags)
    return assistant.dynamic_variables(res, items, tr.get("meetingName", visit))


def stored_answers(turns: list[dict]) -> dict:
    """Full-checklist persona: run the same storage path as the app (voice notes for the voice scope + call_answers
    for the rest), then score item by item against eval/personas/full-checklist.json."""
    exp = json.loads((ROOT / "eval/personas/full-checklist.json").read_text(encoding="utf-8"))
    items = ITEMS_ALL
    out = voice.run(VisitContext(checklist_items=items, transcript={"segments": []},
                                 voice_notes=simulate.turns_to_notes(turns)))
    mia, _unknown = call_answers.from_call(turns, items)
    merged = merge(out.items + mia, items, [])
    title = {i.id: i.title for i in items}
    filled = {}
    for k, r in merged.items():
        if r.status == "filled" and r.value not in (None, "", [], {}) and r.evidence and all(e.quote for e in r.evidence):
            filled.setdefault(title[k], r.value)

    def ok(t, spec):
        v = filled.get(t)
        if v is None:
            return False
        if "value" in spec:
            return (sorted(v) == sorted(spec["value"])) if isinstance(spec["value"], list) else v == spec["value"]
        text = (", ".join(v) if isinstance(v, list) else str(v)).lower().replace("-", " ")
        words = {"15": "fifteen", "35": "thirty five", "80": "eighty", "1971": "nineteen seventy one"}
        want = spec["contains"].lower()
        return want in text or (want in words and words[want] in text)

    right = [t for t, spec in exp["expected"].items() if ok(t, spec)]
    missed = {t: filled.get(t) for t in exp["expected"] if t not in right}
    kept_open = [t for t in exp["dont_know"] if t not in filled]
    invented = [t for t in filled if t not in exp["expected"] and t not in exp["dont_know"]]
    return {"stored_right": len(right), "known": len(exp["expected"]), "missed": missed,
            "dont_know_open": f"{len(kept_open)}/{len(exp['dont_know'])}", "invented": invented}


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
    ap.add_argument("--only", help="comma-separated persona names, e.g. full-checklist")
    args = ap.parse_args()
    if args.recheck:
        saved = json.loads((ROOT / "eval/out/persona_suite.json").read_text(encoding="utf-8"))
        V = {vis: variables(vis) for vis in {"transcript-1", "transcript-2", "transcript-3", "__all_open__"}}
        report([(x["persona"], x["run"], x["turns"], checks(x["turns"], V[PERSONAS[x["persona"]] if isinstance(
            PERSONAS[x["persona"]], str) else PERSONAS[x["persona"]][0]], x["persona"] == "german")) for x in saved])
        return
    ap_only = getattr(args, "only", None)
    names = [n for n in PERSONAS if not ap_only or n in ap_only.split(",")]
    visits = {(PERSONAS[n] if isinstance(PERSONAS[n], str) else PERSONAS[n][0]) for n in names}
    V = {vis: variables(vis) for vis in sorted(visits)}
    jobs = [(name, r) for name in names for r in range(args.runs)]

    def run(job):
        name, r = job
        spec = PERSONAS[name]
        vis, persona = (spec, spec) if isinstance(spec, str) else spec
        try:
            full = name == "full-checklist"
            turns = simulate.simulate_call(V[vis], simulate.load_persona(persona), max_turns=50,
                                           timeout_s=900)
            c = checks(turns, V[vis], name == "german")
            if full:
                st = stored_answers(turns)
                c["stored_90pct"] = st["stored_right"] / st["known"] >= 0.9
                c["dont_know_stays_open"] = st["dont_know_open"].split("/")[0] == st["dont_know_open"].split("/")[1]
                c["no_invented_values"] = not st["invented"]
                c["_detail"] = st
            return name, r, turns, c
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
        core = {k: v for k, v in c.items() if not k.startswith("_")}
        ok = "error" not in c and all(core.values())
        passed += ok
        fails = [k for k, val in core.items() if val is not True] if "error" not in c else [c["error"]]
        print(f"{n:<15} run {r + 1}: {'PASS' if ok else 'FAIL'}  {len(t):>2} turns  {', '.join(fails)}")
        if "_detail" in c:
            d = c["_detail"]
            print(f"{'':<15}   stored right {d['stored_right']}/{d['known']}, don't-know kept open {d['dont_know_open']},"
                  f" invented {d['invented'] or 'none'}; missed: {d['missed']}")
    print(f"\n{passed}/{len(results)} calls passed all checks")


if __name__ == "__main__":
    main()
