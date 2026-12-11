"""What the vision step is allowed to say about ONE electrical photo. Observations only, no decisions:
the YAML rules (copilot/rules/electrical.yaml) turn these into checklist answers."""
from __future__ import annotations

from typing import Literal, Optional

from pydantic import BaseModel, Field

PhotoType = Literal[
    "meter_cabinet_open",       # Zählerschrank, door open, components visible
    "meter_cabinet_closed",
    "meter_closeup",            # a single meter, display / counter readable or not
    "service_connection_box",   # Hausanschlusskasten (HAK) with main fuses
    "wallbox",
    "other_electrical",
    "not_electrical",
]


class ElectricalObservation(BaseModel):
    file: str
    photo_type: PhotoType
    # --- meter cabinet
    board_material: Literal["wood", "modern_enclosure", "unknown"] = "unknown"
    fuse_type: Literal["screw", "mcb", "mixed", "none_visible"] = "none_visible"
    has_rcd: Optional[bool] = None
    meter_types: list[Literal["ferraris", "digital"]] = []
    meter_count: int = 0
    free_meter_space: Optional[bool] = None   # empty slot / blank panel for an extra meter
    meter_location: Optional[str] = None      # e.g. "basement", "hallway"
    # --- meter close-up
    obis_code: Optional[Literal["1.8.0", "2.8.0"]] = None
    meter_reading_kwh: Optional[str] = None   # only if readable, never guessed
    meter_number: Optional[str] = None        # only if readable, never guessed
    # --- service connection box
    cover_closed: Optional[bool] = None
    main_fuse_a: Optional[int] = None         # only if a rating is readable (label or fuse), never guessed
    # --- photo quality (feeds the 'Photo quality check' item)
    quality_issues: list[Literal["blur", "reflection", "too_dark", "too_bright", "finger_or_object", "too_far", "obstructed"]] = []
    description: str = Field("", description="One short sentence describing what is visible, used as evidence text")
    confidence: float = Field(0.0, ge=0.0, le=1.0)
