"""Which OpenAI model should the electrical vision step use? Same photos, same prompt, several models.

  python eval/compare_models.py                                  # default model list below
  python eval/compare_models.py gpt-6-luna gpt-6.2-sol           # pick models
  python eval/compare_models.py gpt-6.2-sol --effort low         # reasoning effort (reasoning models)
  python eval/compare_models.py --max-usd 3                      # stop spending at $3 (default 8)

Photos: the 16 golden electrical photos + every photo used by the eval cases + a few non-electrical ones
(must come back as not_electrical). Per model it reports
  - field / critical-field accuracy vs data/images/electrical_golden.json
  - guessed numbers (golden says not readable, model gave a value: Reonic's "don't invent" rule)
  - box quality (IoU with the hand-drawn golden boxes)
  - checklist score on eval/cases (values / status / flags) when this model drives the electrical agent
  - latency, tokens, cost
Results are cached per model + prompt version in out/cache/compare/, so a re-run costs nothing. Writes out/compare_models.{json,md}.
"""
from __future__ import annotations

import argparse
import json
import statistics
import sys
import threading
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from copilot.agents.base import VisitContext  # noqa: E402
from copilot.agents.electrical import agent as electrical  # noqa: E402
from copilot.agents.electrical.schema import ElectricalObservation  # noqa: E402
from copilot.agents.electrical.vision import call_vision, load_golden, prompt_version  # noqa: E402
from copilot.crosscheck import merge  # noqa: E402
from copilot.orchestrator import load_case  # noqa: E402
from eval.score import score  # noqa: E402
from eval.vision_metrics import compare  # noqa: E402

DEFAULT_MODELS = ["gpt-6-luna", "gpt-6.1-terra", "gpt-6.2-sol"]   # + gpt-6.2-astra on request (4x sol)
# USD per 1M tokens (input, output), standard tier, short context. Source: developers.openai.com/api/docs/models
# (checked 2026-12-11). Reasoning tokens are billed as output. Update if OpenAI changes prices.
PRICES = {
    "gpt-6.2-astra": (8.00, 40.00), "gpt-6.2-sol": (2.00, 10.00), "gpt-6.1-sol": (2.00, 10.00),
    "gpt-6.1-terra": (1.00, 5.00), "gpt-6-luna": (0.10, 0.50),
    "gpt-5": (1.25, 10.00), "gpt-5-mini": (0.25, 2.00), "gpt-5-nano": (0.05, 0.40),
}
CACHE = Path("out/cache/compare")


def photo_set(n_other: int = 6) -> list[Path]:
    gold = load_golden(synthetic=False)
    files = set(gold)
    for case in Path("eval/cases").iterdir():
        txt = case / "photos.txt"
        if txt.exists():
            files |= {Path(x.strip()).name for x in txt.read_text().splitlines() if x.strip() and not x.startswith("#")}
    others = sorted(p.name for p in Path("data/images").glob("*.jpg") if p.name not in files)
    files |= set(others[:: max(1, len(others) // n_other)][:n_other])
    return [Path("data/images") / f for f in sorted(files)]


def cost(model: str, meta: dict) -> float:
    pin, pout = PRICES.get(model, (0.0, 0.0))
    return (meta.get("input_tokens", 0) * pin + meta.get("output_tokens", 0) * pout) / 1e6


def run_model(model: str, effort: str | None, photos: list[Path], budget: dict) -> tuple[dict, dict]:
    """-> ({file: obs}, {file: meta}); cached per model+effort; stops calling once the budget is spent."""
    cache = CACHE / (model + (f"@{effort}" if effort else "") + f"-{prompt_version()}")  # new prompt = fresh run
    cache.mkdir(parents=True, exist_ok=True)
    lock = threading.Lock()
    obs, metas = {}, {}

    def one(p: Path):
        c = cache / f"{p.name}.json"
        if c.exists():
            d = json.loads(c.read_text())
            return p.name, ElectricalObservation(**d["obs"]), d["meta"]
        with lock:
            if budget["spent"] >= budget["max"]:
                return p.name, None, {"error": "budget"}
        try:
            o, meta = call_vision(p, model, effort)
        except Exception as e:  # noqa: BLE001  model not available, rate limit, refusal...
            return p.name, None, {"error": f"{type(e).__name__}: {str(e)[:200]}"}
        with lock:
            budget["spent"] += cost(model, meta)
        c.write_text(json.dumps({"obs": json.loads(o.model_dump_json()), "meta": meta}, indent=1))
        return p.name, o, meta

    with ThreadPoolExecutor(max_workers=6) as ex:
        for name, o, meta in ex.map(one, photos):
            metas[name] = meta
            if o is not None:
                obs[name] = o
    return obs, metas


def checklist_scores(obs: dict[str, ElectricalObservation]) -> dict:
    """Drive the electrical agent with this model's observations on every eval case and score the checklist."""
    real = electrical.observe_all
    electrical.observe_all = lambda photos, **kw: [
        obs.get(p.name) or ElectricalObservation(file=p.name, photo_type="not_electrical") for p in photos]
    try:
        rows = {}
        for case in sorted(Path("eval/cases").iterdir()):
            exp = case / "expected.json"
            if not exp.exists():
                continue
            ctx = load_case(case)
            out = electrical.run(ctx)
            items = merge(out.items, ctx.checklist_items, out.flags)
            result = json.loads(json.dumps({"items": {k: v.model_dump() for k, v in items.items()},
                                            "flags": [f.model_dump() for f in out.flags]}, default=str))
            rows[case.name] = score(result, json.loads(exp.read_text()))
        return rows
    finally:
        electrical.observe_all = real


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("models", nargs="*", default=DEFAULT_MODELS)
    ap.add_argument("--effort", default=None, help="reasoning effort for all models (e.g. low, medium)")
    ap.add_argument("--max-usd", type=float, default=8.0)
    a = ap.parse_args()

    gold = load_golden(synthetic=False)
    photos = photo_set()
    print(f"{len(photos)} photos ({sum(p.name in gold for p in photos)} electrical), models: {', '.join(a.models)}\n")
    budget = {"spent": 0.0, "max": a.max_usd}
    report = {}
    for model in a.models:
        obs, metas = run_model(model, a.effort, photos, budget)
        errors = {f: m["error"] for f, m in metas.items() if "error" in m}
        ok = [m for m in metas.values() if "error" not in m]
        if not obs:
            report[model] = {"error": next(iter(errors.values()), "no output")}
            print(f"{model:16} FAILED: {report[model]['error']}")
            continue
        r = compare(gold, obs)
        cases = checklist_scores(obs)
        lat = [m["latency_s"] for m in ok]
        report[model] = {
            "photos_ok": len(obs), "photos_failed": len(errors), "errors": errors,
            "field_acc": r["field_acc"], "critical_acc": r["critical_acc"],
            "guessed_numbers": len(r["guessed_numbers"]), "box_hit_rate": r["box_hit_rate"],
            "box_mean_iou": r["box_mean_iou"],
            "case_value_acc": statistics.mean(c["value_acc"] for c in cases.values()) if cases else None,
            "case_status_acc": statistics.mean(c["status_acc"] for c in cases.values()) if cases else None,
            "case_flag_recall": statistics.mean(c["flag_recall"] for c in cases.values()) if cases else None,
            "latency_median_s": statistics.median(lat) if lat else None,
            "latency_max_s": max(lat) if lat else None,
            "usd_total": sum(cost(model, m) for m in ok), "usd_per_photo": statistics.mean(cost(model, m) for m in ok) if ok else None,
            "reasoning_tokens_avg": statistics.mean(m.get("reasoning_tokens", 0) for m in ok) if ok else None,
            "fields": r["fields"], "misses": r["misses"], "guessed": r["guessed_numbers"], "cases": cases,
        }
        x = report[model]
        print(f"{model:16} fields {x['field_acc']:.0%}  critical {x['critical_acc']:.0%}  guessed {x['guessed_numbers']}  "
              f"boxes {x['box_hit_rate']:.0%} (IoU {x['box_mean_iou']:.2f})  checklist {x['case_value_acc']:.0%}/"
              f"{x['case_status_acc']:.0%}/{x['case_flag_recall']:.0%}  {x['latency_median_s'] or 0:.1f}s  "
              f"${x['usd_per_photo'] or 0:.4f}/photo" + (f"  ({len(errors)} failed)" if errors else ""))

    Path("out").mkdir(exist_ok=True)
    Path("out/compare_models.json").write_text(json.dumps(report, indent=1, default=str))
    md = ["| model | fields | critical | guessed numbers | boxes hit (IoU>=0.3) | mean IoU | checklist values / status / flags "
          "| median latency | $ / photo | $ / 100 photos |", "|" + "---|" * 10]
    for m, x in report.items():
        if "error" in x:
            md.append(f"| {m} | failed: {x['error']} |" + " |" * 8)
            continue
        md.append(f"| {m} | {x['field_acc']:.0%} | {x['critical_acc']:.0%} | {x['guessed_numbers']} | {x['box_hit_rate']:.0%} "
                  f"| {x['box_mean_iou']:.2f} | {x['case_value_acc']:.0%} / {x['case_status_acc']:.0%} / {x['case_flag_recall']:.0%} "
                  f"| {x['latency_median_s'] or 0:.1f}s | {x['usd_per_photo'] or 0:.4f} | {100 * (x['usd_per_photo'] or 0):.2f} |")
    Path("out/compare_models.md").write_text("\n".join(md) + "\n")
    print("\n" + "\n".join(md))
    print(f"\nspent this run: ${budget['spent']:.2f} (cached results are free)")


if __name__ == "__main__":
    main()
