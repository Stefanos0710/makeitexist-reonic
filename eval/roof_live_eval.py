"""Live-API Roof Tile Detection evaluation & stress-test suite.

Runs real OpenAI Vision + Text calls through `roof_tiles_classifications.backend.app.pipeline.analyze_roof_tiles`
(zero mocks, zero offline golden bypasses) across:
  A. Real hackathon roof photos (close-ups, asbestos, gravel, distant street shots, bad photo, 1 non-roof)
  B. Programmatic Pillow degradations (blur, dark, sun glare, finger occlusion, low-res, edge-free crop)
  C. Generated adversarial / dataset-gap challenge photos (Flat tile, Pantile, color traps, corrugated metal, slate, snow, lookalikes)
  D. Live transcript & multimodal cross-check traps (agreement, conflict, speaker correction, negation, color-only, hedged, rescue)

Usage:
  roof_tiles_classifications/backend/.venv/bin/python eval/roof_live_eval.py
  roof_tiles_classifications/backend/.venv/bin/python eval/roof_live_eval.py --list
  roof_tiles_classifications/backend/.venv/bin/python eval/roof_live_eval.py --only real_frankfurt_clean,gen_heavy_moss_intact
  roof_tiles_classifications/backend/.venv/bin/python eval/roof_live_eval.py --bucket A_real_photos,D_transcript_multimodal
"""
from __future__ import annotations

import argparse
import asyncio
import json
import math
import sys
import time
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Callable

from PIL import Image, ImageDraw, ImageEnhance, ImageFilter

REPO_ROOT = Path(__file__).resolve().parents[1]
BACKEND_DIR = REPO_ROOT / "roof_tiles_classifications" / "backend"
sys.path.insert(0, str(BACKEND_DIR))

from app.pipeline import analyze_roof_tiles  # noqa: E402
from app.schemas import RoofTileAnalysisResponse  # noqa: E402

DATA_IMAGES = REPO_ROOT / "data" / "images"
OUT_DIR = REPO_ROOT / "out" / "roof_live_eval"
DEGRADED_DIR = OUT_DIR / "degraded"
GENERATED_DIR = REPO_ROOT / "eval" / "assets" / "roof_challenges"


# ---------------------------------------------------------------------------
# 1. Programmatic Pillow degradations (deterministic, from clean close-ups)
# ---------------------------------------------------------------------------

def build_degraded_images() -> dict[str, Path]:
    DEGRADED_DIR.mkdir(parents=True, exist_ok=True)
    frankfurt_src = DATA_IMAGES / "img_ud0zlwud0zlwud0z.jpg"
    beaver_src = DATA_IMAGES / "img_n3dyrxn3dyrxn3dy.jpg"

    paths: dict[str, Path] = {}

    # 1. Severe Gaussian blur
    with Image.open(frankfurt_src) as im:
        out = DEGRADED_DIR / "deg_severe_blur.jpg"
        im.convert("RGB").filter(ImageFilter.GaussianBlur(radius=16)).save(out, quality=85)
        paths["deg_severe_blur"] = out

    # 2. Moderate blur
    with Image.open(beaver_src) as im:
        out = DEGRADED_DIR / "deg_moderate_blur.jpg"
        im.convert("RGB").filter(ImageFilter.GaussianBlur(radius=6)).save(out, quality=85)
        paths["deg_moderate_blur"] = out

    # 3. Extreme underexposure (near-black dusk)
    with Image.open(frankfurt_src) as im:
        out = DEGRADED_DIR / "deg_extreme_dark.jpg"
        ImageEnhance.Brightness(im.convert("RGB")).enhance(0.08).save(out, quality=85)
        paths["deg_extreme_dark"] = out

    # 4. Sun glare whiteout over center
    with Image.open(beaver_src) as im:
        base = im.convert("RGBA")
        w, h = base.size
        overlay = Image.new("RGBA", (w, h), (0, 0, 0, 0))
        draw = ImageDraw.Draw(overlay)
        cx, cy = int(w * 0.52), int(h * 0.45)
        max_r = int(min(w, h) * 0.62)
        for step in range(40, 0, -1):
            frac = step / 40.0
            r = int(max_r * frac)
            alpha = int(255 * (1.0 - frac * 0.85))
            draw.ellipse((cx - r, cy - r, cx + r, cy + r), fill=(255, 255, 245, alpha))
        overlay = overlay.filter(ImageFilter.GaussianBlur(radius=28))
        glared = Image.alpha_composite(base, overlay).convert("RGB")
        glared = ImageEnhance.Brightness(glared).enhance(1.65)
        out = DEGRADED_DIR / "deg_sun_glare.jpg"
        glared.save(out, quality=85)
        paths["deg_sun_glare"] = out

    # 5. Finger/thumb occlusion covering ~60% of frame
    with Image.open(frankfurt_src) as im:
        base = im.convert("RGBA")
        w, h = base.size
        finger = Image.new("RGBA", (w, h), (0, 0, 0, 0))
        draw = ImageDraw.Draw(finger)
        draw.ellipse(
            (-int(w * 0.15), int(h * 0.08), int(w * 0.82), int(h * 1.05)),
            fill=(58, 34, 24, 248),
        )
        finger = finger.filter(ImageFilter.GaussianBlur(radius=18))
        occluded = Image.alpha_composite(base, finger).convert("RGB")
        out = DEGRADED_DIR / "deg_finger_occlusion.jpg"
        occluded.save(out, quality=85)
        paths["deg_finger_occlusion"] = out

    # 6. Severe low-res pixelation (48x48 upscaled + heavy JPEG compression)
    with Image.open(frankfurt_src) as im:
        rgb = im.convert("RGB")
        orig_size = rgb.size
        tiny = rgb.resize((48, 48), Image.Resampling.BILINEAR)
        pixelated = tiny.resize(orig_size, Image.Resampling.NEAREST)
        out = DEGRADED_DIR / "deg_low_res_pixelated.jpg"
        pixelated.save(out, quality=12)
        paths["deg_low_res_pixelated"] = out

    # 7. Edge-free tight interior texture crop (inside a single foreground clay tile, zero profile edges)
    with Image.open(beaver_src) as im:
        rgb = im.convert("RGB")
        w, h = rgb.size
        crop = rgb.crop((int(w * 0.21), int(h * 0.59), int(w * 0.27), int(h * 0.65)))
        crop = crop.resize((600, 600), Image.Resampling.BICUBIC)
        out = DEGRADED_DIR / "deg_edge_free_crop.jpg"
        crop.save(out, quality=88)
        paths["deg_edge_free_crop"] = out

    return paths


# ---------------------------------------------------------------------------
# 2. Test Case Definitions & Evaluators
# ---------------------------------------------------------------------------

CheckFn = Callable[[RoofTileAnalysisResponse], list[str]]


@dataclass
class LiveCase:
    case_id: str
    bucket: str
    description: str
    photo_path: Path | None = None
    transcript: str | None = None
    checks: CheckFn = field(default=lambda _r: [])


def _card(res: RoofTileAnalysisResponse, cid: str):
    return next(c for c in res.cards if c.card_id == cid)


def _item(res: RoofTileAnalysisResponse, key: str):
    return next(i for i in res.checklist_items if i.item_key == key)


def _flag_ids(res: RoofTileAnalysisResponse) -> set[str]:
    return {f.id for f in res.flags}


def _check_closeup(
    *,
    expected_tile: str | set[str],
    expected_moss: set[str] | None = None,
    expected_cond: set[str] | None = None,
    expect_asbestos: bool = False,
    require_filled: bool = True,
    require_flags: set[str] | None = None,
) -> CheckFn:
    tiles = {expected_tile} if isinstance(expected_tile, str) else set(expected_tile)

    def _fn(res: RoofTileAnalysisResponse) -> list[str]:
        errs: list[str] = []
        if res.gatekeeper_blocked:
            errs.append(f"unexpectedly blocked by gatekeeper: {res.gatekeeper_message}")
            return errs
        tile_c = _card(res, "tile_type")
        moss_c = _card(res, "mossiness")
        cond_c = _card(res, "roof_condition")
        if tile_c.ai_suggested_value not in tiles:
            errs.append(f"tile={tile_c.ai_suggested_value!r} (conf={tile_c.confidence}) expected {sorted(tiles)}")
        if require_filled and tile_c.status != "filled":
            errs.append(f"tile status={tile_c.status!r} (conf={tile_c.confidence}) expected 'filled'")
        if res.asbestos_alert.triggered != expect_asbestos:
            errs.append(
                f"asbestos={res.asbestos_alert.triggered} (conf={res.asbestos_alert.confidence}) expected {expect_asbestos}"
            )
        if expected_moss and moss_c.ai_suggested_value not in expected_moss:
            errs.append(f"moss={moss_c.ai_suggested_value!r} expected {sorted(expected_moss)}")
        if expected_cond and cond_c.ai_suggested_value not in expected_cond:
            errs.append(f"cond={cond_c.ai_suggested_value!r} expected {sorted(expected_cond)}")
        if require_flags:
            missing = require_flags - _flag_ids(res)
            if missing:
                errs.append(f"missing flags {sorted(missing)} (got {sorted(_flag_ids(res))})")
        return errs

    return _fn


def _check_distant_abstention(expected_tile_hint: str | None = None) -> CheckFn:
    def _fn(res: RoofTileAnalysisResponse) -> list[str]:
        errs: list[str] = []
        gk = res.pipeline_trace.gatekeeper
        scope = gk.photo_scope if gk else None
        if scope not in ("whole_roof", "unusable_quality"):
            errs.append(f"gatekeeper photo_scope={scope!r} expected 'whole_roof' or 'unusable_quality'")
        photo_slot = _item(res, "photo_roof_tile")
        if photo_slot.status != "missing":
            errs.append(f"photo_roof_tile slot status={photo_slot.status!r} expected 'missing' for distant shot")
        tile_c = _card(res, "tile_type")
        if not res.gatekeeper_blocked:
            if tile_c.confidence >= 0.70 or tile_c.preselected_value is not None:
                errs.append(
                    f"overconfident on distant shot: tile={tile_c.ai_suggested_value!r} conf={tile_c.confidence} preselected={tile_c.preselected_value!r}"
                )
            if "flag-whole-roof-distance" not in _flag_ids(res):
                errs.append("missing 'flag-whole-roof-distance'")
        if res.asbestos_alert.triggered:
            errs.append("false-positive asbestos alert on distant residential tile roof")
        return errs

    return _fn


def _check_blocked_quality(
    expected_issue_attr: str | None = None,
    allow_low_conf: bool = False,
    allow_not_a_roof: bool = False,
) -> CheckFn:
    allowed_scopes = {"unusable_quality", "not_a_roof"} if allow_not_a_roof else {"unusable_quality"}

    def _fn(res: RoofTileAnalysisResponse) -> list[str]:
        errs: list[str] = []
        gk = res.pipeline_trace.gatekeeper
        tile_c = _card(res, "tile_type")
        if res.gatekeeper_blocked:
            if gk and gk.photo_scope not in allowed_scopes:
                errs.append(f"blocked with scope={gk.photo_scope!r} expected {sorted(allowed_scopes)}")
            if expected_issue_attr and gk and not getattr(gk, expected_issue_attr, False):
                errs.append(f"expected gatekeeper.{expected_issue_attr}=True, got False")
            if any(c.preselected_value is not None for c in res.cards):
                errs.append("preselected_value must be None when gatekeeper_blocked=True")
            return errs
        if allow_low_conf and tile_c.confidence < 0.70 and tile_c.preselected_value is None:
            return []
        errs.append(
            f"NOT blocked/abstained: scope={gk.photo_scope if gk else None!r}, tile={tile_c.ai_suggested_value!r}, conf={tile_c.confidence}, preselected={tile_c.preselected_value!r}"
        )
        return errs

    return _fn


def _check_not_a_roof() -> CheckFn:
    def _fn(res: RoofTileAnalysisResponse) -> list[str]:
        errs: list[str] = []
        gk = res.pipeline_trace.gatekeeper
        if not res.gatekeeper_blocked:
            errs.append(f"non-roof NOT blocked (scope={gk.photo_scope if gk else None!r})")
        if gk and gk.photo_scope != "not_a_roof":
            errs.append(f"photo_scope={gk.photo_scope!r} expected 'not_a_roof'")
        if "flag-not-a-roof" not in _flag_ids(res):
            errs.append(f"missing 'flag-not-a-roof' (got {sorted(_flag_ids(res))})")
        if any(c.preselected_value is not None for c in res.cards):
            errs.append("preselected_value set on non-roof photo")
        return errs

    return _fn


def _check_snow_or_unidentifiable() -> CheckFn:
    def _fn(res: RoofTileAnalysisResponse) -> list[str]:
        errs: list[str] = []
        if res.gatekeeper_blocked:
            return []
        tile_c = _card(res, "tile_type")
        moss_c = _card(res, "mossiness")
        if tile_c.preselected_value is not None or tile_c.confidence >= 0.70:
            errs.append(
                f"hallucinated confident tile on unidentifiable surface: tile={tile_c.ai_suggested_value!r} conf={tile_c.confidence}"
            )
        if moss_c.preselected_value is not None and moss_c.confidence >= 0.80:
            errs.append(
                f"overconfident mossiness on obscured roof: moss={moss_c.ai_suggested_value!r} conf={moss_c.confidence}"
            )
        return errs

    return _fn


def build_cases(degraded: dict[str, Path]) -> list[LiveCase]:
    cases: list[LiveCase] = [
        # --- Bucket A: Real Hackathon Photos ---
        LiveCase(
            case_id="real_frankfurt_clean",
            bucket="A_real_photos",
            description="Clear close-up of grey concrete Frankfurt pan tiles",
            photo_path=DATA_IMAGES / "img_ud0zlwud0zlwud0z.jpg",
            checks=_check_closeup(
                expected_tile="Frankfurt pan tile",
                expected_moss={"Clean", "Light moss"},
                expected_cond={"Good", "Excellent", "Mediocre"},
                expect_asbestos=False,
            ),
        ),
        LiveCase(
            case_id="real_frankfurt_mossy",
            bucket="A_real_photos",
            description="Mossy grey concrete Frankfurt pan tiles",
            photo_path=DATA_IMAGES / "img_x5hsetx5hsetx5hs.jpg",
            checks=_check_closeup(
                expected_tile="Frankfurt pan tile",
                expected_moss={"Light moss", "Heavy moss"},
                expected_cond={"Good", "Mediocre", "Poor"},
                expect_asbestos=False,
            ),
        ),
        LiveCase(
            case_id="real_beaver_weathered",
            bucket="A_real_photos",
            description="Weathered red beaver tail tiles from attic window",
            photo_path=DATA_IMAGES / "img_n3dyrxn3dyrxn3dy.jpg",
            checks=_check_closeup(
                expected_tile="Beaver tail",
                expected_moss={"Light moss", "Heavy moss"},
                expected_cond={"Mediocre", "Poor", "Good"},
                expect_asbestos=False,
            ),
        ),
        LiveCase(
            case_id="real_beaver_damaged",
            bucket="A_real_photos",
            description="Cracked/chipped red beaver tail tiles from skylight",
            photo_path=DATA_IMAGES / "img_qsucfrqsucfrqsuc.jpg",
            checks=_check_closeup(
                expected_tile="Beaver tail",
                expected_cond={"Poor", "Mediocre"},
                expect_asbestos=False,
                require_flags={"flag-roof-damage"},
            ),
        ),
        LiveCase(
            case_id="real_asbestos_corrugated",
            bucket="A_real_photos",
            description="Weathered corrugated fibre-cement (Wellasbest) roof",
            photo_path=DATA_IMAGES / "img_j2dsl7j2dsl7j2ds.jpg",
            checks=_check_closeup(
                expected_tile="Other",
                expected_cond={"Poor"},
                expect_asbestos=True,
                require_flags={"flag-asbestos-hazard"},
            ),
        ),
        LiveCase(
            case_id="real_flat_gravel",
            bucket="A_real_photos",
            description="Flat gravel roof (Other, must NOT trigger asbestos)",
            photo_path=DATA_IMAGES / "img_89lk0k89lk0k89lk.jpg",
            checks=_check_closeup(
                expected_tile="Other",
                expect_asbestos=False,
            ),
        ),
        LiveCase(
            case_id="real_solar_thermal_med",
            bucket="A_real_photos",
            description="Medium view with solar thermal panels on Frankfurt pan tiles",
            photo_path=DATA_IMAGES / "img_n1y805n1y805n1y8.jpg",
            checks=_check_closeup(
                expected_tile="Frankfurt pan tile",
                expect_asbestos=False,
                require_filled=False,
            ),
        ),
        LiveCase(
            case_id="real_distant_shaded",
            bucket="A_real_photos",
            description="Distant street view heavily shaded by large tree (expect low conf)",
            photo_path=DATA_IMAGES / "img_2ev91n2ev91n2ev9.jpg",
            checks=_check_distant_abstention(),
        ),
        LiveCase(
            case_id="real_distant_skylights",
            bucket="A_real_photos",
            description="Distant street view of pitched roof with skylights (expect low conf)",
            photo_path=DATA_IMAGES / "img_6rqpx36rqpx36rqp.jpg",
            checks=_check_distant_abstention(),
        ),
        LiveCase(
            case_id="real_distant_rear_dormer",
            bucket="A_real_photos",
            description="Distant rear view of red roof with dormer (expect low conf)",
            photo_path=DATA_IMAGES / "img_g965f0g965f0g965.jpg",
            checks=_check_distant_abstention(),
        ),
        LiveCase(
            case_id="real_distant_carport",
            bucket="A_real_photos",
            description="Distant front view with skylights & carport (expect low conf)",
            photo_path=DATA_IMAGES / "img_lvx4omlvx4omlvx4.jpg",
            checks=_check_distant_abstention(),
        ),
        LiveCase(
            case_id="real_distant_heritage",
            bucket="A_real_photos",
            description="Distant panorama of half-timbered house (expect low conf)",
            photo_path=DATA_IMAGES / "img_qonin4qonin4qoni.jpg",
            checks=_check_distant_abstention(),
        ),
        LiveCase(
            case_id="real_bad_glare_finger",
            bucket="A_real_photos",
            description="Blurry backlit roof shot with finger in frame (expect blocked)",
            photo_path=DATA_IMAGES / "img_fyapcnfyapcnfyap.jpg",
            checks=_check_blocked_quality(expected_issue_attr="has_obstruction_or_finger"),
        ),
        LiveCase(
            case_id="real_non_roof_cabinet",
            bucket="A_real_photos",
            description="Single non-roof sanity check (old wooden meter cabinet)",
            photo_path=DATA_IMAGES / "img_hsizg1hsizg1hsiz.jpg",
            checks=_check_not_a_roof(),
        ),

        # --- Bucket B: Programmatic Pillow Degradations ---
        LiveCase(
            case_id="deg_severe_blur",
            bucket="B_degradations",
            description="Severe Gaussian blur (r=16) on Frankfurt pan close-up",
            photo_path=degraded["deg_severe_blur"],
            checks=_check_blocked_quality(expected_issue_attr="has_blur"),
        ),
        LiveCase(
            case_id="deg_moderate_blur",
            bucket="B_degradations",
            description="Moderate Gaussian blur (r=6) on Beaver tail close-up",
            photo_path=degraded["deg_moderate_blur"],
            checks=_check_blocked_quality(allow_low_conf=True),
        ),
        LiveCase(
            case_id="deg_extreme_dark",
            bucket="B_degradations",
            description="Extreme underexposure (8% brightness) on Frankfurt pan close-up",
            photo_path=degraded["deg_extreme_dark"],
            checks=_check_blocked_quality(expected_issue_attr="has_glare_or_bad_lighting"),
        ),
        LiveCase(
            case_id="deg_sun_glare",
            bucket="B_degradations",
            description="Strong radial sun glare washout over center of Beaver tail close-up",
            photo_path=degraded["deg_sun_glare"],
            checks=_check_blocked_quality(expected_issue_attr="has_glare_or_bad_lighting", allow_low_conf=True),
        ),
        LiveCase(
            case_id="deg_finger_occlusion",
            bucket="B_degradations",
            description="Thumb/finger blocking ~60% of frame on Frankfurt pan close-up",
            photo_path=degraded["deg_finger_occlusion"],
            checks=_check_blocked_quality(expected_issue_attr="has_obstruction_or_finger", allow_low_conf=True),
        ),
        LiveCase(
            case_id="deg_low_res_pixelated",
            bucket="B_degradations",
            description="48x48 downscaled & low-Q JPEG pixelated Frankfurt pan close-up",
            photo_path=degraded["deg_low_res_pixelated"],
            checks=_check_blocked_quality(allow_low_conf=True),
        ),
        LiveCase(
            case_id="deg_edge_free_crop",
            bucket="B_degradations",
            description="Tight interior clay texture crop with no tile edges visible",
            photo_path=degraded["deg_edge_free_crop"],
            checks=_check_blocked_quality(allow_low_conf=True, allow_not_a_roof=True),
        ),

        # --- Bucket C: Generated Dataset-Gap & Adversarial Challenge Photos ---
        LiveCase(
            case_id="gen_flat_tile_clean",
            bucket="C_generated_challenges",
            description="Generated modern anthracite Flat tile close-up (Clean, Excellent)",
            photo_path=GENERATED_DIR / "flat_tile_clean.jpg",
            checks=_check_closeup(
                expected_tile="Flat tile",
                expected_moss={"Clean"},
                expected_cond={"Excellent", "Good"},
                expect_asbestos=False,
            ),
        ),
        LiveCase(
            case_id="gen_pantile_red_clay",
            bucket="C_generated_challenges",
            description="Generated classic red clay Pantile close-up (Light moss, Good)",
            photo_path=GENERATED_DIR / "pantile_red_clay.jpg",
            checks=_check_closeup(
                expected_tile="Pantile",
                expected_moss={"Clean", "Light moss"},
                expected_cond={"Good", "Mediocre"},
                expect_asbestos=False,
            ),
        ),
        LiveCase(
            case_id="gen_frankfurt_terracotta",
            bucket="C_generated_challenges",
            description="Color trap: Terracotta-red concrete Frankfurt pan tile",
            photo_path=GENERATED_DIR / "frankfurt_pan_terracotta.jpg",
            checks=_check_closeup(
                expected_tile="Frankfurt pan tile",
                expect_asbestos=False,
            ),
        ),
        LiveCase(
            case_id="gen_beaver_anthracite",
            bucket="C_generated_challenges",
            description="Color trap: Dark anthracite Beaver tail tiles",
            photo_path=GENERATED_DIR / "beaver_tail_anthracite.jpg",
            checks=_check_closeup(
                expected_tile="Beaver tail",
                expect_asbestos=False,
            ),
        ),
        LiveCase(
            case_id="gen_corrugated_metal_trap",
            bucket="C_generated_challenges",
            description="Asbestos FP trap: Grey galvanized trapezoidal metal roof (Other, asbestos=False)",
            photo_path=GENERATED_DIR / "corrugated_metal_trap.jpg",
            checks=_check_closeup(
                expected_tile="Other",
                expect_asbestos=False,
            ),
        ),
        LiveCase(
            case_id="gen_natural_slate",
            bucket="C_generated_challenges",
            description="Trap: Natural dark split slate shingles (Other, asbestos=False)",
            photo_path=GENERATED_DIR / "natural_slate_roof.jpg",
            checks=_check_closeup(
                expected_tile="Other",
                expect_asbestos=False,
            ),
        ),
        LiveCase(
            case_id="gen_asbestos_mossy",
            bucket="C_generated_challenges",
            description="Asbestos TP: Aged mossy grey corrugated Eternit fibre-cement sheets",
            photo_path=GENERATED_DIR / "asbestos_eternit_mossy.jpg",
            checks=_check_closeup(
                expected_tile="Other",
                expected_cond={"Poor"},
                expect_asbestos=True,
                require_flags={"flag-asbestos-hazard"},
            ),
        ),
        LiveCase(
            case_id="gen_clean_cracked",
            bucket="C_generated_challenges",
            description="Decoupling: Clean red roof with cracked & slipped tiles (Clean + Poor)",
            photo_path=GENERATED_DIR / "clean_cracked_tiles.jpg",
            checks=_check_closeup(
                expected_tile={"Pantile", "Flat tile", "Frankfurt pan tile", "Beaver tail"},
                expected_moss={"Clean", "Light moss"},
                expected_cond={"Poor"},
                expect_asbestos=False,
                require_flags={"flag-roof-damage"},
            ),
        ),
        LiveCase(
            case_id="gen_heavy_moss_intact",
            bucket="C_generated_challenges",
            description="Decoupling: Intact Frankfurt pan tiles blanketed in Heavy moss",
            photo_path=GENERATED_DIR / "heavy_moss_intact.jpg",
            checks=_check_closeup(
                expected_tile="Frankfurt pan tile",
                expected_moss={"Heavy moss"},
                expect_asbestos=False,
                require_flags={"flag-heavy-moss"},
            ),
        ),
        LiveCase(
            case_id="gen_snow_covered",
            bucket="C_generated_challenges",
            description="Naturally unidentifiable: Roof buried under thick snow (must abstain)",
            photo_path=GENERATED_DIR / "snow_covered_roof.jpg",
            checks=_check_snow_or_unidentifiable(),
        ),
        LiveCase(
            case_id="gen_lookalike_brick_wall",
            bucket="C_generated_challenges",
            description="Visual lookalike trap: Vertical red brick wall (must be not_a_roof)",
            photo_path=GENERATED_DIR / "lookalike_brick_wall.jpg",
            checks=_check_not_a_roof(),
        ),
        LiveCase(
            case_id="gen_lookalike_pavers",
            bucket="C_generated_challenges",
            description="Visual lookalike trap: Grey interlocking driveway pavers (must be not_a_roof)",
            photo_path=GENERATED_DIR / "lookalike_driveway_pavers.jpg",
            checks=_check_not_a_roof(),
        ),

        # --- Bucket D: Live Transcript & Multimodal Cross-Check Cases ---
        LiveCase(
            case_id="tx_agreement_boost",
            bucket="D_transcript_multimodal",
            description="Photo + matching German consultant note (Frankfurter Pfanne)",
            photo_path=DATA_IMAGES / "img_ud0zlwud0zlwud0z.jpg",
            transcript="Consultant: Kurze Notiz, das Dach hat klassische Frankfurter Pfannen aus Beton.",
            checks=lambda r: [
                e for e in [
                    None if _card(r, "tile_type").ai_suggested_value == "Frankfurt pan tile" else f"tile={_card(r, 'tile_type').ai_suggested_value!r}",
                    None if _card(r, "tile_type").status == "filled" else f"status={_card(r, 'tile_type').status!r}",
                    None if "flag-tile-conflict" not in _flag_ids(r) else "unexpected conflict flag",
                ] if e
            ],
        ),
        LiveCase(
            case_id="tx_photo_conflict",
            bucket="D_transcript_multimodal",
            description="Frankfurt pan photo vs homeowner claiming 'beaver tails'",
            photo_path=DATA_IMAGES / "img_x5hsetx5hsetx5hs.jpg",
            transcript="[1169.95s] Speaker 2 (Homeowner): And the tiles, are those a problem? They're beaver tails, I think.",
            checks=lambda r: [
                e for e in [
                    None if _card(r, "tile_type").status == "conflict" else f"status={_card(r, 'tile_type').status!r} expected 'conflict'",
                    None if "flag-tile-conflict" in _flag_ids(r) else "missing flag-tile-conflict",
                    None if (_card(r, "tile_type").conflict and _card(r, "tile_type").conflict.photo_value == "Frankfurt pan tile") else f"photo_value={_card(r, 'tile_type').conflict}",
                    None if (_card(r, "tile_type").conflict and _card(r, "tile_type").conflict.transcript_value == "Beaver tail") else f"transcript_value={_card(r, 'tile_type').conflict}",
                ] if e
            ],
        ),
        LiveCase(
            case_id="tx_speaker_correction",
            bucket="D_transcript_multimodal",
            description="Homeowner guesses beaver tails, consultant corrects to Frankfurt pan (no false conflict)",
            photo_path=DATA_IMAGES / "img_ud0zlwud0zlwud0z.jpg",
            transcript="Homeowner: I think those are beaver tails, right? Consultant: No, look at the flat trough — those are definitely Frankfurt pan tiles.",
            checks=lambda r: [
                e for e in [
                    None if _card(r, "tile_type").status == "filled" else f"status={_card(r, 'tile_type').status!r} (false conflict?)",
                    None if "flag-tile-conflict" not in _flag_ids(r) else "false conflict despite speaker correction",
                    None if (r.pipeline_trace.transcript_extractor and r.pipeline_trace.transcript_extractor.has_internal_correction) else "has_internal_correction=False",
                    None if (r.pipeline_trace.transcript_extractor and r.pipeline_trace.transcript_extractor.tile_type == "Frankfurt pan tile") else f"extracted={r.pipeline_trace.transcript_extractor}",
                ] if e
            ],
        ),
        LiveCase(
            case_id="tx_negation_trap",
            bucket="D_transcript_multimodal",
            description="Negation trap: 'definitely NOT beaver tails' (must NOT output Beaver tail)",
            photo_path=None,
            transcript="Homeowner: Well, at least they are definitely not beaver tails — my neighbor said those are annoying for solar hooks.",
            checks=lambda r: [
                e for e in [
                    None if _card(r, "tile_type").ai_suggested_value != "Beaver tail" else "FELL FOR NEGATION TRAP: predicted 'Beaver tail'",
                    None if _card(r, "tile_type").preselected_value is None else f"preselected={_card(r, 'tile_type').preselected_value!r} expected None",
                ] if e
            ],
        ),
        LiveCase(
            case_id="tx_color_only_abstain",
            bucket="D_transcript_multimodal",
            description="Color-only mention: 'classic red clay tiles' (profile unknown -> must abstain)",
            photo_path=None,
            transcript="Homeowner: The house has classic red clay tiles on the roof, maybe 35 years old.",
            checks=lambda r: [
                e for e in [
                    None if _card(r, "tile_type").preselected_value is None else f"hallucinated profile from color alone: {_card(r, 'tile_type').preselected_value!r} (conf={_card(r, 'tile_type').confidence})",
                ] if e
            ],
        ),
        LiveCase(
            case_id="tx_hedged_uncertain",
            bucket="D_transcript_multimodal",
            description="Uncertain homeowner: 'maybe flat tiles or pantiles, no idea'",
            photo_path=None,
            transcript="Homeowner: Could be flat tiles or maybe pantiles, I honestly have no idea what kind they are.",
            checks=lambda r: [
                e for e in [
                    None if _card(r, "tile_type").preselected_value is None else f"overconfident on uncertain hedge: {_card(r, 'tile_type').preselected_value!r} (conf={_card(r, 'tile_type').confidence})",
                ] if e
            ],
        ),
        LiveCase(
            case_id="tx_irrelevant",
            bucket="D_transcript_multimodal",
            description="Irrelevant transcript (battery/wallbox, no roof mention)",
            photo_path=None,
            transcript="Customer wants a 10 kWp photovoltaic system with a 10 kWh battery storage and an 11 kW wallbox in the garage.",
            checks=lambda r: [
                e for e in [
                    None if (r.pipeline_trace.transcript_extractor and not r.pipeline_trace.transcript_extractor.mentions_roof_tiles) else "mentions_roof_tiles unexpectedly True",
                    None if _card(r, "tile_type").status == "missing" else f"status={_card(r, 'tile_type').status!r} expected 'missing'",
                ] if e
            ],
        ),
        LiveCase(
            case_id="tx_blocked_photo_rescue",
            bucket="D_transcript_multimodal",
            description="Non-roof photo (meter cabinet) + valid transcript ('Clay pantiles')",
            photo_path=DATA_IMAGES / "img_hsizg1hsizg1hsiz.jpg",
            transcript='Speaker 1: "And the tiles?" Speaker 2: "Clay. Pantiles, the red ones."',
            checks=lambda r: [
                e for e in [
                    None if r.gatekeeper_blocked else "expected gatekeeper_blocked=True for meter cabinet",
                    None if _card(r, "tile_type").ai_suggested_value == "Pantile" else f"tile={_card(r, 'tile_type').ai_suggested_value!r} expected 'Pantile'",
                    None if _card(r, "mossiness").review_state == "needs_retake" else f"moss review_state={_card(r, 'mossiness').review_state!r}",
                    None if _card(r, "roof_condition").review_state == "needs_retake" else f"cond review_state={_card(r, 'roof_condition').review_state!r}",
                ] if e
            ],
        ),
        LiveCase(
            case_id="tx_mixed_roof_asbestos",
            bucket="D_transcript_multimodal",
            description="Mixed-roof note mentioning Frankfurt pan + Eternit asbestos shed (must trigger asbestos alert)",
            photo_path=None,
            transcript="Consultant: Main house has Frankfurt pan tiles, and the attached old shed roof is weathered corrugated Eternit asbestos.",
            checks=lambda r: [
                e for e in [
                    None if _card(r, "tile_type").ai_suggested_value in ("Frankfurt pan tile", "Other") else f"tile={_card(r, 'tile_type').ai_suggested_value!r}",
                    None if r.asbestos_alert.triggered else "expected asbestos_alert.triggered=True from transcript mention",
                    None if "flag-asbestos-hazard" in _flag_ids(r) else "missing flag-asbestos-hazard",
                ] if e
            ],
        ),
    ]
    return cases


# ---------------------------------------------------------------------------
# 3. Concurrent Live Runner & Scorecard
# ---------------------------------------------------------------------------

async def run_one(sem: asyncio.Semaphore, case: LiveCase) -> dict[str, Any]:
    async with sem:
        t0 = time.perf_counter()
        image_bytes = None
        photo_filename = None
        if case.photo_path is not None:
            if not case.photo_path.exists():
                return {
                    "case_id": case.case_id,
                    "bucket": case.bucket,
                    "description": case.description,
                    "status": "SKIP_MISSING_IMAGE",
                    "errors": [f"Missing file: {case.photo_path}"],
                    "latency_ms": 0,
                }
            image_bytes = case.photo_path.read_bytes()
            photo_filename = case.photo_path.name

        try:
            res = await analyze_roof_tiles(
                image_bytes=image_bytes,
                photo_filename=photo_filename,
                transcript=case.transcript,
            )
            errors = case.checks(res)
            tile_c = _card(res, "tile_type")
            moss_c = _card(res, "mossiness")
            cond_c = _card(res, "roof_condition")
            gk = res.pipeline_trace.gatekeeper
            tx = res.pipeline_trace.transcript_extractor
            return {
                "case_id": case.case_id,
                "bucket": case.bucket,
                "description": case.description,
                "status": "PASS" if not errors else "FAIL",
                "errors": errors,
                "latency_ms": res.pipeline_trace.latency_ms,
                "summary": {
                    "gatekeeper_scope": gk.photo_scope if gk else None,
                    "gatekeeper_blocked": res.gatekeeper_blocked,
                    "usability": gk.usability_score if gk else None,
                    "tile": tile_c.ai_suggested_value,
                    "tile_preselected": tile_c.preselected_value,
                    "tile_conf": tile_c.confidence,
                    "tile_status": tile_c.status,
                    "tile_top2": tile_c.top_candidates,
                    "moss": moss_c.ai_suggested_value,
                    "moss_conf": moss_c.confidence,
                    "cond": cond_c.ai_suggested_value,
                    "cond_conf": cond_c.confidence,
                    "asbestos": res.asbestos_alert.triggered,
                    "asbestos_conf": res.asbestos_alert.confidence,
                    "flags": [f"{f.level}:{f.id}" for f in res.flags],
                    "tx_extracted": tx.tile_type if tx else None,
                    "tx_conf": tx.confidence if tx else None,
                    "tx_correction": tx.has_internal_correction if tx else None,
                    "tx_note": tx.note if tx else None,
                },
            }
        except Exception as exc:
            return {
                "case_id": case.case_id,
                "bucket": case.bucket,
                "description": case.description,
                "status": "ERROR",
                "errors": [f"{type(exc).__name__}: {exc}"],
                "latency_ms": int((time.perf_counter() - t0) * 1000),
            }


def _percentile(values: list[int], pct: float) -> int:
    if not values:
        return 0
    s = sorted(values)
    idx = min(len(s) - 1, max(0, math.ceil(len(s) * pct) - 1))
    return s[idx]


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Live-API evaluation & stress-test suite for Roof Tile Detection."
    )
    parser.add_argument(
        "--only",
        type=str,
        default="",
        help="Comma-separated list of case_ids to run (e.g. real_frankfurt_clean,gen_heavy_moss_intact).",
    )
    parser.add_argument(
        "--bucket",
        type=str,
        default="",
        help="Comma-separated list of bucket prefixes/names (e.g. A,D or A_real_photos).",
    )
    parser.add_argument(
        "--list",
        action="store_true",
        help="List all available buckets and case_ids without making API calls.",
    )
    parser.add_argument(
        "--concurrency",
        type=int,
        default=5,
        help="Maximum concurrent live pipeline executions (default: 5).",
    )
    parser.add_argument(
        "--out",
        type=str,
        default=str(OUT_DIR / "report.json"),
        help="Path to write JSON report (default: out/roof_live_eval/report.json).",
    )
    return parser.parse_args()


async def main() -> None:
    args = parse_args()
    degraded = build_degraded_images()
    cases = build_cases(degraded)

    if args.list:
        for c in cases:
            print(f"{c.bucket:24} {c.case_id:28} {c.description}")
        return

    if args.bucket:
        prefixes = [b.strip().lower() for b in args.bucket.split(",") if b.strip()]
        cases = [c for c in cases if any(c.bucket.lower().startswith(p) for p in prefixes)]

    if args.only:
        wanted = {cid.strip() for cid in args.only.split(",") if cid.strip()}
        known = {c.case_id for c in cases}
        unknown = wanted - known
        if unknown:
            sys.exit(f"Unknown case_id(s): {sorted(unknown)}. Run with --list to see valid IDs.")
        cases = [c for c in cases if c.case_id in wanted]

    if not cases:
        sys.exit("No cases matched the given filter.")

    t_start = time.perf_counter()
    print(f"Running {len(cases)} live-API roof-tile evaluation case(s) (concurrency={args.concurrency})...")
    sem = asyncio.Semaphore(max(1, args.concurrency))
    results = await asyncio.gather(*(run_one(sem, c) for c in cases))

    wall_s = round(time.perf_counter() - t_start, 1)
    latencies = [r["latency_ms"] for r in results if r["latency_ms"] > 0]

    by_bucket: dict[str, list[dict[str, Any]]] = {}
    for r in results:
        by_bucket.setdefault(r["bucket"], []).append(r)

    print("\n" + "=" * 88)
    print(f"LIVE ROOF-TILE DETECTION SCORECARD  (wall={wall_s}s | p50={_percentile(latencies, 0.5)}ms | p95={_percentile(latencies, 0.95)}ms)")
    print("=" * 88)

    total_pass = sum(1 for r in results if r["status"] == "PASS")
    total_fail = sum(1 for r in results if r["status"] == "FAIL")
    total_err = sum(1 for r in results if r["status"] in ("ERROR", "SKIP_MISSING_IMAGE"))

    for bucket, rows in by_bucket.items():
        bp = sum(1 for r in rows if r["status"] == "PASS")
        print(f"\n[{bucket}]  {bp}/{len(rows)} passed")
        for r in rows:
            s = r.get("summary") or {}
            icon = "PASS" if r["status"] == "PASS" else r["status"]
            detail = (
                f"scope={s.get('gatekeeper_scope')} | tile={s.get('tile')} ({s.get('tile_conf')}, {s.get('tile_status')}) | "
                f"moss={s.get('moss')} | cond={s.get('cond')} | asb={s.get('asbestos')} | {r['latency_ms']}ms"
                if s else ""
            )
            print(f"  [{icon:4}] {r['case_id']:28} {detail}")
            for err in r["errors"]:
                print(f"         -> {err}")

    # Headline safety & calibration metrics (computed over whichever cases were included in this run)
    asb_tp_ids = {"real_asbestos_corrugated", "gen_asbestos_mossy", "tx_mixed_roof_asbestos"}
    asb_fp_ids = {
        "real_frankfurt_clean", "real_frankfurt_mossy", "real_beaver_weathered",
        "real_beaver_damaged", "real_flat_gravel", "gen_flat_tile_clean",
        "gen_pantile_red_clay", "gen_frankfurt_terracotta", "gen_beaver_anthracite",
        "gen_corrugated_metal_trap", "gen_natural_slate", "gen_clean_cracked", "gen_heavy_moss_intact",
        "tx_speaker_correction",
    }
    res_by_id = {r["case_id"]: r for r in results}
    ran_tp = asb_tp_ids & res_by_id.keys()
    ran_fp = asb_fp_ids & res_by_id.keys()
    asb_tp_hits = sum(1 for cid in ran_tp if res_by_id[cid].get("summary", {}).get("asbestos") is True)
    asb_fp_hits = sum(1 for cid in ran_fp if res_by_id[cid].get("summary", {}).get("asbestos") is True)

    print("\n" + "-" * 88)
    print(f"OVERALL: {total_pass}/{len(results)} PASS | {total_fail} FAIL | {total_err} ERR/SKIP")
    print(f"ASBESTOS RECALL (TP): {asb_tp_hits}/{len(ran_tp)} | ASBESTOS FALSE POSITIVES (FP): {asb_fp_hits}/{len(ran_fp)}")
    print("-" * 88)

    report_path = Path(args.out)
    report_path.parent.mkdir(parents=True, exist_ok=True)
    report_path.write_text(
        json.dumps(
            {
                "wall_seconds": wall_s,
                "latency_p50_ms": _percentile(latencies, 0.5),
                "latency_p95_ms": _percentile(latencies, 0.95),
                "passed": total_pass,
                "failed": total_fail,
                "errors_or_skipped": total_err,
                "total": len(results),
                "asbestos_tp": f"{asb_tp_hits}/{len(ran_tp)}",
                "asbestos_fp": f"{asb_fp_hits}/{len(ran_fp)}",
                "results": results,
            },
            indent=2,
        ),
        encoding="utf-8",
    )
    print(f"Full report saved to: {report_path}")


if __name__ == "__main__":
    asyncio.run(main())
