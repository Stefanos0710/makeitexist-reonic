"""Structured output of the transcript extraction step (one LLM call per transcript chunk).

The LLM only reports *observations*: which item, what was said, where (segment indices + verbatim quote).
agent.decide() turns them into ItemResults (option validation, quote verification, statuses, flags)."""
from __future__ import annotations

from typing import Literal

from pydantic import BaseModel

# Short keys the LLM may use. ITEMS in prompt.py maps each key to the checklist title(s) it fills.
ItemKey = Literal[
    "system_size", "smart_energy", "timeline", "competing_offer", "other_wishes",
    "listed_building", "ownership", "hot_water", "hot_water_info", "solar_thermal",
    "existing_pv", "existing_pv_details", "date_of_birth", "roof_pitch",
]


class TranscriptFact(BaseModel):
    item_key: ItemKey
    # Radio: exactly one option text. Checkbox: one or more option texts. Freetext: one short string.
    values: list[str]
    segment_indices: list[int]          # indices shown as [n] in the prompt
    quote: str                          # verbatim words from those segments (no paraphrase)
    speaker_role: Literal["customer", "consultant", "unknown"]
    certainty: Literal["explicit", "implied", "uncertain"]
    # True only if this statement explicitly revises an earlier statement from the SAME side of the conversation
    # ("Let's be realistic, two, three months", "Thirty-five degrees. Not forty"). Different sources disagreeing
    # is never a correction: that stays a conflict.
    corrects_earlier: bool
    note: str                           # one short sentence, or ""


class TranscriptFacts(BaseModel):
    facts: list[TranscriptFact]
