"""3-Stage Roof Tile Detection pipeline + deterministic Stage 3 merger & decision applier."""

from __future__ import annotations

import asyncio
import base64
import io
import time
import uuid
from pathlib import Path

from openai import AsyncOpenAI
from PIL import Image, ImageOps

from .config import settings
from .prompts import (
    CONDITION_SPECIALIST_SYSTEM_PROMPT,
    GATEKEEPER_SYSTEM_PROMPT,
    TILE_SPECIALIST_SYSTEM_PROMPT,
    TRANSCRIPT_EXTRACTOR_SYSTEM_PROMPT,
)
from .reonic_ids import (
    ITEM_BUILDING_NOTES_ID,
    ITEM_ROOF_CONDITION_ID,
    ITEM_ROOF_MOSSINESS_ID,
    ITEM_ROOF_TILE_PHOTO_ID,
    ITEM_TILE_TYPE_ID,
    PART_ROOF_TILE_PHOTO_ID,
    TILE_TYPE_PART_IDS,
)
from .schemas import (
    AsbestosAlert,
    CardDecision,
    ChecklistItemResult,
    ConditionSpecialistResult,
    ConfirmDecisionsResponse,
    ConflictDetails,
    EvidenceItem,
    GatekeeperResult,
    InteractiveCard,
    PipelineTrace,
    PlannerFlag,
    RoofTileAnalysisResponse,
    TileSpecialistResult,
    TranscriptRoofExtraction,
)

TILE_TYPE_OPTIONS: list[str] = [
    "Beaver tail",
    "Flat tile",
    "Pantile",
    "Frankfurt pan tile",
    "Other",
]
MOSSINESS_OPTIONS: list[str] = ["Clean", "Light moss", "Heavy moss"]
CONDITION_OPTIONS: list[str] = ["Excellent", "Good", "Mediocre", "Poor"]


def _get_openai_client() -> AsyncOpenAI:
    if not settings.openai_api_key or settings.openai_api_key == "your-openai-api-key-here":
        raise RuntimeError(
            "OPENAI_API_KEY is not configured. Add it to roof_tiles_classifications/backend/.env"
        )
    kwargs: dict[str, str] = {"api_key": settings.openai_api_key}
    if settings.openai_base_url:
        kwargs["base_url"] = settings.openai_base_url
    return AsyncOpenAI(**kwargs)


def encode_image_to_data_url(image_bytes: bytes, max_dim: int | None = None) -> str:
    """Normalize EXIF orientation, resize large images for low latency, and encode as JPEG data URL."""
    limit = max_dim or settings.max_image_dimension
    with Image.open(io.BytesIO(image_bytes)) as img:
        img = ImageOps.exif_transpose(img).convert("RGB")
        if max(img.size) > limit:
            img.thumbnail((limit, limit), Image.Resampling.LANCZOS)
        buf = io.BytesIO()
        img.save(buf, format="JPEG", quality=88)
        b64 = base64.b64encode(buf.getvalue()).decode("ascii")
    return f"data:image/jpeg;base64,{b64}"


# --- Stage 1: Image Gatekeeper ---

async def run_gatekeeper(client: AsyncOpenAI, data_url: str) -> GatekeeperResult:
    completion = await client.chat.completions.parse(
        model=settings.openai_vision_model,
        messages=[
            {"role": "system", "content": GATEKEEPER_SYSTEM_PROMPT},
            {
                "role": "user",
                "content": [
                    {
                        "type": "text",
                        "text": "Inspect this site-visit photo and assess whether it is usable for roof tile inspection.",
                    },
                    {"type": "image_url", "image_url": {"url": data_url, "detail": "high"}},
                ],
            },
        ],
        response_format=GatekeeperResult,
    )
    parsed = completion.choices[0].message.parsed
    if parsed is None:
        raise RuntimeError("Stage 1 Gatekeeper returned no structured output.")
    return parsed


# --- Stage 2a: Tile Profile & Asbestos Specialist ---

async def run_tile_specialist(
    client: AsyncOpenAI, data_url: str, photo_scope: str
) -> TileSpecialistResult:
    scope_hint = (
        "Note: This is a whole-roof / distant exterior shot, so keep confidence conservative if exact tile profile edges are hard to see."
        if photo_scope == "whole_roof"
        else "This is a close/medium roof photo. Carefully inspect the tile front-edge profile and material."
    )
    completion = await client.chat.completions.parse(
        model=settings.openai_vision_model,
        messages=[
            {"role": "system", "content": TILE_SPECIALIST_SYSTEM_PROMPT},
            {
                "role": "user",
                "content": [
                    {"type": "text", "text": f"Classify the roof tile type and check for asbestos risk. {scope_hint}"},
                    {"type": "image_url", "image_url": {"url": data_url, "detail": "high"}},
                ],
            },
        ],
        response_format=TileSpecialistResult,
    )
    parsed = completion.choices[0].message.parsed
    if parsed is None:
        raise RuntimeError("Stage 2a Tile Specialist returned no structured output.")
    return parsed


# --- Stage 2b: Moss & Roof Condition Specialist ---

async def run_condition_specialist(
    client: AsyncOpenAI, data_url: str, photo_scope: str
) -> ConditionSpecialistResult:
    scope_hint = (
        "Note: This is a whole-roof / distant shot, so be conservative with confidence if fine moss or cracks are hard to verify."
        if photo_scope == "whole_roof"
        else "Inspect moss/lichen coverage and physical tile condition closely."
    )
    completion = await client.chat.completions.parse(
        model=settings.openai_vision_model,
        messages=[
            {"role": "system", "content": CONDITION_SPECIALIST_SYSTEM_PROMPT},
            {
                "role": "user",
                "content": [
                    {"type": "text", "text": f"Assess roof mossiness and structural roof condition. {scope_hint}"},
                    {"type": "image_url", "image_url": {"url": data_url, "detail": "high"}},
                ],
            },
        ],
        response_format=ConditionSpecialistResult,
    )
    parsed = completion.choices[0].message.parsed
    if parsed is None:
        raise RuntimeError("Stage 2b Condition Specialist returned no structured output.")
    return parsed


# --- Stage 2c: Transcript Extractor ---

async def run_transcript_extractor(
    client: AsyncOpenAI, transcript_text: str
) -> TranscriptRoofExtraction:
    completion = await client.chat.completions.parse(
        model=settings.openai_text_model,
        messages=[
            {"role": "system", "content": TRANSCRIPT_EXTRACTOR_SYSTEM_PROMPT},
            {
                "role": "user",
                "content": f"Extract any roof tile claims from this site-visit transcript excerpt:\n\n{transcript_text}",
            },
        ],
        response_format=TranscriptRoofExtraction,
    )
    parsed = completion.choices[0].message.parsed
    if parsed is None:
        raise RuntimeError("Stage 2c Transcript Extractor returned no structured output.")
    return parsed


# --- Stage 3: Pure Deterministic Merger & Cross-Checker ---

def merge_stage_results(
    *,
    photo_filename: str | None,
    gatekeeper: GatekeeperResult | None,
    tile_specialist: TileSpecialistResult | None,
    condition_specialist: ConditionSpecialistResult | None,
    transcript_extractor: TranscriptRoofExtraction | None,
    stages_executed: list[str],
    latency_ms: int,
    confidence_threshold: float | None = None,
    model_vision: str | None = None,
    model_text: str | None = None,
) -> RoofTileAnalysisResponse:
    """
    Deterministic Stage 3 merger:
    - Enforces confidence gating (pre-select only when confidence >= threshold)
    - Detects photo-vs-transcript conflicts (photo wins default suggestion)
    - Builds Asbestos high-alert banner and planner flags
    - Emits both Duolingo interactive cards and Reonic's shared checklist contract
    """
    threshold = (
        confidence_threshold
        if confidence_threshold is not None
        else settings.confidence_threshold
    )
    analysis_id = f"roof-{uuid.uuid4().hex[:10]}"
    flags: list[PlannerFlag] = []

    gatekeeper_blocked = False
    gatekeeper_message: str | None = None

    if gatekeeper is not None:
        if gatekeeper.photo_scope == "not_a_roof":
            gatekeeper_blocked = True
            gatekeeper_message = (
                f"This photo does not appear to show a roof ({gatekeeper.summary}). "
                "Please upload a close-up photo of the roof tiles."
            )
            flags.append(
                PlannerFlag(
                    id="flag-not-a-roof",
                    level="medium",
                    category="photo_quality",
                    title="Non-roof photo uploaded",
                    text=gatekeeper_message,
                )
            )
        elif gatekeeper.photo_scope == "unusable_quality":
            gatekeeper_blocked = True
            issues = []
            if gatekeeper.has_blur:
                issues.append("blur")
            if gatekeeper.has_glare_or_bad_lighting:
                issues.append("glare/lighting")
            if gatekeeper.has_obstruction_or_finger:
                issues.append("finger/obstruction in frame")
            issue_str = ", ".join(issues) if issues else "poor image quality"
            tip = f" {gatekeeper.retake_tip}" if gatekeeper.retake_tip else ""
            gatekeeper_message = (
                f"Photo quality too low for reliable tile detection ({issue_str}).{tip}"
            )
            flags.append(
                PlannerFlag(
                    id="flag-photo-unusable",
                    level="high",
                    category="photo_quality",
                    title="Retake roof tile photo",
                    text=gatekeeper_message,
                )
            )
        elif gatekeeper.photo_scope == "whole_roof":
            flags.append(
                PlannerFlag(
                    id="flag-whole-roof-distance",
                    level="medium",
                    category="photo_quality",
                    title="Distant roof photo — close-up recommended",
                    text=(
                        gatekeeper.retake_tip
                        or "Photo shows the full house from a distance. Take a close-up of a single tile for higher certainty."
                    ),
                )
            )

    # Asbestos alert (from photo specialist OR transcript mention)
    asbestos_alert = AsbestosAlert(triggered=False)
    if tile_specialist and tile_specialist.asbestos_suspected:
        reason = (
            tile_specialist.asbestos_reason
            or "Weathered corrugated fibre-cement sheets detected — may contain asbestos."
        )
        asbestos_alert = AsbestosAlert(
            triggered=True,
            confidence=round(tile_specialist.asbestos_confidence, 2),
            title="Possible Asbestos Roof Detected",
            message=f"{reason} Stop standard PV mounting and escalate for specialist inspection.",
        )
        flags.append(
            PlannerFlag(
                id="flag-asbestos-hazard",
                level="critical",
                category="asbestos",
                title="CRITICAL: Possible asbestos roof",
                text=asbestos_alert.message,
            )
        )
    elif transcript_extractor and transcript_extractor.asbestos_mentioned:
        quote_bit = (
            f' ("{transcript_extractor.asbestos_quote}")'
            if transcript_extractor.asbestos_quote
            else ""
        )
        asbestos_alert = AsbestosAlert(
            triggered=True,
            confidence=round(max(transcript_extractor.confidence, 0.80), 2),
            title="Possible Asbestos Roof Mentioned in Transcript",
            message=(
                f"Asbestos/Eternit roof material was mentioned by {transcript_extractor.speaker_role}{quote_bit}. "
                "Verify which roof surfaces are affected before PV mounting and escalate for specialist inspection."
            ),
        )
        flags.append(
            PlannerFlag(
                id="flag-asbestos-hazard",
                level="critical",
                category="asbestos",
                title="CRITICAL: Possible asbestos roof (transcript)",
                text=asbestos_alert.message,
            )
        )

    # --- Card 1: Tile Type (photo + transcript cross-check) ---
    photo_evidence = (
        EvidenceItem(type="photo", ref=photo_filename)
        if photo_filename and not gatekeeper_blocked
        else None
    )
    transcript_has_tile = bool(
        transcript_extractor
        and transcript_extractor.mentions_roof_tiles
        and transcript_extractor.tile_type
    )
    transcript_evidence = (
        EvidenceItem(
            type="transcript",
            ref=transcript_extractor.timestamp_or_ref or "transcript_excerpt",
            quote=transcript_extractor.exact_quote,
        )
        if transcript_extractor and transcript_has_tile
        else None
    )

    tile_conflict: ConflictDetails | None = None
    tile_evidence: list[EvidenceItem] = []

    if tile_specialist is not None:
        if photo_evidence:
            tile_evidence.append(photo_evidence)
        ai_tile = tile_specialist.predicted_tile
        tile_conf = round(tile_specialist.confidence, 2)
        top_tile_options = [c.option for c in tile_specialist.top_candidates[:2]]
        if ai_tile not in top_tile_options:
            top_tile_options = [ai_tile] + top_tile_options[:1]
        tile_reasoning = tile_specialist.reasoning
        tile_cues = list(tile_specialist.visual_cues)

        if transcript_has_tile and transcript_extractor is not None:
            assert transcript_evidence is not None
            tile_evidence.append(transcript_evidence)
            if transcript_extractor.tile_type == ai_tile:
                tile_conf = round(min(0.99, max(tile_conf, tile_conf + 0.05)), 2)
                tile_reasoning = f"{tile_reasoning} Confirmed by transcript ({transcript_extractor.speaker_role})."
                tile_status = "filled" if tile_conf >= threshold else "needs_human"
            else:
                tile_status = "conflict"
                tile_conflict = ConflictDetails(
                    photo_value=ai_tile,
                    transcript_value=transcript_extractor.tile_type or "",
                    transcript_quote=transcript_extractor.exact_quote,
                    transcript_speaker=transcript_extractor.speaker_role,
                    resolution_hint=(
                        "Photo evidence usually beats a spoken guess — confirm the photo result or pick the correct tile."
                    ),
                )
                flags.append(
                    PlannerFlag(
                        id="flag-tile-conflict",
                        level="high",
                        category="conflict",
                        title="Photo vs. transcript conflict (Tile type)",
                        text=(
                            f"Photo shows '{ai_tile}' ({int(tile_conf * 100)}%), but {transcript_extractor.speaker_role} "
                            f"mentioned '{transcript_extractor.tile_type}'"
                            + (
                                f' ("{transcript_extractor.exact_quote}")'
                                if transcript_extractor.exact_quote
                                else ""
                            )
                            + "."
                        ),
                    )
                )
        else:
            tile_status = "filled" if tile_conf >= threshold else "needs_human"

        can_confirm_tile = tile_conf >= threshold
        tile_card = InteractiveCard(
            card_id="tile_type",
            item_id=ITEM_TILE_TYPE_ID,
            title="What roof tile is this?",
            subtitle="Match the tile profile to confirm the mounting system",
            options=TILE_TYPE_OPTIONS,
            ai_suggested_value=ai_tile,
            preselected_value=ai_tile if can_confirm_tile else None,
            top_candidates=top_tile_options,
            confidence=tile_conf,
            can_one_tap_confirm=can_confirm_tile,
            status=tile_status,
            review_state="ai_estimate",
            reasoning=tile_reasoning,
            visual_cues=tile_cues,
            evidence=tile_evidence,
            conflict=tile_conflict,
        )
    elif transcript_has_tile and transcript_extractor is not None:
        assert transcript_evidence is not None
        tile_evidence.append(transcript_evidence)
        ai_tile = transcript_extractor.tile_type
        tile_conf = round(transcript_extractor.confidence, 2)
        can_confirm_tile = tile_conf >= threshold
        tile_status = "filled" if can_confirm_tile else "needs_human"
        tile_card = InteractiveCard(
            card_id="tile_type",
            item_id=ITEM_TILE_TYPE_ID,
            title="What roof tile is this?",
            subtitle="Extracted from the site-visit transcript (no usable photo yet)",
            options=TILE_TYPE_OPTIONS,
            ai_suggested_value=ai_tile,
            preselected_value=ai_tile if can_confirm_tile else None,
            top_candidates=[ai_tile] if ai_tile else [],
            confidence=tile_conf,
            can_one_tap_confirm=can_confirm_tile,
            status=tile_status,
            review_state="ai_estimate",
            reasoning=transcript_extractor.note
            or f"Mentioned by {transcript_extractor.speaker_role} in the conversation.",
            visual_cues=(
                [f'Quote: "{transcript_extractor.exact_quote}"']
                if transcript_extractor.exact_quote
                else []
            ),
            evidence=tile_evidence,
        )
    else:
        missing_msg = (
            gatekeeper_message
            if gatekeeper_blocked
            else "No roof photo or roof-tile mention in transcript. Please pick manually or upload a tile close-up."
        )
        tile_card = InteractiveCard(
            card_id="tile_type",
            item_id=ITEM_TILE_TYPE_ID,
            title="What roof tile is this?",
            subtitle="Manual selection or retake required",
            options=TILE_TYPE_OPTIONS,
            ai_suggested_value=None,
            preselected_value=None,
            top_candidates=[],
            confidence=0.0,
            can_one_tap_confirm=False,
            status="needs_human" if gatekeeper_blocked else "missing",
            review_state="needs_retake" if gatekeeper_blocked else "missing",
            reasoning=missing_msg,
            evidence=[],
            missing_reason=missing_msg,
        )

    # --- Card 2: Mossiness ---
    if condition_specialist is not None:
        moss_val = condition_specialist.mossiness
        moss_conf = round(condition_specialist.mossiness_confidence, 2)
        can_confirm_moss = moss_conf >= threshold
        moss_tops = list(condition_specialist.mossiness_top_candidates[:2])
        if moss_val not in moss_tops:
            moss_tops = [moss_val] + moss_tops[:1]

        moss_card = InteractiveCard(
            card_id="mossiness",
            item_id=ITEM_ROOF_MOSSINESS_ID,
            title="How mossy is the roof?",
            subtitle="Heavy moss can require cleaning before PV hook installation",
            options=MOSSINESS_OPTIONS,
            ai_suggested_value=moss_val,
            preselected_value=moss_val if can_confirm_moss else None,
            top_candidates=moss_tops,
            confidence=moss_conf,
            can_one_tap_confirm=can_confirm_moss,
            status="filled" if can_confirm_moss else "needs_human",
            review_state="ai_estimate",
            reasoning=condition_specialist.mossiness_reasoning,
            visual_cues=[],
            evidence=[photo_evidence] if photo_evidence else [],
        )
        if moss_val == "Heavy moss":
            flags.append(
                PlannerFlag(
                    id="flag-heavy-moss",
                    level="medium",
                    category="moss",
                    title="Heavy moss / lichen growth",
                    text=f"Heavy biological buildup detected: {condition_specialist.mossiness_reasoning}",
                )
            )
    else:
        reason = (
            gatekeeper_message
            if gatekeeper_blocked
            else "No roof photo provided — visual inspection is required to assess mossiness."
        )
        moss_card = InteractiveCard(
            card_id="mossiness",
            item_id=ITEM_ROOF_MOSSINESS_ID,
            title="How mossy is the roof?",
            subtitle="Needs a roof photo (cannot be inferred from transcript alone)",
            options=MOSSINESS_OPTIONS,
            ai_suggested_value=None,
            preselected_value=None,
            top_candidates=[],
            confidence=0.0,
            can_one_tap_confirm=False,
            status="missing" if not gatekeeper_blocked else "needs_human",
            review_state="missing" if not gatekeeper_blocked else "needs_retake",
            reasoning=reason,
            evidence=[],
            missing_reason=reason,
        )

    # --- Card 3: Roof Condition ---
    if condition_specialist is not None:
        cond_val = condition_specialist.roof_condition
        # If photo shows suspected asbestos, never let roof condition look better than "Poor"
        if tile_specialist and tile_specialist.asbestos_suspected and cond_val in ("Excellent", "Good", "Mediocre"):
            cond_val = "Poor"
        cond_conf = round(condition_specialist.condition_confidence, 2)
        can_confirm_cond = cond_conf >= threshold
        cond_tops = list(condition_specialist.condition_top_candidates[:2])
        if cond_val not in cond_tops:
            cond_tops = [cond_val] + cond_tops[:1]

        cond_card = InteractiveCard(
            card_id="roof_condition",
            item_id=ITEM_ROOF_CONDITION_ID,
            title="What's the roof condition?",
            subtitle="Spot cracked or worn tiles early to prevent installation delays",
            options=CONDITION_OPTIONS,
            ai_suggested_value=cond_val,
            preselected_value=cond_val if can_confirm_cond else None,
            top_candidates=cond_tops,
            confidence=cond_conf,
            can_one_tap_confirm=can_confirm_cond,
            status="filled" if can_confirm_cond else "needs_human",
            review_state="ai_estimate",
            reasoning=condition_specialist.condition_reasoning,
            visual_cues=list(condition_specialist.observed_defects),
            evidence=[photo_evidence] if photo_evidence else [],
        )
        if cond_val in ("Mediocre", "Poor") and not asbestos_alert.triggered:
            defects = (
                f" Observed: {', '.join(condition_specialist.observed_defects)}."
                if condition_specialist.observed_defects
                else ""
            )
            flags.append(
                PlannerFlag(
                    id="flag-roof-damage",
                    level="high" if cond_val == "Poor" else "medium",
                    category="damage",
                    title=f"Roof condition rated {cond_val}",
                    text=f"{condition_specialist.condition_reasoning}{defects}",
                )
            )
    else:
        reason = (
            gatekeeper_message
            if gatekeeper_blocked
            else "No roof photo provided — visual inspection is required to assess roof condition."
        )
        cond_card = InteractiveCard(
            card_id="roof_condition",
            item_id=ITEM_ROOF_CONDITION_ID,
            title="What's the roof condition?",
            subtitle="Needs a roof photo (cannot be inferred from transcript alone)",
            options=CONDITION_OPTIONS,
            ai_suggested_value=None,
            preselected_value=None,
            top_candidates=[],
            confidence=0.0,
            can_one_tap_confirm=False,
            status="missing" if not gatekeeper_blocked else "needs_human",
            review_state="missing" if not gatekeeper_blocked else "needs_retake",
            reasoning=reason,
            evidence=[],
            missing_reason=reason,
        )

    # Missing photo flag when transcript-only
    if photo_filename is None:
        flags.append(
            PlannerFlag(
                id="flag-missing-tile-photo",
                level="medium",
                category="missing_evidence",
                title="Missing roof tile close-up photo",
                text="Only transcript data was provided. Upload a close-up roof tile photo to verify tile profile, mossiness, and condition.",
            )
        )

    cards = [tile_card, moss_card, cond_card]

    # --- Build Reonic Shared Contract Checklist Items ---
    checklist_items = _build_checklist_items(
        cards=cards,
        photo_filename=photo_filename,
        gatekeeper=gatekeeper,
        asbestos_alert=asbestos_alert,
    )

    trace = PipelineTrace(
        model_vision=model_vision or settings.openai_vision_model,
        model_text=model_text or settings.openai_text_model,
        confidence_threshold=threshold,
        stages_executed=stages_executed,
        latency_ms=latency_ms,
        gatekeeper=gatekeeper,
        tile_specialist=tile_specialist,
        condition_specialist=condition_specialist,
        transcript_extractor=transcript_extractor,
    )

    return RoofTileAnalysisResponse(
        analysis_id=analysis_id,
        photo_filename=photo_filename,
        gatekeeper_blocked=gatekeeper_blocked,
        gatekeeper_message=gatekeeper_message,
        asbestos_alert=asbestos_alert,
        cards=cards,
        checklist_items=checklist_items,
        flags=flags,
        pipeline_trace=trace,
    )


def _build_checklist_items(
    *,
    cards: list[InteractiveCard],
    photo_filename: str | None,
    gatekeeper: GatekeeperResult | None,
    asbestos_alert: AsbestosAlert,
) -> list[ChecklistItemResult]:
    card_by_id = {c.card_id: c for c in cards}
    tile_card = card_by_id["tile_type"]
    moss_card = card_by_id["mossiness"]
    cond_card = card_by_id["roof_condition"]

    tile_val = tile_card.ai_suggested_value
    items: list[ChecklistItemResult] = [
        ChecklistItemResult(
            item_id=ITEM_TILE_TYPE_ID,
            part_id=TILE_TYPE_PART_IDS.get(tile_val) if tile_val else None,
            item_key="roof_tile_type",
            title="Tile type",
            value=tile_val,
            status=tile_card.status,
            review_state=tile_card.review_state,
            confidence=tile_card.confidence,
            evidence=tile_card.evidence,
            note=tile_card.reasoning,
        ),
    ]

    # Reonic Image Slot: Photo of a roof tile
    if photo_filename and gatekeeper and gatekeeper.photo_scope == "closeup_tile":
        items.append(
            ChecklistItemResult(
                item_id=ITEM_ROOF_TILE_PHOTO_ID,
                part_id=PART_ROOF_TILE_PHOTO_ID,
                item_key="photo_roof_tile",
                title="Photo of a roof tile",
                value=[photo_filename],
                status="filled",
                review_state="ai_estimate",
                confidence=round(gatekeeper.usability_score, 2),
                evidence=[EvidenceItem(type="photo", ref=photo_filename)],
                note=gatekeeper.summary,
            )
        )
    else:
        photo_note = (
            "Distant whole-roof photo uploaded; close-up of a single roof tile still recommended."
            if gatekeeper and gatekeeper.photo_scope == "whole_roof"
            else "No usable close-up photo of a roof tile provided."
        )
        items.append(
            ChecklistItemResult(
                item_id=ITEM_ROOF_TILE_PHOTO_ID,
                part_id=PART_ROOF_TILE_PHOTO_ID,
                item_key="photo_roof_tile",
                title="Photo of a roof tile",
                value=[],
                status="missing",
                review_state="missing",
                confidence=0.0,
                evidence=[],
                note=photo_note,
            )
        )

    # Extension items for Mossiness & Roof Condition
    items.append(
        ChecklistItemResult(
            item_id=ITEM_ROOF_MOSSINESS_ID,
            part_id=None,
            item_key="roof_mossiness",
            title="Roof mossiness",
            value=moss_card.ai_suggested_value,
            status=moss_card.status,
            review_state=moss_card.review_state,
            confidence=moss_card.confidence,
            evidence=moss_card.evidence,
            note=moss_card.reasoning,
        )
    )
    items.append(
        ChecklistItemResult(
            item_id=ITEM_ROOF_CONDITION_ID,
            part_id=None,
            item_key="roof_condition",
            title="Roof condition",
            value=cond_card.ai_suggested_value,
            status=cond_card.status,
            review_state=cond_card.review_state,
            confidence=cond_card.confidence,
            evidence=cond_card.evidence,
            note=cond_card.reasoning,
        )
    )

    # Mapped Reonic Freetext: More information about the building
    note_parts: list[str] = []
    if moss_card.ai_suggested_value:
        note_parts.append(f"Roof mossiness: {moss_card.ai_suggested_value} ({moss_card.review_state})")
    if cond_card.ai_suggested_value:
        note_parts.append(f"Roof condition: {cond_card.ai_suggested_value} ({cond_card.review_state})")
    if cond_card.visual_cues:
        note_parts.append(f"Observed defects: {', '.join(cond_card.visual_cues)}")
    if asbestos_alert.triggered:
        note_parts.append(f"SAFETY ALERT: {asbestos_alert.message}")

    combined_notes = " | ".join(note_parts)
    items.append(
        ChecklistItemResult(
            item_id=ITEM_BUILDING_NOTES_ID,
            part_id=None,
            item_key="building_roof_notes",
            title="More information about the building",
            value=combined_notes if combined_notes else None,
            status="filled" if combined_notes else "missing",
            review_state="ai_estimate" if combined_notes else "missing",
            confidence=round(
                min(c.confidence for c in (moss_card, cond_card) if c.confidence > 0), 2
            )
            if any(c.confidence > 0 for c in (moss_card, cond_card))
            else 0.0,
            evidence=moss_card.evidence or cond_card.evidence,
            note="Synthesized from Roof Mossiness, Roof Condition, and Safety Checks.",
        )
    )

    return items


# --- Main Orchestrator-Callable Async Entrypoint ---

async def analyze_roof_tiles(
    *,
    image_bytes: bytes | None = None,
    photo_filename: str | None = None,
    transcript: str | None = None,
) -> RoofTileAnalysisResponse:
    """
    Standalone async entrypoint for the Roof Tile Detection sub-agent.
    Can be invoked directly by a Python orchestrator OR via FastAPI HTTP endpoint.
    """
    cleaned_transcript = transcript.strip() if transcript and transcript.strip() else None
    if image_bytes is None and cleaned_transcript is None:
        raise ValueError("Provide at least one input: a roof photo or a transcript excerpt.")

    t0 = time.perf_counter()
    client = _get_openai_client()
    stages_executed: list[str] = []

    gatekeeper: GatekeeperResult | None = None
    tile_specialist: TileSpecialistResult | None = None
    condition_specialist: ConditionSpecialistResult | None = None
    transcript_extractor: TranscriptRoofExtraction | None = None

    data_url: str | None = None
    if image_bytes is not None:
        data_url = encode_image_to_data_url(image_bytes)
        gatekeeper = await run_gatekeeper(client, data_url)
        stages_executed.append("stage_1_image_gatekeeper")

    # Stage 2: Launch eligible specialists in parallel
    tasks: dict[str, asyncio.Future | asyncio.Task] = {}

    if data_url is not None and gatekeeper is not None and gatekeeper.photo_scope in (
        "closeup_tile",
        "whole_roof",
    ):
        tasks["tile"] = asyncio.create_task(
            run_tile_specialist(client, data_url, gatekeeper.photo_scope)
        )
        tasks["condition"] = asyncio.create_task(
            run_condition_specialist(client, data_url, gatekeeper.photo_scope)
        )

    if cleaned_transcript is not None:
        tasks["transcript"] = asyncio.create_task(
            run_transcript_extractor(client, cleaned_transcript)
        )

    if tasks:
        keys = list(tasks.keys())
        results = await asyncio.gather(*(tasks[k] for k in keys))
        result_map = dict(zip(keys, results))
        if "tile" in result_map:
            tile_specialist = result_map["tile"]
            stages_executed.append("stage_2a_tile_specialist")
        if "condition" in result_map:
            condition_specialist = result_map["condition"]
            stages_executed.append("stage_2b_condition_specialist")
        if "transcript" in result_map:
            transcript_extractor = result_map["transcript"]
            stages_executed.append("stage_2c_transcript_extractor")

    stages_executed.append("stage_3_deterministic_merger")
    latency_ms = int((time.perf_counter() - t0) * 1000)

    return merge_stage_results(
        photo_filename=photo_filename,
        gatekeeper=gatekeeper,
        tile_specialist=tile_specialist,
        condition_specialist=condition_specialist,
        transcript_extractor=transcript_extractor,
        stages_executed=stages_executed,
        latency_ms=latency_ms,
    )


# --- Apply Human Decisions from Interactive Duolingo Cards ---

def apply_user_decisions(
    analysis: RoofTileAnalysisResponse,
    decisions: list[CardDecision],
) -> ConfirmDecisionsResponse:
    """
    Applies the consultant's Confirm / Override / Skip (X) / Can't Tell decisions
    and emits the final updated Reonic shared contract items + flags.
    """
    decision_map = {d.card_id: d for d in decisions}
    updated_cards: list[InteractiveCard] = []
    updated_flags = list(analysis.flags)

    confirmed_count = 0
    corrected_count = 0
    ai_estimate_count = 0
    needs_human_count = 0

    for card in analysis.cards:
        dec = decision_map.get(card.card_id)
        if dec is None:
            updated_cards.append(card)
            if card.review_state == "ai_estimate" and card.ai_suggested_value:
                ai_estimate_count += 1
            else:
                needs_human_count += 1
            continue

        new_card = card.model_copy(deep=True)
        if dec.action == "confirm":
            chosen = dec.selected_value or card.preselected_value or card.ai_suggested_value
            if chosen is None:
                raise ValueError(f"Cannot confirm card '{card.card_id}' without a value.")
            new_card.ai_suggested_value = chosen
            new_card.preselected_value = chosen
            new_card.status = "filled"
            new_card.review_state = "confirmed_by_user"
            new_card.confidence = 1.0
            new_card.evidence.append(EvidenceItem(type="user", ref="consultant_confirmation"))
            new_card.reasoning = f"Confirmed by consultant ({chosen}). {card.reasoning}"
            confirmed_count += 1
            if card.card_id == "tile_type":
                updated_flags = [f for f in updated_flags if f.id != "flag-tile-conflict"]

        elif dec.action == "override":
            if not dec.selected_value or dec.selected_value not in card.options:
                raise ValueError(
                    f"Invalid override value '{dec.selected_value}' for card '{card.card_id}'."
                )
            prev = card.ai_suggested_value
            new_card.ai_suggested_value = dec.selected_value
            new_card.preselected_value = dec.selected_value
            new_card.status = "filled"
            new_card.review_state = "corrected_by_user"
            new_card.confidence = 1.0
            new_card.evidence.append(EvidenceItem(type="user", ref="consultant_override"))
            if prev and prev != dec.selected_value:
                new_card.reasoning = (
                    f"Corrected by consultant from AI estimate '{prev}' to '{dec.selected_value}'."
                )
            else:
                new_card.reasoning = f"Selected by consultant ({dec.selected_value})."
            corrected_count += 1
            if card.card_id == "tile_type":
                updated_flags = [f for f in updated_flags if f.id != "flag-tile-conflict"]

        elif dec.action == "skip":
            # X = Skip for now: keep AI estimate tagged as ai_estimate (or missing if none)
            if card.ai_suggested_value:
                new_card.review_state = "ai_estimate"
                ai_estimate_count += 1
            else:
                new_card.review_state = "skipped_by_user"
                new_card.status = "missing"
                needs_human_count += 1

        elif dec.action == "cant_tell":
            new_card.ai_suggested_value = None
            new_card.preselected_value = None
            new_card.status = "needs_human"
            new_card.review_state = "needs_retake"
            new_card.confidence = 0.0
            new_card.reasoning = (
                f"Flagged by consultant as 'Can't tell / Retake needed' for {card.title}."
            )
            needs_human_count += 1
            updated_flags.append(
                PlannerFlag(
                    id=f"flag-retake-{card.card_id}",
                    level="high",
                    category="missing_evidence",
                    title=f"Follow-up needed: {card.card_id.replace('_', ' ').title()}",
                    text=f"Consultant marked '{card.title}' as unclear — new photo or office review required.",
                )
            )

        updated_cards.append(new_card)

    checklist_items = _build_checklist_items(
        cards=updated_cards,
        photo_filename=analysis.photo_filename,
        gatekeeper=analysis.pipeline_trace.gatekeeper,
        asbestos_alert=analysis.asbestos_alert,
    )

    building_note_item = next(
        (i for i in checklist_items if i.item_id == ITEM_BUILDING_NOTES_ID), None
    )
    summary_notes = (
        str(building_note_item.value)
        if building_note_item and building_note_item.value
        else "No roof notes recorded."
    )

    return ConfirmDecisionsResponse(
        analysis_id=analysis.analysis_id,
        checklist_items=checklist_items,
        flags=updated_flags,
        summary_notes=summary_notes,
        confirmed_count=confirmed_count,
        corrected_count=corrected_count,
        ai_estimate_count=ai_estimate_count,
        needs_human_count=needs_human_count,
    )
