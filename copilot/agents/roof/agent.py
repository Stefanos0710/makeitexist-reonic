"""Roof agent (owner: Benno; 3D roof / angle part: Harismitha).

Checklist items covered (matched dynamically by title for any Reonic checklist):
- Tile type (Radio: Beaver tail | Flat tile | Pantile | Frankfurt pan tile | Other)
- Photo of a roof tile (Image slot)
- Photos of the roof surfaces (Image slot: Roof surfaces to cover)
- Is there a solar thermal system? (Radio) & Photos of the solar thermal system (Image)
- Existing PV system (incl. balcony solar) (Radio)
- More information about the building (Freetext: mossiness, roof condition, defects, asbestos)

Flags:
- Possible asbestos roof (corrugated fibre cement — high severity)
- Poor/mediocre roof condition & damaged tiles
- Heavy moss growth
- Unusable roof photos (blur, glare, finger in frame)
- Heavy shading / roof obstacles / suspected heritage building
- Photo vs. consultant voice-note disagreement

Never guesses: confidence < 0.70 -> status="needs_human" with top candidates in note.
"""
from __future__ import annotations

import re
from pathlib import Path

from copilot.agents.base import AgentOutput, VisitContext
from copilot.agents.roof.schema import RoofObservation, TileType
from copilot.agents.roof.vision import observe_all
from copilot.checklist import FlatItem
from copilot.schema import Evidence, Flag, ItemResult, PhotoLabel, SourceAnswer
from copilot.tracing import observe

CONFIDENCE_THRESHOLD = 0.70

ROOF_CATEGORIES = {
    "roof_tile",
    "roof_overview",
    "roof_asbestos_fibre_cement",
    "solar_thermal",
    "existing_pv",
}

_VOICE_TILE_PATTERNS: list[tuple[re.Pattern[str], TileType]] = [
    (re.compile(r"\b(frankfurt\s*pan(?:\s*tiles?)?|frankfurter\s*pfannen?)\b", re.I), "Frankfurt pan tile"),
    (re.compile(r"\b(beaver\s*tails?|biberschw[aä]nze?)\b", re.I), "Beaver tail"),
    (re.compile(r"\b(flat\s*tiles?|flachziegel|glattziegel)\b", re.I), "Flat tile"),
    (re.compile(r"\b(pantiles?|pan\s*tiles?|hohlpfannen?)\b", re.I), "Pantile"),
    (re.compile(r"\b(asbestos|wellasbest|eternit|corrugated|flat\s*roofs?|slate|metal\s*roofs?)\b", re.I), "Other"),
]


def _by_title(items: list[FlatItem], title: str) -> list[FlatItem]:
    return [i for i in items if i.title == title]


def _photo_ev(obs_list: list[RoofObservation]) -> list[Evidence]:
    return [
        Evidence(
            type="photo",
            file=o.file,
            quote=o.description or None,
            source_agent="roof",
        )
        for o in obs_list
    ]


def _extract_voice_note_tile(voice_notes: list[str]) -> tuple[TileType, str] | None:
    """Extract an explicit roof-tile claim from consultant voice notes (deterministic, offline-safe)."""
    for note in voice_notes:
        text = note.strip()
        if not text:
            continue
        for pattern, tile_type in _VOICE_TILE_PATTERNS:
            if pattern.search(text):
                return tile_type, text[:180]
    return None


def _is_unusable(o: RoofObservation) -> bool:
    bad = {"blur", "finger_or_object", "too_bright", "too_dark", "obstructed"}
    return bool(set(o.quality_issues) & bad) and o.tile_confidence < CONFIDENCE_THRESHOLD


def _labels(obs: list[RoofObservation]) -> list[PhotoLabel]:
    return [
        PhotoLabel(
            file=o.file,
            category=o.photo_type,
            description=o.description,
            quality_issues=list(o.quality_issues),
            confidence=o.confidence,
        )
        for o in obs
        if o.photo_type != "not_roof"
    ]


def decide(ctx: VisitContext, obs: list[RoofObservation]) -> AgentOutput:
    """Pure deterministic decision layer: RoofObservations + voice notes -> ItemResults + Flags."""
    roof_obs = [o for o in obs if o.photo_type != "not_roof"]
    voice_tile = _extract_voice_note_tile(ctx.voice_notes)

    # If neither roof photos nor roof voice notes exist, stay silent so electrical-only cases stay clean
    if not roof_obs and voice_tile is None:
        return AgentOutput()

    items: list[ItemResult] = []
    flags: list[Flag] = []

    tile_items = _by_title(ctx.checklist_items, "Tile type")
    tile_item_ids = [it.id for it in tile_items]
    building_note_items = _by_title(ctx.checklist_items, "More information about the building")
    building_note_ids = [it.id for it in building_note_items]

    # 1. Critical safety check: Asbestos (corrugated fibre cement)
    asbestos_obs = [o for o in roof_obs if o.asbestos_suspected or o.photo_type == "roof_asbestos_fibre_cement"]
    if asbestos_obs:
        flags.append(
            Flag(
                level="high",
                text=(
                    "Possible asbestos roof (corrugated fibre-cement / Wellasbest) detected in "
                    f"{', '.join(o.file for o in asbestos_obs)}. Stop standard PV mounting and inspect."
                ),
                item_ids=tile_item_ids + building_note_ids,
                evidence=_photo_ev(asbestos_obs),
            )
        )

    # 2. Unusable roof photos (blur, glare, finger in frame)
    bad_quality_obs = [o for o in roof_obs if _is_unusable(o)]
    for o in bad_quality_obs:
        issues_str = ", ".join(o.quality_issues)
        flags.append(
            Flag(
                level="high",
                code="retake_photo",
                text=f"Roof photo '{o.file}' has quality issues ({issues_str}) — retake close-up photo.",
                item_ids=tile_item_ids,
                evidence=_photo_ev([o]),
            )
        )

    # 3. Tile type determination (prefer close-up/asbestos observations over distant overview shots)
    ranked_tile_obs = sorted(
        [o for o in roof_obs if o.tile_type is not None and not _is_unusable(o)],
        key=lambda o: (
            2 if o.photo_type in ("roof_tile", "roof_asbestos_fibre_cement") else 1,
            o.tile_confidence,
        ),
        reverse=True,
    )

    best_photo_obs = ranked_tile_obs[0] if ranked_tile_obs else None

    for it in tile_items:
        if best_photo_obs is not None:
            photo_tile = best_photo_obs.tile_type
            photo_conf = best_photo_obs.tile_confidence
            ev = _photo_ev([best_photo_obs])

            if voice_tile is not None:
                v_tile, v_quote = voice_tile
                v_ev = Evidence(type="voice_note", quote=v_quote, source_agent="roof")
                ev.append(v_ev)
                if v_tile != photo_tile:
                    note = (
                        f"Photo shows '{photo_tile}' ({int(photo_conf * 100)}%), "
                        f"but voice note mentions '{v_tile}' (\"{v_quote}\"). Human decision needed."
                    )
                    items.append(
                        ItemResult(
                            item_id=it.id,
                            value=None,
                            status="conflict",
                            confidence=0.0,
                            evidence=ev,
                            note=note,
                            source_agent="roof",
                            candidates=[
                                SourceAnswer(value=photo_tile, source_agent="roof", evidence=ev[:-1]),
                                SourceAnswer(value=v_tile, source_agent="voice_note", evidence=[v_ev]),
                            ],
                        )
                    )
                    flags.append(
                        Flag(level="high", text=note, item_ids=[it.id], evidence=ev)
                    )
                    continue
                photo_conf = min(0.99, photo_conf + 0.05)

            if photo_conf >= CONFIDENCE_THRESHOLD:
                items.append(
                    ItemResult(
                        item_id=it.id,
                        value=photo_tile,
                        status="filled",
                        confidence=round(photo_conf, 2),
                        evidence=ev,
                        note=best_photo_obs.description or None,
                        source_agent="roof",
                    )
                )
            else:
                cands = best_photo_obs.top_tile_candidates or ([photo_tile] if photo_tile else [])
                items.append(
                    ItemResult(
                        item_id=it.id,
                        value=None,
                        status="needs_human",
                        confidence=round(photo_conf, 2),
                        evidence=ev,
                        note=(
                            f"Low confidence ({int(photo_conf * 100)}%) for tile type; "
                            f"possible candidates: {', '.join(cands)}. Please confirm or take a close-up."
                        ),
                        source_agent="roof",
                    )
                )
        elif voice_tile is not None:
            v_tile, v_quote = voice_tile
            items.append(
                ItemResult(
                    item_id=it.id,
                    value=v_tile,
                    status="filled",
                    confidence=0.88,
                    evidence=[Evidence(type="voice_note", quote=v_quote, source_agent="roof")],
                    note="Extracted from consultant voice note (no usable roof tile close-up photo yet).",
                    source_agent="roof",
                )
            )
        else:
            items.append(
                ItemResult(
                    item_id=it.id,
                    value=None,
                    status="needs_human" if bad_quality_obs else "missing",
                    confidence=0.0,
                    evidence=_photo_ev(bad_quality_obs),
                    note="No usable close-up roof tile photo available. Please upload a clear tile close-up.",
                    source_agent="roof",
                )
            )

    # 4. Photo slots: "Photo of a roof tile" & "Photos of the roof surfaces"
    closeup_obs = [
        o for o in roof_obs
        if o.photo_type in ("roof_tile", "roof_asbestos_fibre_cement") and not _is_unusable(o)
    ]
    for it in _by_title(ctx.checklist_items, "Photo of a roof tile"):
        part_id = it.parts[0]["id"]
        files = [o.file for o in closeup_obs]
        items.append(
            ItemResult(
                item_id=it.id,
                value={part_id: files},
                status="filled" if files else ("needs_human" if bad_quality_obs else "missing"),
                confidence=0.88 if files else 0.0,
                evidence=_photo_ev(closeup_obs),
                note=None if files else "No usable close-up photo of a roof tile. Ask consultant for one.",
                source_agent="roof",
            )
        )

    surface_obs = [
        o for o in roof_obs
        if o.photo_type in ("roof_overview", "solar_thermal", "existing_pv", "roof_asbestos_fibre_cement")
        and not _is_unusable(o)
    ]
    if surface_obs:
        for it in _by_title(ctx.checklist_items, "Photos of the roof surfaces"):
            to_cover_part = next(
                (p["id"] for p in it.parts if "to cover" in p.get("title", "").lower() and "not" not in p.get("title", "").lower()),
                it.parts[0]["id"],
            )
            items.append(
                ItemResult(
                    item_id=it.id,
                    value={to_cover_part: [o.file for o in surface_obs]},
                    status="filled",
                    confidence=0.85,
                    evidence=_photo_ev(surface_obs),
                    source_agent="roof",
                )
            )

    # 5. Solar thermal & Existing PV detection
    solar_thermal_obs = [o for o in roof_obs if o.has_solar_thermal or o.photo_type == "solar_thermal"]
    if solar_thermal_obs:
        for it in _by_title(ctx.checklist_items, "Is there a solar thermal system?"):
            items.append(
                ItemResult(
                    item_id=it.id,
                    value="Yes",
                    status="filled",
                    confidence=0.9,
                    evidence=_photo_ev(solar_thermal_obs),
                    note="Solar thermal collectors visible on the roof.",
                    source_agent="roof",
                )
            )
        for it in _by_title(ctx.checklist_items, "Photos of the solar thermal system"):
            part_id = it.parts[0]["id"]
            items.append(
                ItemResult(
                    item_id=it.id,
                    value={part_id: [o.file for o in solar_thermal_obs]},
                    status="filled",
                    confidence=0.9,
                    evidence=_photo_ev(solar_thermal_obs),
                    source_agent="roof",
                )
            )

    existing_pv_obs = [o for o in roof_obs if o.has_existing_pv or o.photo_type == "existing_pv"]
    if existing_pv_obs:
        for it in _by_title(ctx.checklist_items, "Existing PV system (incl. balcony solar)"):
            items.append(
                ItemResult(
                    item_id=it.id,
                    value="Yes",
                    status="filled",
                    confidence=0.9,
                    evidence=_photo_ev(existing_pv_obs),
                    note="Existing PV modules visible on the roof.",
                    source_agent="roof",
                )
            )

    # 6. Mossiness, Roof Condition, Obstacles & Heritage flags -> Building notes
    moss_obs = [o for o in roof_obs if o.mossiness is not None]
    cond_obs = [o for o in roof_obs if o.roof_condition is not None]
    all_defects = sorted({d for o in roof_obs for d in o.defects})
    all_obstacles = sorted({ob for o in roof_obs for ob in o.obstacles})

    note_parts: list[str] = []
    if moss_obs:
        worst_moss = max(moss_obs, key=lambda o: {"Clean": 0, "Light moss": 1, "Heavy moss": 2}[o.mossiness or "Clean"])
        note_parts.append(f"Roof mossiness: {worst_moss.mossiness}")
        if worst_moss.mossiness == "Heavy moss":
            flags.append(
                Flag(
                    level="medium",
                    text=f"Heavy moss growth on roof ({worst_moss.file}) — cleaning may be required before PV installation.",
                    item_ids=building_note_ids,
                    evidence=_photo_ev([worst_moss]),
                )
            )

    if cond_obs:
        worst_cond = max(
            cond_obs,
            key=lambda o: {"Excellent": 0, "Good": 1, "Mediocre": 2, "Poor": 3}[o.roof_condition or "Good"],
        )
        effective_cond = "Poor" if asbestos_obs else worst_cond.roof_condition
        note_parts.append(f"Roof condition: {effective_cond}")
        if effective_cond in ("Mediocre", "Poor") and not asbestos_obs:
            defect_txt = f" ({', '.join(all_defects)})" if all_defects else ""
            flags.append(
                Flag(
                    level="high" if effective_cond == "Poor" else "medium",
                    text=f"Roof condition rated {effective_cond}{defect_txt} in {worst_cond.file}. Inspect before mounting.",
                    item_ids=building_note_ids,
                    evidence=_photo_ev([worst_cond]),
                )
            )

    if all_obstacles:
        note_parts.append(f"Roof obstacles/shading: {', '.join(all_obstacles)}")
        if any("tree" in ob.lower() or "shad" in ob.lower() for ob in all_obstacles):
            shading_obs = [o for o in roof_obs if any("tree" in ob.lower() or "shad" in ob.lower() for ob in o.obstacles)]
            flags.append(
                Flag(
                    level="medium",
                    text=f"Significant roof shading/obstacles detected: {', '.join(all_obstacles)}.",
                    item_ids=building_note_ids,
                    evidence=_photo_ev(shading_obs),
                )
            )

    heritage_obs = [o for o in roof_obs if o.heritage_building_suspected]
    if heritage_obs:
        flags.append(
            Flag(
                level="medium",
                text="Historic half-timbered building detected — verify listed/heritage protection status.",
                item_ids=[it.id for it in _by_title(ctx.checklist_items, "Is the building listed (heritage protection)?")],
                evidence=_photo_ev(heritage_obs),
            )
        )

    if note_parts or asbestos_obs:
        if asbestos_obs:
            note_parts.append("SAFETY ALERT: Possible corrugated asbestos roof detected")
        combined = "; ".join(note_parts)
        for it in building_note_items:
            items.append(
                ItemResult(
                    item_id=it.id,
                    value=combined,
                    status="filled",
                    confidence=0.8,
                    evidence=_photo_ev(roof_obs),
                    note="Synthesized from Roof Tile, Mossiness, Condition, and Obstacle inspection.",
                    source_agent="roof",
                )
            )

    return AgentOutput(items=items, flags=flags)


@observe(name="roof")
def run(ctx: VisitContext) -> AgentOutput:
    photos = [Path(p) for p in ctx.photos]
    if ctx.photo_labels:
        known = {l.file for l in ctx.photo_labels}
        roof_known = {l.file for l in ctx.photo_labels if l.category in ROOF_CATEGORIES}
        # Only filter out photos that photo_sorter explicitly labelled as non-roof
        photos = [p for p in photos if p.name not in known or p.name in roof_known]

    obs = observe_all(photos)
    existing_label_files = {l.file for l in ctx.photo_labels}
    for lbl in _labels(obs):
        if lbl.file not in existing_label_files:
            ctx.photo_labels.append(lbl)
    return decide(ctx, obs)
