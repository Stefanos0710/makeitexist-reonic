"""Voice agent vs. our hand labels on Reonic's real transcripts.

  python eval/voice_eval.py                 # local score table
  python eval/voice_eval.py --langfuse      # + Langfuse dataset 'voice-transcripts', one experiment run per prompt
                                            #   version (compare runs side by side in the Langfuse UI)
Needs data/transcripts/ (scripts/setup_data.py) and OPENAI_API_KEY (or a warm out/cache/voice)."""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from copilot.agents.base import VisitContext  # noqa: E402
from copilot.agents.voice import agent as voice  # noqa: E402
from copilot.agents.voice.extract import system_prompt  # noqa: E402
from copilot.checklist import flatten, load_checklist  # noqa: E402
from copilot.crosscheck import merge  # noqa: E402

GOLDEN = Path("eval/voice_golden.json")
DATASET = "voice-transcripts"
ITEMS = flatten(load_checklist("data/checklist.example.en.json"))


def run_one(transcript: dict) -> dict:
    """Voice agent + crosscheck alone (so conflicts/missing look like in the full pipeline). title -> ItemResult."""
    out = voice.run(VisitContext(checklist_items=ITEMS, transcript=transcript))
    merged = merge(out.items, ITEMS, [])
    by_title = {}
    for it in ITEMS:
        by_title.setdefault(it.title, merged.get(it.id))
    return by_title


def score_one(got: dict, expected: dict) -> tuple[dict, list[str]]:
    hits, rows = {"value": 0, "status": 0}, []
    for title, exp in expected.items():
        r = got.get(title)
        v, st = (r.value, r.status) if r else (None, "missing")
        if "contains" in exp:
            ok_v = isinstance(v, str) and exp["contains"] in v
        elif isinstance(exp.get("value"), list):
            ok_v = isinstance(v, list) and sorted(v) == sorted(exp["value"])
        else:
            ok_v = v == exp.get("value")
        ok_s = st == exp.get("status", "filled")
        hits["value"] += ok_v
        hits["status"] += ok_s
        rows.append(f"  {'OK ' if ok_v and ok_s else 'MISS'} {title[:55]:55} got {v!r} [{st}]")
    n = max(len(expected), 1)
    return {"value_acc": hits["value"] / n, "status_acc": hits["status"] / n}, rows


def load_transcript(name: str) -> dict:
    return json.loads(Path(f"data/transcripts/{name}.json").read_text(encoding="utf-8"))


def local(golden: dict) -> None:
    for name, expected in golden.items():
        s, rows = score_one(run_one(load_transcript(name)), expected)
        print(f"{name}: values {s['value_acc']:.0%}  status {s['status_acc']:.0%}")
        print("\n".join(rows))


def with_langfuse(golden: dict) -> None:
    from copilot.tracing import get_client

    lf = get_client()
    if lf is None:
        sys.exit("Langfuse keys missing in .env")
    try:
        lf.get_dataset(DATASET)
    except Exception:  # noqa: BLE001
        lf.create_dataset(name=DATASET, description="Reonic transcripts with our expected voice-agent answers")
    for name, expected in golden.items():  # upsert by id: re-running keeps one item per transcript
        lf.create_dataset_item(dataset_name=DATASET, id=f"voice-{name}", input={"transcript": name},
                               expected_output=expected)
    run_name = f"voice-{system_prompt(ITEMS)[1]}"
    for item in lf.get_dataset(DATASET).items:
        name = item.input["transcript"]
        with item.run(run_name=run_name) as span:
            got = run_one(load_transcript(name))
            s, rows = score_one(got, item.expected_output)
            span.update(output={t: (r.value if r else None) for t, r in got.items() if t in item.expected_output})
            span.score_trace(name="value_acc", value=s["value_acc"])
            span.score_trace(name="status_acc", value=s["status_acc"])
        print(f"{name}: values {s['value_acc']:.0%}  status {s['status_acc']:.0%}  -> Langfuse run '{run_name}'")
        print("\n".join(rows))
    lf.flush()


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--langfuse", action="store_true")
    args = ap.parse_args()
    golden = {k: v for k, v in json.loads(GOLDEN.read_text(encoding="utf-8")).items() if not k.startswith("_")}
    (with_langfuse if args.langfuse else local)(golden)
