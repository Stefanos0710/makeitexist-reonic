"""What the vision step is allowed to say about ONE electrical photo. Observations only, no decisions:
the YAML rules (copilot/rules/electrical.yaml) turn these into checklist answers."""
from __future__ import annotations

from typing import Literal, Optional

from pydantic import BaseModel, Field, field_validator

PhotoType = Literal[
    "meter_cabinet_open",       # Zählerschrank, door open, components visible
    "meter_cabinet_closed",
    "meter_closeup",            # a single meter, display / counter readable or not
    "service_connection_box",   # Hausanschlusskasten (HAK) with main fuses
    "wallbox",
    "other_electrical",
    "not_electrical",
]


RegionLabel = Literal[
    "meter_cabinet",            # the whole open cabinet (fallback when nothing more specific applies)
    "wooden_board",             # wooden mounting board
    "screw_fuses",              # group of round screw-in fuses (Diazed / Neozed)
    "mcb_row",                  # row of modular circuit breakers
    "free_meter_space",         # empty meter place / blank panel
    "meter_ferraris",           # one electromechanical meter
    "meter_digital",            # one digital meter (eHZ / smart meter)
    "meter_display",            # counter / LCD that holds the reading
    "service_connection_box",   # Hausanschlusskasten, cover open
    "main_fuses",               # the main (NH) fuses in the service connection box
    "rating_label",             # printed rating, e.g. "3 x 35 A"
    "closed_cover",             # closed cover hiding the fuses
    "wallbox",                  # EV charger
    "glare",                    # reflection spot that hides something
    "finger_or_object",         # finger, glove, boot, tool in frame
    "obstruction",              # coats, furniture etc. hiding the subject
]


class Region(BaseModel):
    """WHERE in the photo an observation comes from. Lets a human see at a glance what the system looked at."""
    label: RegionLabel
    box: list[float] = Field(description="[x_min, y_min, x_max, y_max] as fractions of image width / height "
                                         "(0 = left / top, 1 = right / bottom)")
    note: str = Field("", description="What is in the box, a few words, e.g. '4 screw-in fuses'")

    @field_validator("box")
    @classmethod
    def _clean(cls, b: list[float]) -> list[float]:
        if len(b) != 4:
            raise ValueError("box needs 4 numbers")
        b = [min(max(float(v), 0.0), 1.0) for v in b]
        x0, x1 = sorted((b[0], b[2]))
        y0, y1 = sorted((b[1], b[3]))
        return [round(x0, 3), round(y0, 3), round(x1, 3), round(y1, 3)]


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
    meter_location: Optional[str] = Field(None, description="The ROOM the cabinet is in (basement, hallway, garage, "
                                          "utility room), only if the photo shows it. Not a position inside the cabinet.")
    meter_cabinet_number: Optional[str] = Field(None, description="ID / number printed on the meter cabinet, only "
                                                "if clearly readable. Never guessed.")
    # --- meter close-up
    obis_code: Optional[Literal["1.8.0", "2.8.0"]] = None
    meter_reading_kwh: Optional[str] = None   # only if readable, never guessed
    meter_number: Optional[str] = None        # only if readable, never guessed
    # --- service connection box
    cover_closed: Optional[bool] = None
    main_fuse_a: Optional[int] = None         # only if a rating is readable (label or fuse), never guessed
    # --- photo quality (feeds the 'Photo quality check' item)
    quality_issues: list[Literal["blur", "reflection", "too_dark", "too_bright", "finger_or_object", "too_far", "obstructed"]] = []
    # --- where things are (bounding boxes, approximate: pointing, not pixel segmentation)
    regions: list[Region] = Field([], description="One box per relevant component or problem. Nothing irrelevant.")
    description: str = Field("", description="One short sentence describing what is visible, used as evidence text")
    confidence: float = Field(0.0, ge=0.0, le=1.0)

    @field_validator("regions", mode="before")
    @classmethod
    def _drop_bad_regions(cls, v):
        """A malformed box from the model must not cost us the whole observation: drop just that box."""
        good = []
        for r in v or []:
            try:
                good.append(Region.model_validate(r))
            except ValueError:
                continue
        return good
