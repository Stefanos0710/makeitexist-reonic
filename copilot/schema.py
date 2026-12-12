"""Shared output contract. EVERY agent returns ItemResult objects keyed by checklist item id.

Do not change field names without telling the whole team - the orchestrator, UI and eval all depend on it.
"""
from __future__ import annotations

from typing import Literal, Optional, Union

from pydantic import BaseModel, Field

Status = Literal["filled", "missing", "conflict", "needs_human"]
# docs/DEMO_WORKFLOW_SPEC.md section 2: who stands behind a filled value (UI: yellow / green / green "Edited")
ReviewState = Literal["ai_estimate", "confirmed_by_user", "corrected_by_user"]
# Agreed team rule (spec section 2): an AI answer is only pre-selected at confidence >= 0.70. Below that the value
# stays empty, status needs_human, and the note names the top candidates.
CONFIDENCE_GATE = 0.70


class Evidence(BaseModel):
    type: Literal["photo", "transcript", "voice_note", "geo", "rule", "user"]
    file: Optional[str] = None          # photo file name
    segment: Optional[int] = None       # transcript segment index
    quote: Optional[str] = None         # exact transcript quote / short visual description
    source_agent: Optional[str] = None  # which agent produced it
    # optional: WHERE in the photo (for type=photo). box = [x_min, y_min, x_max, y_max] as 0-1 fractions of the image.
    # Agents that can localize fill these; copilot/annotate.py draws them (red = flag, green = answer).
    region: Optional[str] = None        # e.g. "screw_fuses", "rating_label", "glare"
    box: Optional[list[float]] = None


class SourceAnswer(BaseModel):
    value: str | list[str]
    source_agent: str | None = None
    tentative: bool = False
    evidence: list[Evidence] = Field(default_factory=list)


class ItemResult(BaseModel):
    item_id: str
    # Radio -> part text (str); Checkbox -> list[str]; Freetext -> str; Image -> {part_id: [files]}
    value: Union[str, list[str], dict[str, list[str]], None] = None
    status: Status = "missing"
    confidence: float = Field(0.0, ge=0.0, le=1.0)
    evidence: list[Evidence] = []
    note: Optional[str] = None
    source_agent: Optional[str] = None
    # docs/DEMO_WORKFLOW_SPEC.md section 2: yellow = ai_estimate, green = confirmed_by_user / corrected_by_user.
    # Agents leave it None; copilot/review.py sets ai_estimate on filled AI answers, the API sets the human states.
    review_state: Optional[ReviewState] = None
    acknowledged_evidence_refs: list[str] = []   # photo files / transcript segments the human saw when confirming
    candidates: list[SourceAnswer] = Field(default_factory=list)


class NoteSuggestion(BaseModel):
    """Text a flag offers to append to a Freetext item (UI: 1-tap "Add to further notes")."""
    item_id: str
    text: str


class Flag(BaseModel):
    level: Literal["high", "medium", "low"]   # high = critical: must be acknowledged before Finish
    text: str
    item_ids: list[str] = []
    evidence: list[Evidence] = []
    # optional, for the UI (spec beats 4 + 5)
    code: Optional[str] = None                 # stable id, e.g. "outdated_cabinet", "retake_photo"
    explanation: Optional[str] = None          # the "?" details under a callout
    append_note: Optional[NoteSuggestion] = None


class PhotoLabel(BaseModel):
    """Output of the photo_sorter: one per input photo."""
    file: str
    category: str                      # e.g. roof_overview, roof_tile, meter_cabinet, meter, service_connection_box,
                                       # heating_system, heating_nameplate, hp_outdoor_location, wall_penetration_in/out,
                                       # solar_thermal, scaffolding_area, other
    slot_ids: list[str] = []           # checklist Image part ids this photo belongs to
    description: str = ""
    quality_issues: list[str] = []     # blur, reflection, finger, too_dark, ...
    confidence: float = 0.0


class ChecklistOutput(BaseModel):
    items: dict[str, ItemResult] = {}
    flags: list[Flag] = []
    photos: list[PhotoLabel] = []
