"""Vision step: one OpenAI call per photo -> ElectricalObservation (structured output, incl. region boxes).
Results are cached in out/cache/electrical/<model>-<prompt hash>/<file>.json so re-runs (and the demo) are fast and deterministic.
Offline mode (ELECTRICAL_OFFLINE=1 or no API key) reads the hand-labelled golden file instead.

Model: OPENAI_VISION_MODEL (see eval/compare_models.py for how we picked it). Optional OPENAI_VISION_EFFORT
(reasoning effort, e.g. low / medium) for reasoning models."""
from __future__ import annotations

import base64
import json
import os
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from copilot.agents.electrical.prompt import SYSTEM, USER
from copilot.agents.electrical.schema import ElectricalObservation
from copilot.tracing import VISION_MODEL, observe

CACHE = Path("out/cache/electrical")
GOLDEN = Path("data/images/electrical_golden.json")
FAILED = "Vision step failed"


def prompt_version() -> str:
    """Short hash of prompt + schema: part of the cache path, so a prompt change never serves stale results."""
    import hashlib
    raw = SYSTEM + USER + json.dumps(ElectricalObservation.model_json_schema(), sort_keys=True)
    return hashlib.sha1(raw.encode()).hexdigest()[:8]


def _data_url(path: Path) -> str:
    return "data:image/jpeg;base64," + base64.b64encode(path.read_bytes()).decode()


def call_vision(path: Path, model: str | None = None, effort: str | None = None) -> tuple[ElectricalObservation, dict]:
    """One photo -> (observation, meta{model, effort, latency_s, input/output/reasoning tokens})."""
    from copilot.tracing import openai

    model = model or VISION_MODEL
    effort = effort or os.getenv("OPENAI_VISION_EFFORT") or None
    client = openai.OpenAI()
    t0 = time.perf_counter()
    resp = client.responses.parse(
        model=model,
        instructions=SYSTEM,
        input=[{"role": "user", "content": [
            {"type": "input_text", "text": USER.format(file=path.name)},
            {"type": "input_image", "image_url": _data_url(path), "detail": "high"},
        ]}],
        text_format=ElectricalObservation,
        **({"reasoning": {"effort": effort}} if effort else {}),
    )
    latency = time.perf_counter() - t0
    obs = resp.output_parsed
    if obs is None:
        raise ValueError(f"no parsed output (status={getattr(resp, 'status', '?')})")
    obs.file = path.name  # never trust the model with the file name
    u = getattr(resp, "usage", None)
    details = getattr(u, "output_tokens_details", None)
    meta = {"model": model, "effort": effort, "latency_s": round(latency, 2),
            "input_tokens": getattr(u, "input_tokens", 0) or 0, "output_tokens": getattr(u, "output_tokens", 0) or 0,
            "reasoning_tokens": getattr(details, "reasoning_tokens", 0) or 0}
    return obs, meta


@observe(name="electrical.vision", as_type="generation")
def observe_photo(path: Path, model: str | None = None) -> ElectricalObservation:
    return call_vision(path, model)[0]


def load_golden(synthetic: bool = True) -> dict[str, ElectricalObservation]:
    """Golden labels of the Reonic photos, plus (offline mode) our generated test photos (copilot/synthetic.py)."""
    from copilot.synthetic import electrical_golden
    raw = json.loads(GOLDEN.read_text())
    gold = {o["file"]: ElectricalObservation(**o) for o in raw["observations"]}
    return {**electrical_golden(), **gold} if synthetic else gold


def offline() -> bool:
    return os.getenv("ELECTRICAL_OFFLINE") == "1" or not os.getenv("OPENAI_API_KEY")


def failed(o: ElectricalObservation) -> bool:
    return o.description.startswith(FAILED)


def observe_all(photos: list[Path], use_cache: bool | None = None, model: str | None = None) -> list[ElectricalObservation]:
    """Read every photo through GPT-vision (or offline fixture). Disk cache requires COPILOT_CACHE=1."""
    if use_cache is None:
        use_cache = os.getenv("COPILOT_CACHE") == "1"
    if offline():
        gold = load_golden()
        return [gold.get(p.name) or ElectricalObservation(file=p.name, photo_type="not_electrical") for p in photos]

    model = model or VISION_MODEL
    cache = CACHE / f"{model.replace('/', '_')}-{prompt_version()}"
    if use_cache:
        cache.mkdir(parents=True, exist_ok=True)

    def one(p: Path) -> ElectricalObservation:
        c = cache / f"{p.name}.json"
        if use_cache and c.exists():
            return ElectricalObservation(**json.loads(c.read_text()))
        try:
            obs = observe_photo(p, model)
        except Exception as e:  # one bad photo must not sink the whole visit: flag it instead (see aggregate)
            print(f"[electrical] vision failed on {p.name}: {e}", file=sys.stderr)
            return ElectricalObservation(file=p.name, photo_type="other_electrical", confidence=0.0,
                                         description=f"{FAILED}: {type(e).__name__}")
        if use_cache:
            c.write_text(obs.model_dump_json(indent=2))
        return obs

    with ThreadPoolExecutor(max_workers=8) as ex:
        return list(ex.map(one, photos))
