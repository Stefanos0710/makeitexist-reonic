"""What the photo sorter says about ONE photo: category + quality. No checklist answers."""
from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field

Category = Literal[
    "roof_overview", "roof_tile", "roof_asbestos_fibre_cement", "meter_cabinet_open", "meter_reading",
    "service_connection_box", "heating_system", "heating_nameplate", "hot_water_tank", "hp_outdoor_location",
    "wall_penetration_inside", "wall_penetration_outside", "solar_thermal", "scaffolding_area", "existing_pv",
    "existing_wallbox", "hp_indoor_location", "hot_water_heater", "passage_door_stairs", "other",
]
Quality = Literal["blur", "reflection", "too_dark", "too_bright", "finger_or_object", "too_far", "obstructed"]
HotWater = Literal["storage_tank", "instantaneous_heater", "none"]


class PhotoSort(BaseModel):
    file: str
    category: Category
    quality_issues: list[Quality] = []
    description: str = Field("", description="One short factual sentence: what the photo shows")
    confidence: float = Field(0.0, ge=0.0, le=1.0)
    hot_water: HotWater = Field("none", description=(
        "Hot water equipment clearly visible in this photo (any category): storage_tank = hot water cylinder, "
        "instantaneous_heater = small water heater under a sink / on a wall, none = not visible or unsure. "
        "Oil tanks and red expansion vessels are NOT hot water tanks."))
