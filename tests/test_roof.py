"""Offline unit tests for the roof agent (no OpenAI API key needed)."""
import os
from pathlib import Path

os.environ["ROOF_OFFLINE"] = "1"

from copilot.agents.base import VisitContext  # noqa: E402
from copilot.agents.roof import agent as roof  # noqa: E402
from copilot.checklist import flatten, load_checklist  # noqa: E402

ITEMS = flatten(load_checklist("data/checklist.example.en.json"))


def _by_title(title: str) -> str:
    return next(i.id for i in ITEMS if i.title == title)


def _run(photo_names: list[str], voice_notes: list[str] | None = None):
    ctx = VisitContext(
        checklist_items=ITEMS,
        photos=[Path("data/images") / name for name in photo_names],
        voice_notes=voice_notes or [],
    )
    out = roof.run(ctx)
    return {i.item_id: i for i in out.items}, out.flags, ctx.photo_labels


def test_frankfurt_pan_closeup_fills_tile_type_and_photo_slot():
    by_id, flags, labels = _run(["img_ud0zlwud0zlwud0z.jpg"])
    tile = by_id[_by_title("Tile type")]
    assert tile.value == "Frankfurt pan tile"
    assert tile.status == "filled"
    assert tile.confidence >= 0.70
    assert tile.evidence and tile.evidence[0].file == "img_ud0zlwud0zlwud0z.jpg"

    photo_slot = by_id[_by_title("Photo of a roof tile")]
    assert photo_slot.status == "filled"
    assert any("img_ud0zlwud0zlwud0z.jpg" in files for files in photo_slot.value.values())
    assert labels and labels[0].category == "roof_tile"
    assert not any("asbestos" in f.text.lower() for f in flags)


def test_corrugated_asbestos_triggers_high_flag_and_other_tile():
    by_id, flags, _ = _run(["img_j2dsl7j2dsl7j2ds.jpg"])
    tile = by_id[_by_title("Tile type")]
    assert tile.value == "Other"
    assert tile.status == "filled"
    assert any("asbestos" in f.text.lower() and f.level == "high" for f in flags)


def test_beaver_tail_damaged_flags_poor_condition():
    by_id, flags, _ = _run(["img_qsucfrqsucfrqsuc.jpg"])
    tile = by_id[_by_title("Tile type")]
    assert tile.value == "Beaver tail"
    assert tile.status == "filled"
    assert any("poor" in f.text.lower() for f in flags)


def test_blurry_finger_photo_is_flagged_and_not_guessed():
    by_id, flags, _ = _run(["img_fyapcnfyapcnfyap.jpg"])
    tile = by_id[_by_title("Tile type")]
    assert tile.value is None
    assert tile.status == "needs_human"
    assert any("quality" in f.text.lower() and f.level == "high" for f in flags)


def test_distant_roof_stays_needs_human_under_confidence_gate():
    by_id, flags, _ = _run(["img_2ev91n2ev91n2ev9.jpg"])
    tile = by_id[_by_title("Tile type")]
    assert tile.value is None
    assert tile.status == "needs_human"
    assert any("shading" in f.text.lower() or "tree" in f.text.lower() for f in flags)


def test_voice_note_alone_fills_tile_type():
    by_id, _, _ = _run([], voice_notes=["Note to myself: this roof is definitely a Frankfurt pan."])
    tile = by_id[_by_title("Tile type")]
    assert tile.value == "Frankfurt pan tile"
    assert tile.status == "filled"
    assert tile.evidence and tile.evidence[0].type == "voice_note"


def test_photo_vs_voice_note_conflict_is_flagged_not_resolved():
    by_id, flags, _ = _run(
        ["img_ud0zlwud0zlwud0z.jpg"],
        voice_notes=["Homeowner thinks they are beaver tails."],
    )
    tile = by_id[_by_title("Tile type")]
    assert tile.status == "conflict"
    assert tile.value is None
    assert any("beaver tail" in f.text.lower() and "frankfurt pan" in f.text.lower() for f in flags)


def test_non_roof_photos_produce_empty_output():
    by_id, flags, labels = _run(["img_hsizg1hsizg1hsiz.jpg"])
    assert by_id == {}
    assert flags == []
    assert labels == []
