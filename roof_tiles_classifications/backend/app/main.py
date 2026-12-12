"""FastAPI application exposing the Roof Tile Detection PoC endpoints."""

from __future__ import annotations

from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles

from .config import SAMPLE_PHOTOS_DIR, settings
from .pipeline import analyze_roof_tiles, apply_user_decisions
from .presets import DEMO_PRESETS, DemoPreset, get_preset_by_id
from .schemas import (
    ConfirmDecisionsRequest,
    ConfirmDecisionsResponse,
    RoofTileAnalysisResponse,
)

app = FastAPI(
    title="Reonic Roof Tile Detection PoC",
    version="0.1.0",
    description=(
        "3-stage OpenAI Vision + Text pipeline for Duolingo-style interactive roof tile, "
        "mossiness, roof condition, and asbestos detection."
    ),
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

if SAMPLE_PHOTOS_DIR.exists():
    app.mount(
        "/samples/photos",
        StaticFiles(directory=str(SAMPLE_PHOTOS_DIR)),
        name="sample_photos",
    )


@app.get("/api/health")
async def health() -> dict[str, object]:
    api_key_configured = bool(
        settings.openai_api_key
        and settings.openai_api_key != "your-openai-api-key-here"
    )
    return {
        "status": "ok",
        "api_key_configured": api_key_configured,
        "vision_model": settings.openai_vision_model,
        "text_model": settings.openai_text_model,
        "confidence_threshold": settings.confidence_threshold,
    }


@app.get("/api/roof-tile/presets", response_model=list[DemoPreset])
async def list_presets() -> list[DemoPreset]:
    return DEMO_PRESETS


@app.post("/api/roof-tile/analyze", response_model=RoofTileAnalysisResponse)
async def analyze_endpoint(
    photo: UploadFile | None = File(default=None),
    transcript: str | None = Form(default=None),
    preset_id: str | None = Form(default=None),
) -> RoofTileAnalysisResponse:
    """
    Runs the 3-stage live OpenAI Roof Tile Detection pipeline.
    Accepts an uploaded photo, an optional transcript excerpt, and/or a preset_id.
    """
    image_bytes: bytes | None = None
    photo_filename: str | None = None
    final_transcript: str | None = transcript

    if preset_id:
        preset = get_preset_by_id(preset_id)
        if preset is None:
            raise HTTPException(status_code=404, detail=f"Unknown preset_id: {preset_id}")
        if preset.photo_filename and photo is None:
            sample_path = SAMPLE_PHOTOS_DIR / preset.photo_filename
            if not sample_path.exists():
                raise HTTPException(
                    status_code=500, detail=f"Sample photo missing: {preset.photo_filename}"
                )
            image_bytes = sample_path.read_bytes()
            photo_filename = preset.photo_filename
        if final_transcript is None and preset.transcript:
            final_transcript = preset.transcript

    if photo is not None:
        image_bytes = await photo.read()
        photo_filename = photo.filename or "uploaded_roof_photo.jpg"

    if image_bytes is None and (not final_transcript or not final_transcript.strip()):
        raise HTTPException(
            status_code=400,
            detail="Please provide a roof photo, a transcript excerpt, or a preset_id.",
        )

    try:
        return await analyze_roof_tiles(
            image_bytes=image_bytes,
            photo_filename=photo_filename,
            transcript=final_transcript,
        )
    except RuntimeError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Pipeline execution error: {exc}") from exc


@app.post("/api/roof-tile/confirm", response_model=ConfirmDecisionsResponse)
async def confirm_endpoint(
    payload: ConfirmDecisionsRequest,
) -> ConfirmDecisionsResponse:
    """
    Applies the consultant's interactive decisions (Confirm / Override / Skip / Can't tell)
    and returns the finalized Reonic shared-contract checklist items & planner flags.
    """
    try:
        return apply_user_decisions(payload.analysis, payload.decisions)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
