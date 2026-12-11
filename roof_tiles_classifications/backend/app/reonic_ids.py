"""Exact UUID constants from checklist.example.en.json (Reonic h360Offer template)."""

# Segment: PV: Roof planning
ITEM_TILE_TYPE_ID = "d9a11fbf-48f0-41ce-a06a-4ff3ad12a64b"
TILE_TYPE_PART_IDS: dict[str, str] = {
    "Beaver tail": "1b6d6905-c58b-4505-88e7-330c4eeaa753",
    "Flat tile": "ea5661bf-9d8d-4c3f-b413-17b628a47bdf",
    "Pantile": "002aefcd-8cca-4587-98d2-43b3e3318e6a",
    "Frankfurt pan tile": "60547455-9b00-432e-81f4-38548958e783",
    "Other": "ffd2bb0f-a95b-4646-9773-2b72075e369d",
}

ITEM_ROOF_TILE_PHOTO_ID = "8386b490-4831-4fd2-b8b1-2b2029872d15"
PART_ROOF_TILE_PHOTO_ID = "a21f5534-2048-4635-9a47-4786677b58da"

ITEM_ROOF_SURFACES_PHOTO_ID = "1aa2942f-cf3c-4dbc-bd41-354d75390a11"
PART_ROOF_SURFACES_TO_COVER_ID = "842e9534-7f80-452a-b4af-4f8159b44e9a"

# Segment: PV: Building and scaffolding (where supplemental roof condition/moss notes map)
ITEM_BUILDING_NOTES_ID = "c492d8da-7a50-4054-b0ee-6a3420847abf"

# Custom extension item keys (mapped to flags + building notes for orchestrator compatibility)
ITEM_ROOF_MOSSINESS_ID = "ext-roof-mossiness"
ITEM_ROOF_CONDITION_ID = "ext-roof-condition"
