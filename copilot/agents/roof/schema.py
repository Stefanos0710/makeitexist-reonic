"""Structured vision output for one site-visit photo (roof domain)."""
from __future__ import annotations

from typing import Literal, Optional
from pydantic import BaseModel, Field

RoofPhotoType = Literal[
    "roof_tile",
    "roof_overview",
    "roof_asbestos_fibre_cement",
    "solar_thermal",
    "existing_pv",
    "not_roof",
]

TileType = Literal[
    "Beaver tail",
    "Flat tile",
    "Pantile",
    "Frankfurt pan tile",
    "Other",
]

MossinessLevel = Literal["Clean", "Light moss", "Heavy moss"]
RoofConditionLevel = Literal["Excellent", "Good", "Mediocre", "Poor"]

QualityIssue = Literal[
    "blur",
    "reflection",
    "finger_or_object",
    "too_dark",
    "too_bright",
    "too_far",
    "obstructed",
]


class RoofObservation(BaseModel):
    file: str = ""
    photo_type: RoofPhotoType = "not_roof"

    # Tile profile classification (exact Reonic checklist options)
    tile_type: Optional[TileType] = None
    tile_confidence: float = Field(0.0, ge=0.0, le=1.0)
    top_tile_candidates: list[TileType] = Field(default_factory=list)

    # Surface moss & structural condition (for planner flags + building notes)
    mossiness: Optional[MossinessLevel] = None
    mossiness_confidence: float = Field(0.0, ge=0.0, le=1.0)
    roof_condition: Optional[RoofConditionLevel] = None
    condition_confidence: float = Field(0.0, ge=0.0, le=1.0)

    # Critical hazards & roof features
    asbestos_suspected: bool = False
    asbestos_confidence: float = Field(0.0, ge=0.0, le=1.0)
    has_existing_pv: bool = False
    has_solar_thermal: bool = False
    heritage_building_suspected: bool = False

    obstacles: list[str] = Field(default_factory=list)
    defects: list[str] = Field(default_factory=list)
    quality_issues: list[QualityIssue] = Field(default_factory=list)

    description: str = ""
    confidence: float = Field(0.5, ge=0.0, le=1.0)
