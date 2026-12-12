"""Vision step for the roof agent: one OpenAI structured call per photo -> RoofObservation.

Cached in out/cache/roof/<file>.json for fast deterministic re-runs.
Offline mode (ROOF_OFFLINE=1 or missing OPENAI_API_KEY) uses data/images/roof_golden.json.
"""
from __future__ import annotations

import base64
import json
import os
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from copilot.agents.roof.prompt import SYSTEM, USER
from copilot.agents.roof.schema import RoofObservation
from copilot.demo_photos import beaver_tail_observation
from copilot.tracing import VISION_MODEL, observe

CACHE = Path("out/cache/roof")
GOLDEN = Path("data/images/roof_golden.json")


def _data_url(path: Path) -> str:
    return "data:image/jpeg;base64," + base64.b64encode(path.read_bytes()).decode()


@observe(name="roof.vision", as_type="generation")
def observe_photo(path: Path) -> RoofObservation:
    from copilot.tracing import openai

    client = openai.OpenAI()
    resp = client.chat.completions.parse(
        model=VISION_MODEL,
        messages=[
            {"role": "system", "content": SYSTEM},
            {
                "role": "user",
                "content": [
                    {"type": "text", "text": USER.format(file=path.name)},
                    {"type": "image_url", "image_url": {"url": _data_url(path), "detail": "high"}},
                ],
            },
        ],
        response_format=RoofObservation,
    )
    obs = resp.choices[0].message.parsed
    obs.file = path.name  # never trust the model with the file name
    return obs


def load_golden() -> dict[str, RoofObservation]:
    if not GOLDEN.exists():
        return {}
    raw = json.loads(GOLDEN.read_text(encoding="utf-8"))
    return {o["file"]: RoofObservation(**o) for o in raw.get("observations", [])}


def offline() -> bool:
    return os.getenv("ROOF_OFFLINE") == "1" or not os.getenv("OPENAI_API_KEY")


def observe_all(photos: list[Path], use_cache: bool | None = None) -> list[RoofObservation]:
    """Run roof vision analysis over photos (or offline fixture). Disk cache requires COPILOT_CACHE=1."""
    if use_cache is None:
        use_cache = os.getenv("COPILOT_CACHE") == "1"
    if offline():
        gold = load_golden()
        return [
            beaver_tail_observation(p) or gold.get(p.name) or RoofObservation(file=p.name, photo_type="not_roof")
            for p in photos
        ]

    if use_cache:
        CACHE.mkdir(parents=True, exist_ok=True)

    def one(p: Path) -> RoofObservation:
        demo = beaver_tail_observation(p)
        if demo is not None:
            return demo
        c = CACHE / f"{p.name}.json"
        if use_cache and c.exists():
            return RoofObservation(**json.loads(c.read_text(encoding="utf-8")))
        obs = observe_photo(p)
        if use_cache:
            c.write_text(obs.model_dump_json(indent=2), encoding="utf-8")
        return obs

    with ThreadPoolExecutor(max_workers=8) as ex:
        return list(ex.map(one, photos))
