"""Building facts for the 3D site model, extracted from the conversation (one structured LLM call, cached).

The checklist doesn't hold geometry (floors, dormers, door sizes, ceiling height...), but consultants say these
things out loud while measuring. Every fact carries a verbatim quote and is dropped if the quote isn't in the
transcript (same rule as the checklist extraction). Missing facts stay None: the 3D view shows defaults greyed out.
"""
from __future__ import annotations

import hashlib
import json
from pathlib import Path
from typing import Literal, Optional

from pydantic import BaseModel

from copilot.agents.voice.extract import Segment, _fmt, build_segments, offline
from copilot.tracing import MODEL, observe

CACHE = Path("out/cache/building")
VERSION = "b2"


class Fact(BaseModel):
    value: Optional[float]          # numeric value in the unit named by the field
    quote: str                      # verbatim words from the conversation ("" if value is null)


class Flag(BaseModel):
    present: Optional[bool]
    quote: str


class BuildingFacts(BaseModel):
    floors_above_ground: Fact
    roof_orientation: Literal["east-west", "north-south ridge", "south", "unknown"]
    roof_orientation_quote: str
    dormers: Flag
    skylight: Flag
    antenna: Flag
    chimney: Flag
    passage_door_width_cm: Fact     # narrowest door on the way to the heat-pump indoor unit
    passage_door_height_cm: Fact
    room_ceiling_height_m: Fact     # room where the indoor unit / tank will stand
    tank_required_height_m: Fact    # height a standard tank needs, if mentioned
    neighbour_distance_m: Fact      # outdoor unit to neighbouring building


SYSTEM = """From a site-visit conversation, extract the building geometry a 3D model needs.
Only what is said or measured in the conversation; null / "unknown" otherwise. Convert spoken numbers
("seventy-two wide" -> 72 cm, "two oh two" -> 2.02 m, "about fourteen metres" -> 14).
room_ceiling_height_m is the ceiling of the boiler / technical room where the new indoor unit and tank will stand
(usually measured in the basement), NOT a living-room ceiling measured earlier for the heat-load estimate. Every non-null value needs a
VERBATIM quote copied from the conversation (keep it short). Never guess."""


def _norm(t: str) -> str:
    import re
    return " ".join(re.sub(r"[^\w]+", " ", t.lower()).split())


def _verified(facts: BuildingFacts, segs: list[Segment]) -> BuildingFacts:
    """Null out anything whose quote is not in the conversation."""
    text = _norm(" ".join(s.text for s in segs))
    data = facts.model_dump()
    for k, v in data.items():
        if isinstance(v, dict) and v.get("quote") and _norm(v["quote"]) not in text:
            data[k] = {**v, **({"value": None} if "value" in v else {"present": None}), "quote": ""}
    if data["roof_orientation_quote"] and _norm(data["roof_orientation_quote"]) not in text:
        data["roof_orientation"], data["roof_orientation_quote"] = "unknown", ""
    return BuildingFacts(**data)


@observe(name="voice.building_facts", as_type="generation")
def _call(user: str) -> BuildingFacts:
    from copilot.tracing import openai

    r = openai.OpenAI().chat.completions.parse(model=MODEL, response_format=BuildingFacts,
                                               messages=[{"role": "system", "content": SYSTEM},
                                                         {"role": "user", "content": user}])
    return r.choices[0].message.parsed


def building_facts(transcript: dict | None, voice_notes: list[str] | None = None) -> BuildingFacts | None:
    segs = build_segments(transcript, voice_notes or [])
    if not segs:
        return None
    user = "\n".join(_fmt(s) for s in segs)
    cache = CACHE / (hashlib.sha256(f"{MODEL}|{VERSION}|{SYSTEM}|{user}".encode()).hexdigest()[:24] + ".json")
    if cache.exists():
        return BuildingFacts(**json.loads(cache.read_text(encoding="utf-8")))
    if offline():
        return None
    facts = _verified(_call(user), segs)
    cache.parent.mkdir(parents=True, exist_ok=True)
    cache.write_text(facts.model_dump_json(indent=1), encoding="utf-8")
    return facts
