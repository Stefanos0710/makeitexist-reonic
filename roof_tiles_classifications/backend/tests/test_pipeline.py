"""Automated unit & API contract tests for the Roof Tile Detection 3-stage pipeline."""

from __future__ import annotations

from fastapi.testclient import TestClient

from app.main import app
from app.pipeline import apply_user_decisions, merge_stage_results
from app.reonic_ids import (
    ITEM_BUILDING_NOTES_ID,
    ITEM_ROOF_TILE_PHOTO_ID,
    ITEM_TILE_TYPE_ID,
    TILE_TYPE_PART_IDS,
)
from app.schemas import (
    CardDecision,
    ConditionSpecialistResult,
    GatekeeperResult,
    TileCandidate,
    TileSpecialistResult,
    TranscriptRoofExtraction,
)


def _good_gatekeeper() -> GatekeeperResult:
    return GatekeeperResult(
        is_roof_related=True,
        photo_scope="closeup_tile",
        has_blur=False,
        has_glare_or_bad_lighting=False,
        has_obstruction_or_finger=False,
        recommended_photo_slot="roof_tile_closeup",
        usability_score=0.93,
        summary="Clear close-up of grey concrete roof tiles at the eaves.",
    )


def _frankfurt_tile(confidence: float = 0.91) -> TileSpecialistResult:
    return TileSpecialistResult(
        predicted_tile="Frankfurt pan tile",
        confidence=confidence,
        top_candidates=[
            TileCandidate(option="Frankfurt pan tile", confidence=confidence),
            TileCandidate(option="Pantile", confidence=round(1.0 - confidence, 2)),
        ],
        material_hint="grey concrete",
        visual_cues=["Symmetric flat valleys", "Bold arched concrete ridges"],
        asbestos_suspected=False,
        asbestos_confidence=0.02,
        reasoning="Symmetric double-trough concrete profile matches Frankfurt pan tile.",
    )


def _condition_result(
    moss: str = "Light moss",
    moss_conf: float = 0.85,
    cond: str = "Good",
    cond_conf: float = 0.82,
) -> ConditionSpecialistResult:
    return ConditionSpecialistResult(
        mossiness=moss,  # type: ignore[arg-type]
        mossiness_confidence=moss_conf,
        mossiness_top_candidates=[moss],  # type: ignore[list-item]
        mossiness_reasoning="Mild green growth along overlapping tile edges.",
        roof_condition=cond,  # type: ignore[arg-type]
        condition_confidence=cond_conf,
        condition_top_candidates=[cond],  # type: ignore[list-item]
        condition_reasoning="Structurally intact concrete tiles with normal weathering.",
        observed_defects=[],
    )


def test_high_confidence_preselection_and_reonic_uuid_mapping() -> None:
    res = merge_stage_results(
        photo_filename="frankfurt_pan_clean.jpeg",
        gatekeeper=_good_gatekeeper(),
        tile_specialist=_frankfurt_tile(0.91),
        condition_specialist=_condition_result(),
        transcript_extractor=None,
        stages_executed=["stage_1_image_gatekeeper", "stage_2a_tile_specialist", "stage_2b_condition_specialist", "stage_3_deterministic_merger"],
        latency_ms=1450,
    )

    assert not res.gatekeeper_blocked
    assert not res.asbestos_alert.triggered
    tile_card = res.cards[0]
    assert tile_card.can_one_tap_confirm is True
    assert tile_card.preselected_value == "Frankfurt pan tile"
    assert tile_card.status == "filled"

    tile_item = next(i for i in res.checklist_items if i.item_id == ITEM_TILE_TYPE_ID)
    assert tile_item.part_id == TILE_TYPE_PART_IDS["Frankfurt pan tile"]
    assert tile_item.value == "Frankfurt pan tile"

    photo_item = next(i for i in res.checklist_items if i.item_id == ITEM_ROOF_TILE_PHOTO_ID)
    assert photo_item.value == ["frankfurt_pan_clean.jpeg"]
    assert photo_item.status == "filled"


def test_confidence_gate_blocks_preselection_when_unsure() -> None:
    res = merge_stage_results(
        photo_filename="whole_house_red_roof.jpeg",
        gatekeeper=_good_gatekeeper(),
        tile_specialist=_frankfurt_tile(0.54),
        condition_specialist=_condition_result(moss_conf=0.61, cond_conf=0.58),
        transcript_extractor=None,
        stages_executed=["stage_3_deterministic_merger"],
        latency_ms=900,
        confidence_threshold=0.70,
    )

    for card in res.cards:
        assert card.can_one_tap_confirm is False
        assert card.preselected_value is None
        assert card.status == "needs_human"

    assert res.cards[0].top_candidates == ["Frankfurt pan tile", "Pantile"]


def test_asbestos_roof_triggers_critical_banner_and_forces_poor_condition() -> None:
    asbestos_tile = TileSpecialistResult(
        predicted_tile="Other",
        confidence=0.95,
        top_candidates=[TileCandidate(option="Other", confidence=0.95)],
        material_hint="corrugated fibre cement",
        visual_cues=["Large grey weathered corrugated sheets"],
        asbestos_suspected=True,
        asbestos_confidence=0.92,
        asbestos_reason="Aged corrugated fibre-cement sheets likely contain asbestos.",
        reasoning="Corrugated fibre cement roof requires asbestos remediation check.",
    )
    res = merge_stage_results(
        photo_filename="corrugated_asbestos_suspect.jpeg",
        gatekeeper=_good_gatekeeper(),
        tile_specialist=asbestos_tile,
        condition_specialist=_condition_result(cond="Good", cond_conf=0.80),
        transcript_extractor=None,
        stages_executed=["stage_3_deterministic_merger"],
        latency_ms=1100,
    )

    assert res.asbestos_alert.triggered is True
    assert any(f.category == "asbestos" and f.level == "critical" for f in res.flags)
    # Condition must never stay Good/Excellent if asbestos is suspected
    cond_card = res.cards[2]
    assert cond_card.ai_suggested_value == "Poor"


def test_photo_vs_transcript_conflict_detected_and_resolved_on_confirm() -> None:
    transcript_claim = TranscriptRoofExtraction(
        mentions_roof_tiles=True,
        tile_type="Beaver tail",
        confidence=0.68,
        speaker_role="homeowner",
        exact_quote="They're beaver tails, I think.",
        timestamp_or_ref="1169.95s",
        has_internal_correction=False,
    )
    res = merge_stage_results(
        photo_filename="frankfurt_pan_mossy.jpeg",
        gatekeeper=_good_gatekeeper(),
        tile_specialist=_frankfurt_tile(0.90),
        condition_specialist=_condition_result(moss="Heavy moss"),
        transcript_extractor=transcript_claim,
        stages_executed=["stage_3_deterministic_merger"],
        latency_ms=1300,
    )

    tile_card = res.cards[0]
    assert tile_card.status == "conflict"
    assert tile_card.conflict is not None
    assert tile_card.conflict.photo_value == "Frankfurt pan tile"
    assert tile_card.conflict.transcript_value == "Beaver tail"
    assert any(f.id == "flag-tile-conflict" for f in res.flags)

    # Consultant confirms the photo pick -> conflict flag clears
    confirmed = apply_user_decisions(
        res,
        [
            CardDecision(card_id="tile_type", action="confirm"),
            CardDecision(card_id="mossiness", action="skip"),
            CardDecision(card_id="roof_condition", action="override", selected_value="Mediocre"),
        ],
    )
    assert not any(f.id == "flag-tile-conflict" for f in confirmed.flags)
    assert confirmed.confirmed_count == 1
    assert confirmed.ai_estimate_count == 1
    assert confirmed.corrected_count == 1
    assert confirmed.needs_human_count == 0

    notes_item = next(i for i in confirmed.checklist_items if i.item_id == ITEM_BUILDING_NOTES_ID)
    assert "Mediocre" in str(notes_item.value)


def test_gatekeeper_blocks_blurry_finger_photo() -> None:
    bad_gate = GatekeeperResult(
        is_roof_related=True,
        photo_scope="unusable_quality",
        has_blur=True,
        has_glare_or_bad_lighting=True,
        has_obstruction_or_finger=True,
        recommended_photo_slot="none",
        usability_score=0.18,
        summary="Blurry backlit roof with finger in top-left corner.",
        retake_tip="Keep fingers clear of the lens and shoot with the sun behind you.",
    )
    res = merge_stage_results(
        photo_filename="blurry_finger_glare.jpeg",
        gatekeeper=bad_gate,
        tile_specialist=None,
        condition_specialist=None,
        transcript_extractor=None,
        stages_executed=["stage_1_image_gatekeeper", "stage_3_deterministic_merger"],
        latency_ms=600,
    )

    assert res.gatekeeper_blocked is True
    assert all(c.preselected_value is None for c in res.cards)
    assert any(f.category == "photo_quality" and f.level == "high" for f in res.flags)


def test_transcript_only_marks_moss_and_condition_missing() -> None:
    transcript_claim = TranscriptRoofExtraction(
        mentions_roof_tiles=True,
        tile_type="Pantile",
        confidence=0.84,
        speaker_role="homeowner",
        exact_quote="Clay. Pantiles, the red ones.",
        timestamp_or_ref="1195.36s",
        has_internal_correction=False,
    )
    res = merge_stage_results(
        photo_filename=None,
        gatekeeper=None,
        tile_specialist=None,
        condition_specialist=None,
        transcript_extractor=transcript_claim,
        stages_executed=["stage_2c_transcript_extractor", "stage_3_deterministic_merger"],
        latency_ms=500,
    )

    assert res.cards[0].preselected_value == "Pantile"
    assert res.cards[0].status == "filled"
    assert res.cards[1].status == "missing"
    assert res.cards[2].status == "missing"
    assert any(f.id == "flag-missing-tile-photo" for f in res.flags)


def test_cant_tell_action_clears_value_and_flags_retake() -> None:
    res = merge_stage_results(
        photo_filename="frankfurt_pan_clean.jpeg",
        gatekeeper=_good_gatekeeper(),
        tile_specialist=_frankfurt_tile(0.91),
        condition_specialist=_condition_result(),
        transcript_extractor=None,
        stages_executed=["stage_3_deterministic_merger"],
        latency_ms=800,
    )
    confirmed = apply_user_decisions(
        res,
        [
            CardDecision(card_id="tile_type", action="cant_tell"),
            CardDecision(card_id="mossiness", action="confirm"),
            CardDecision(card_id="roof_condition", action="confirm"),
        ],
    )
    tile_item = next(i for i in confirmed.checklist_items if i.item_id == ITEM_TILE_TYPE_ID)
    assert tile_item.value is None
    assert tile_item.status == "needs_human"
    assert tile_item.review_state == "needs_retake"
    assert any(f.id == "flag-retake-tile_type" for f in confirmed.flags)


def test_fastapi_health_and_presets_endpoints() -> None:
    client = TestClient(app)
    health_res = client.get("/api/health")
    assert health_res.status_code == 200
    body = health_res.json()
    assert body["status"] == "ok"
    assert body["vision_model"] == "gpt-6-luna"

    presets_res = client.get("/api/roof-tile/presets")
    assert presets_res.status_code == 200
    presets = presets_res.json()
    assert len(presets) >= 5
    assert any(p["id"] == "asbestos_hazard" for p in presets)
