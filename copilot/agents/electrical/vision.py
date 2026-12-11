"""Vision step: one OpenAI call per photo -> ElectricalObservation (structured output).
Results are cached in out/cache/electrical/<file>.json so re-runs (and the demo) are fast and deterministic.
Offline mode (ELECTRICAL_OFFLINE=1 or no API key) reads the hand-labelled golden file instead."""
from __future__ import annotations

import base64
import json
import os
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from copilot.agents.electrical.prompt import SYSTEM, USER
from copilot.agents.electrical.schema import ElectricalObservation
from copilot.tracing import VISION_MODEL, observe

CACHE = Path("out/cache/electrical")
GOLDEN = Path("data/images/electrical_golden.json")


def _data_url(path: Path) -> str:
    return "data:image/jpeg;base64," + base64.b64encode(path.read_bytes()).decode()


@observe(name="electrical.vision", as_type="generation")
def observe_photo(path: Path) -> ElectricalObservation:
    from copilot.tracing import openai

    client = openai.OpenAI()
    resp = client.chat.completions.parse(
        model=VISION_MODEL,
        messages=[
            {"role": "system", "content": SYSTEM},
            {"role": "user", "content": [
                {"type": "text", "text": USER.format(file=path.name)},
                {"type": "image_url", "image_url": {"url": _data_url(path), "detail": "high"}},
            ]},
        ],
        response_format=ElectricalObservation,
    )
    obs = resp.choices[0].message.parsed
    obs.file = path.name  # never trust the model with the file name
    return obs


def load_golden() -> dict[str, ElectricalObservation]:
    raw = json.loads(GOLDEN.read_text())
    return {o["file"]: ElectricalObservation(**o) for o in raw["observations"]}


def offline() -> bool:
    return os.getenv("ELECTRICAL_OFFLINE") == "1" or not os.getenv("OPENAI_API_KEY")


def observe_all(photos: list[Path], use_cache: bool = True) -> list[ElectricalObservation]:
    if offline():
        gold = load_golden()
        return [gold.get(p.name) or ElectricalObservation(file=p.name, photo_type="not_electrical") for p in photos]

    CACHE.mkdir(parents=True, exist_ok=True)

    def one(p: Path) -> ElectricalObservation:
        c = CACHE / f"{p.name}.json"
        if use_cache and c.exists():
            return ElectricalObservation(**json.loads(c.read_text()))
        obs = observe_photo(p)
        c.write_text(obs.model_dump_json(indent=2))
        return obs

    with ThreadPoolExecutor(max_workers=8) as ex:
        return list(ex.map(one, photos))
