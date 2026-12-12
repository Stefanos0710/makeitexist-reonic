"""Building facts for the 3D site model, extracted from the conversation (one structured LLM call, cached).

The checklist doesn't hold geometry (floors, dormers, door sizes, ceiling height...), but consultants say these
things out loud while measuring. Every fact carries a verbatim quote and is dropped if the quote isn't in the
transcript (same rule as the checklist extraction). Missing facts stay None: the 3D view shows defaults greyed out.
"""
from __future__ import annotations

import hashlib
import os
import json
from pathlib import Path
from typing import Literal, Optional

from pydantic import BaseModel

from copilot.agents.voice.extract import Segment, _fmt, build_segments, offline
from copilot.tracing import MODEL, observe

CACHE = Path("out/cache/building")
VERSION = "b3"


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
    # for the house sequence (which clip / photo to show)
    roof_tile_type: Literal["beaver tail", "flat tile", "pantile", "frankfurt pan tile", "corrugated fibre cement",
                            "slate", "metal", "flat roof", "other", "unknown"]
    roof_tile_quote: str
    heating_type: Literal["gas boiler", "oil boiler", "electric", "district heating", "heat pump", "other", "unknown"]
    heating_quote: str
    meter_cabinet: Literal["old - needs replacement", "modern", "unknown"]
    meter_cabinet_quote: str
    active_meters: Fact
    scaffold_notes: str             # where scaffolding can stand, as said ("" if not discussed)
    scaffold_quote: str


SYSTEM = """From a site-visit conversation, extract the building geometry a 3D model needs.
Only what is said or measured in the conversation; null / "unknown" otherwise. Convert spoken numbers
("seventy-two wide" -> 72 cm, "two oh two" -> 2.02 m, "about fourteen metres" -> 14).
room_ceiling_height_m is the ceiling of the boiler / technical room where the new indoor unit and tank will stand
(usually measured in the basement), NOT a living-room ceiling measured earlier for the heat-load estimate.
roof_tile_type: what the tiles ARE (if the household guesses wrong and the consultant corrects it, take the correction).
meter_cabinet "old - needs replacement" only if said (old cabinet, screw fuses, no space, "has to go"). Every non-null value needs a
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
    for field, quote, empty in [("roof_orientation", "roof_orientation_quote", "unknown"),
                                ("roof_tile_type", "roof_tile_quote", "unknown"), ("heating_type", "heating_quote", "unknown"),
                                ("meter_cabinet", "meter_cabinet_quote", "unknown"), ("scaffold_notes", "scaffold_quote", "")]:
        if data[quote] and _norm(data[quote]) not in text:
            data[field], data[quote] = empty, ""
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
    use_cache = os.getenv("COPILOT_CACHE") == "1"
    if use_cache and cache.exists():
        return BuildingFacts(**json.loads(cache.read_text(encoding="utf-8")))
    if offline():
        return None
    facts = _verified(_call(user), segs)
    if use_cache:
        cache.parent.mkdir(parents=True, exist_ok=True)
        cache.write_text(facts.model_dump_json(indent=1), encoding="utf-8")
    return facts
