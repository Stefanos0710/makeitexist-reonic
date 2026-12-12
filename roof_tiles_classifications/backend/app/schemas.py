from __future__ import annotations

from typing import Literal
from pydantic import BaseModel, Field


# --- Domain Enums ---

TileType = Literal[
    "Beaver tail",
    "Flat tile",
    "Pantile",
    "Frankfurt pan tile",
    "Other",
]

MossinessLevel = Literal["Clean", "Light moss", "Heavy moss"]

RoofConditionLevel = Literal["Excellent", "Good", "Mediocre", "Poor"]

PhotoScope = Literal["closeup_tile", "whole_roof", "not_a_roof", "unusable_quality"]

ChecklistStatus = Literal["filled", "missing", "conflict", "needs_human"]

ReviewState = Literal[
    "ai_estimate",
    "confirmed_by_user",
    "corrected_by_user",
    "skipped_by_user",
    "needs_retake",
    "missing",
]

FlagLevel = Literal["low", "medium", "high", "critical"]

CardId = Literal["tile_type", "mossiness", "roof_condition"]


# --- Stage 1: Image Gatekeeper (Vision Structured Output) ---

class GatekeeperResult(BaseModel):
    is_roof_related: bool = Field(
        description="True if the image shows roof tiles, a roof surface, or a house roof."
    )
    photo_scope: PhotoScope = Field(
        description=(
            "closeup_tile: close/medium view where individual tile shape & surface are inspectable; "
            "whole_roof: distant house/roof view where tiles are small/harder to inspect closely; "
            "not_a_roof: shows something else (meter cabinet, basement, interior, boiler, etc.); "
            "unusable_quality: roof is present but image is too blurry, washed out by glare, or obstructed."
        )
    )
    has_blur: bool = Field(description="True if motion blur or defocus severely degrades detail.")
    has_glare_or_bad_lighting: bool = Field(
        description="True if strong sun glare, lens flare, or extreme darkness hides details."
    )
    has_obstruction_or_finger: bool = Field(
        description="True if a finger, lens edge, or foreground object obstructs the frame."
    )
    recommended_photo_slot: Literal["roof_tile_closeup", "roof_surface", "none"] = Field(
        description="Which Reonic checklist image slot this photo belongs to."
    )
    usability_score: float = Field(
        ge=0.0,
        le=1.0,
        description="0.0 (completely unusable) to 1.0 (crystal clear close-up).",
    )
    summary: str = Field(description="Short plain-English summary of what is visible in the photo.")
    retake_tip: str | None = Field(
        default=None,
        description="Actionable retake tip for the consultant if quality is poor or photo is not a close-up.",
    )


# --- Stage 2a: Tile Profile & Asbestos Specialist (Vision Structured Output) ---

class TileCandidate(BaseModel):
    option: TileType
    confidence: float = Field(ge=0.0, le=1.0)


class TileSpecialistResult(BaseModel):
    predicted_tile: TileType = Field(
        description="Best matching Reonic checklist tile type."
    )
    confidence: float = Field(
        ge=0.0,
        le=1.0,
        description="Calibrated probability that predicted_tile is correct (be conservative on distant/ambiguous shots).",
    )
    top_candidates: list[TileCandidate] = Field(
        min_length=1,
        max_length=3,
        description="Top 2-3 tile candidates ordered by descending confidence.",
    )
    material_hint: str = Field(
        description="Observed material, e.g. 'red clay', 'grey concrete', 'corrugated fibre cement', 'gravel flat roof'."
    )
    visual_cues: list[str] = Field(
        description="2-4 concrete visual cues observed (e.g. 'rounded overlapping bottom edge', 'symmetric flat trough with bold central wave')."
    )
    asbestos_suspected: bool = Field(
        description="True if roof appears to be weathered corrugated fibre-cement sheets (Eternit / Wellasbest) that may contain asbestos."
    )
    asbestos_confidence: float = Field(
        ge=0.0,
        le=1.0,
        description="Confidence that the roof poses an asbestos risk (0.0 if clearly clay/concrete tiles).",
    )
    asbestos_reason: str | None = Field(
        default=None,
        description="Short explanation if asbestos_suspected is True.",
    )
    reasoning: str = Field(
        description="Concise 1-2 sentence explanation for the consultant."
    )


# --- Stage 2b: Moss & Condition Specialist (Vision Structured Output) ---

class ConditionSpecialistResult(BaseModel):
    mossiness: MossinessLevel = Field(
        description="Clean: negligible/no moss or lichen; Light moss: scattered patches or mild edge growth; Heavy moss: widespread moss, lichen, or heavy biological buildup."
    )
    mossiness_confidence: float = Field(ge=0.0, le=1.0)
    mossiness_top_candidates: list[MossinessLevel] = Field(min_length=1, max_length=2)
    mossiness_reasoning: str = Field(
        description="Short 1-sentence visual justification for moss rating."
    )

    roof_condition: RoofConditionLevel = Field(
        description="Excellent: new/like-new intact tiles; Good: solid weathered roof with no structural damage; Mediocre: visible ageing, heavy weathering, or minor chips/displacement needing attention; Poor: cracked/broken/missing tiles, severe deterioration, or hazardous corrugated asbestos."
    )
    condition_confidence: float = Field(ge=0.0, le=1.0)
    condition_top_candidates: list[RoofConditionLevel] = Field(min_length=1, max_length=2)
    condition_reasoning: str = Field(
        description="Short 1-sentence visual justification for condition rating."
    )
    observed_defects: list[str] = Field(
        default_factory=list,
        description="Specific visible defects (e.g., 'chipped tile edges', 'cracked tiles near valley', 'heavy moss buildup').",
    )


# --- Stage 2c: Transcript Extractor (Text Structured Output) ---

class TranscriptRoofExtraction(BaseModel):
    mentions_roof_tiles: bool = Field(
        description="True if the transcript mentions roof tile type or roof covering."
    )
    tile_type: TileType | None = Field(
        default=None,
        description="Normalized Reonic tile type if identifiable from the transcript, else null.",
    )
    confidence: float = Field(ge=0.0, le=1.0)
    speaker_role: Literal["consultant", "homeowner", "unknown"] = Field(
        description="Whether the claim comes from the installer/consultant or the homeowner."
    )
    exact_quote: str | None = Field(
        default=None,
        description="Short verbatim quote from the transcript supporting this extraction.",
    )
    timestamp_or_ref: str | None = Field(
        default=None,
        description="Timestamp or segment reference if present in the transcript text.",
    )
    has_internal_correction: bool = Field(
        default=False,
        description="True if one speaker guessed a tile type and another speaker corrected them in the same excerpt.",
    )
    asbestos_mentioned: bool = Field(
        default=False,
        description="True if the transcript mentions asbestos, Wellasbest, Eternit, or corrugated fibre-cement anywhere on the property (even on a garage/shed).",
    )
    asbestos_quote: str | None = Field(
        default=None,
        description="Short verbatim quote mentioning asbestos/Eternit if asbestos_mentioned is True.",
    )
    note: str | None = Field(
        default=None,
        description="Short note summarizing the transcript claim (and any speaker correction).",
    )


# --- Team Shared Contract & UI Payload ---

class EvidenceItem(BaseModel):
    type: Literal["photo", "transcript", "maps", "user"]
    ref: str
    quote: str | None = None


class ChecklistItemResult(BaseModel):
    item_id: str
    part_id: str | None = None
    item_key: str
    title: str
    value: str | list[str] | None = None
    status: ChecklistStatus
    review_state: ReviewState
    confidence: float = Field(ge=0.0, le=1.0)
    evidence: list[EvidenceItem] = Field(default_factory=list)
    note: str = ""


class PlannerFlag(BaseModel):
    id: str
    level: FlagLevel
    category: Literal["asbestos", "damage", "moss", "conflict", "photo_quality", "missing_evidence"]
    title: str
    text: str


class ConflictDetails(BaseModel):
    photo_value: str
    transcript_value: str
    transcript_quote: str | None = None
    transcript_speaker: str | None = None
    resolution_hint: str


class InteractiveCard(BaseModel):
    card_id: CardId
    item_id: str
    title: str
    subtitle: str
    options: list[str]
    ai_suggested_value: str | None = None
    preselected_value: str | None = None
    top_candidates: list[str] = Field(default_factory=list)
    confidence: float = Field(ge=0.0, le=1.0)
    can_one_tap_confirm: bool = Field(
        description="True only when confidence >= threshold and no blocking photo error."
    )
    status: ChecklistStatus
    review_state: ReviewState
    reasoning: str
    visual_cues: list[str] = Field(default_factory=list)
    evidence: list[EvidenceItem] = Field(default_factory=list)
    conflict: ConflictDetails | None = None
    missing_reason: str | None = None


class AsbestosAlert(BaseModel):
    triggered: bool = False
    confidence: float = 0.0
    title: str = "Possible Asbestos Roof Detected"
    message: str = ""


class PipelineTrace(BaseModel):
    model_vision: str
    model_text: str
    confidence_threshold: float
    stages_executed: list[str]
    latency_ms: int
    gatekeeper: GatekeeperResult | None = None
    tile_specialist: TileSpecialistResult | None = None
    condition_specialist: ConditionSpecialistResult | None = None
    transcript_extractor: TranscriptRoofExtraction | None = None


class RoofTileAnalysisResponse(BaseModel):
    analysis_id: str
    photo_filename: str | None = None
    gatekeeper_blocked: bool = False
    gatekeeper_message: str | None = None
    asbestos_alert: AsbestosAlert
    cards: list[InteractiveCard]
    checklist_items: list[ChecklistItemResult]
    flags: list[PlannerFlag]
    pipeline_trace: PipelineTrace


# --- User Confirmation / Interactive Update Request ---

class CardDecision(BaseModel):
    card_id: CardId
    action: Literal["confirm", "override", "skip", "cant_tell"]
    selected_value: str | None = None


class ConfirmDecisionsRequest(BaseModel):
    analysis: RoofTileAnalysisResponse
    decisions: list[CardDecision]


class ConfirmDecisionsResponse(BaseModel):
    analysis_id: str
    checklist_items: list[ChecklistItemResult]
    flags: list[PlannerFlag]
    summary_notes: str
    confirmed_count: int
    corrected_count: int
    ai_estimate_count: int
    needs_human_count: int
