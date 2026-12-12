"""HTTP API for guided capture (the UI is owned by a teammate; this is the contract).

Run:  uvicorn copilot.guided.api:app --reload      (docs at http://127.0.0.1:8000/docs)
Or mount the router in a bigger app:  app.include_router(router)

Paths sit under /api like the shared project API (docs/DEMO_WORKFLOW_SPEC.md §4). Every photo / answer / skip
response carries batch_delta {batch_id, affected_item_ids, new_flags, rejected_photos, new_conflicts,
finish_readiness}, the same shape as POST /api/projects/{id}/ingest, so the Activity Toast works for both modes.
Items carry review_state (ai_estimate = yellow, confirmed_by_user = green) and the 0.70 confidence gate applies.

  GET  /api/guided/parts                                   -> ["electrical", ...]
  POST /api/guided/sessions            {"part": "electrical"}                 -> state
  GET  /api/guided/sessions/{id}                                              -> state (current step, progress, steps)
  POST /api/guided/sessions/{id}/photos  multipart: file, step_id?, force?   -> Feedback
  POST /api/guided/sessions/{id}/answers {"step_id": ..., "value": ...}       -> {conflicts, next_step}
  POST /api/guided/sessions/{id}/skip    {"step_id"?: ..., "reason"?: ...}    -> {next_step}
  POST /api/guided/sessions/{id}/reopen  {"step_id": ...}                     -> state
  GET  /api/guided/sessions/{id}/summary                                      -> items, flags, open_items, photos
  POST /api/guided/sessions/{id}/confirm                                      -> summary, session locked
Sessions live in memory (hackathon scope). Uploads are stored in out/guided/<session_id>/.
"""
from __future__ import annotations

from pathlib import Path
from typing import Any, Optional

from fastapi import APIRouter, FastAPI, File, Form, HTTPException, UploadFile
from pydantic import BaseModel

from copilot.guided.session import DEFAULT_CHECKLIST, Feedback, GuidedSession, SessionLocked
from copilot.guided.spec import list_parts

UPLOAD_DIR = Path("out/guided")
SESSIONS: dict[str, GuidedSession] = {}
router = APIRouter(prefix="/api/guided", tags=["guided capture"])


class NewSession(BaseModel):
    part: str = "electrical"
    project_id: Optional[str] = None     # link to the unified project store once it exists
    checklist_path: str = DEFAULT_CHECKLIST


class Answer(BaseModel):
    step_id: str
    value: Any


class Skip(BaseModel):
    step_id: Optional[str] = None
    reason: Optional[str] = None


class Reopen(BaseModel):
    step_id: str


def _get(sid: str) -> GuidedSession:
    if sid not in SESSIONS:
        raise HTTPException(404, f"no session {sid}")
    return SESSIONS[sid]


def _guard(fn, *a, **kw):
    try:
        return fn(*a, **kw)
    except SessionLocked as e:
        raise HTTPException(409, str(e))
    except (ValueError, KeyError) as e:
        raise HTTPException(422, str(e))


@router.get("/parts")
def parts() -> list[str]:
    return list_parts()


@router.post("/sessions")
def create(body: NewSession) -> dict:
    if body.part not in list_parts():
        raise HTTPException(404, f"unknown part {body.part}; have {list_parts()}")
    s = GuidedSession(body.part, checklist_path=body.checklist_path)
    s.project_id = body.project_id
    SESSIONS[s.id] = s
    return s.state()


@router.get("/sessions/{sid}")
def state(sid: str) -> dict:
    return _get(sid).state()


@router.post("/sessions/{sid}/photos")
async def photo(sid: str, file: UploadFile = File(...), step_id: Optional[str] = Form(None),
                force: bool = Form(False)) -> Feedback:
    s = _get(sid)
    folder = UPLOAD_DIR / sid
    folder.mkdir(parents=True, exist_ok=True)
    name = Path(file.filename or "photo.jpg").name  # keep the original name: vision cache / golden labels key on it
    dest = folder / name
    dest.write_bytes(await file.read())
    return _guard(s.submit_photo, dest, step_id=step_id or None, force=force)


@router.post("/sessions/{sid}/answers")
def answer(sid: str, body: Answer) -> dict:
    return _guard(_get(sid).answer, body.step_id, body.value)


@router.post("/sessions/{sid}/skip")
def skip(sid: str, body: Skip) -> dict:
    return _guard(_get(sid).skip, body.step_id, body.reason)


@router.post("/sessions/{sid}/reopen")
def reopen(sid: str, body: Reopen) -> dict:
    return _guard(_get(sid).reopen, body.step_id)


@router.get("/sessions/{sid}/summary")
def summary(sid: str) -> dict:
    return _get(sid).summary()


@router.post("/sessions/{sid}/confirm")
def confirm(sid: str) -> dict:
    return _guard(_get(sid).confirm)


app = FastAPI(title="Site Visit Copilot - guided capture")
app.include_router(router)
