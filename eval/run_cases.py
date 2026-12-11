"""Run the full pipeline on every test case in eval/cases/ and score it against expected.json.

  python eval/run_cases.py                 # all cases
  python eval/run_cases.py case_02         # cases whose name contains 'case_02'
Writes out/<case>.json and out/scores.json. Failures are expected while agents are unfinished: that table is
what we show in the demo ("how we know it works / where it still fails")."""
from __future__ import annotations

import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from copilot.orchestrator import run_case  # noqa: E402
from eval.score import score  # noqa: E402


def main(filter_: str = "") -> None:
    Path("out").mkdir(exist_ok=True)
    rows = {}
    for case in sorted(Path("eval/cases").iterdir()):
        exp = case / "expected.json"
        if not case.is_dir() or not exp.exists() or filter_ not in case.name:
            continue
        expected = json.loads(exp.read_text())
        if not expected.get("items") and not expected.get("must_flag"):
            continue
        out = json.loads(run_case(case).model_dump_json())
        (Path("out") / f"{case.name}.json").write_text(json.dumps(out, indent=1))
        s = score(out, expected)
        rows[case.name] = s
        print(f"{case.name:38} values {s['value_acc']:.0%}  status {s['status_acc']:.0%}  flags {s['flag_recall']:.0%}"
              + (f"   missed flags: {s['missed_flags']}" if s["missed_flags"] else ""))
    Path("out/scores.json").write_text(json.dumps(rows, indent=1))


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else "")
