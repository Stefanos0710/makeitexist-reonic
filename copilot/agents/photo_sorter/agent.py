"""Photo sorter + quality check. Step 1 of the pipeline: classify every photo, assign it to checklist Image slots,
detect quality problems (blur, reflection, finger, dark). Other agents read ctx.photo_labels.

TODO: one vision call per photo (parallel), structured output -> PhotoLabel.
"""
from copilot.agents.base import AgentOutput, VisitContext
from copilot.tracing import observe

CATEGORIES = [
    "roof_overview", "roof_tile", "roof_asbestos_fibre_cement", "meter_cabinet_open", "meter_reading",
    "service_connection_box", "heating_system", "heating_nameplate", "hot_water_tank", "hp_outdoor_location",
    "wall_penetration_inside", "wall_penetration_outside", "solar_thermal", "scaffolding_area", "existing_pv",
    "existing_wallbox", "hp_indoor_location", "hot_water_heater", "passage_door_stairs", "other",
]


@observe(name="photo_sorter")
def run(ctx: VisitContext) -> AgentOutput:
    raise NotImplementedError
