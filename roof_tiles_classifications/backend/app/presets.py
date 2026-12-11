"""Curated test presets built from the official hackathon photos & transcripts."""

from __future__ import annotations

from pydantic import BaseModel


class DemoPreset(BaseModel):
    id: str
    label: str
    badge: str
    description: str
    photo_filename: str | None = None
    photo_url: str | None = None
    transcript: str | None = None
    expected_highlight: str


DEMO_PRESETS: list[DemoPreset] = [
    DemoPreset(
        id="beaver_tail_weathered",
        label="Beaver Tail (Weathered)",
        badge="Close-up",
        description="Attic-window close-up of weathered red beaver-tail tiles with moss and chipped edges.",
        photo_filename="img_n3dyrxn3dyrxn3dy.jpg",
        photo_url="/samples/photos/img_n3dyrxn3dyrxn3dy.jpg",
        transcript=None,
        expected_highlight="Beaver tail · Light/Heavy moss · Mediocre/Poor condition",
    ),
    DemoPreset(
        id="frankfurt_pan_clean",
        label="Frankfurt Pan Tile",
        badge="Close-up",
        description="Ladder-level close-up of grey concrete Frankfurt pan tiles at the eaves.",
        photo_filename="img_ud0zlwud0zlwud0z.jpg",
        photo_url="/samples/photos/img_ud0zlwud0zlwud0z.jpg",
        transcript=None,
        expected_highlight="Frankfurt pan tile · Clean/Light moss · Good condition",
    ),
    DemoPreset(
        id="asbestos_hazard",
        label="Asbestos Roof Alert",
        badge="Safety Flag",
        description="Weathered corrugated fibre-cement sheets viewed from a ladder.",
        photo_filename="img_j2dsl7j2dsl7j2ds.jpg",
        photo_url="/samples/photos/img_j2dsl7j2dsl7j2ds.jpg",
        transcript=None,
        expected_highlight="Other + CRITICAL Asbestos Alert Banner",
    ),
    DemoPreset(
        id="photo_transcript_conflict",
        label="Photo vs. Transcript Conflict",
        badge="Conflict",
        description="Mossy Frankfurt pan tile photo paired with homeowner quote claiming 'beaver tails' (from transcript-1.json).",
        photo_filename="img_x5hsetx5hsetx5hs.jpg",
        photo_url="/samples/photos/img_x5hsetx5hsetx5hs.jpg",
        transcript=(
            "[1169.95s] Speaker 2 (Homeowner): And the tiles, are those a problem? "
            "They're beaver tails, I think."
        ),
        expected_highlight="Conflict detected: Photo = Frankfurt pan tile vs. Homeowner = Beaver tail",
    ),
    DemoPreset(
        id="blurry_finger_bad_photo",
        label="Bad Photo (Glare + Finger)",
        badge="Quality Gate",
        description="Blurry backlit roof shot with lens glare and a finger in the top-left corner.",
        photo_filename="img_fyapcnfyapcnfyap.jpg",
        photo_url="/samples/photos/img_fyapcnfyapcnfyap.jpg",
        transcript=None,
        expected_highlight="Stage 1 Gatekeeper blocks auto-fill & requests retake",
    ),
    DemoPreset(
        id="consultant_voice_note",
        label="Voice Note (Frankfurt Pan)",
        badge="Note",
        description="Short consultant voice/text memo with no photo uploaded.",
        photo_filename=None,
        photo_url=None,
        transcript="Note to myself: this roof is definitely a Frankfurt pan.",
        expected_highlight="Tile Type filled from note · Mossiness & Condition flagged missing",
    ),
    DemoPreset(
        id="transcript_only_pantile",
        label="Transcript (Pantile)",
        badge="Transcript",
        description="Short roof excerpt from transcript-3.json with no photo uploaded.",
        photo_filename=None,
        photo_url=None,
        transcript='Speaker 1: "And the tiles?" · Speaker 2: "Clay. Pantiles, the red ones."',
        expected_highlight="Tile Type filled from transcript · Mossiness & Condition flagged missing",
    ),
    DemoPreset(
        id="non_roof_meter_cabinet",
        label="Wrong Photo (Meter Cabinet)",
        badge="Guardrail",
        description="Old meter cabinet photo accidentally routed to the Roof Tile agent.",
        photo_filename="img_hsizg1hsizg1hsiz.jpg",
        photo_url="/samples/photos/img_hsizg1hsizg1hsiz.jpg",
        transcript=None,
        expected_highlight="Stage 1 Gatekeeper rejects non-roof image cleanly",
    ),
]


def get_preset_by_id(preset_id: str) -> DemoPreset | None:
    for preset in DEMO_PRESETS:
        if preset.id == preset_id:
            return preset
    return None
