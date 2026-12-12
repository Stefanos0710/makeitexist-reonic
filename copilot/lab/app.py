"""Agent Lab backend. Runs the real orchestrator on photos from data/images (or uploads) and returns every
intermediate step: sorter labels, electrical vision observations (with boxes), facts, YAML rules that fired,
final items (after crosscheck + confidence gate) and flags. Local only (binds 127.0.0.1), single user.

Live mode uses the OpenAI key from .env (same caches as the eval scripts, so re-runs are free).
Offline mode uses the hand labels (LABELS.csv, electrical_golden.json, roof_golden.json): no key, no cost.
"""
from __future__ import annotations

import csv
import json
import os
import re
import threading
import time
import uuid
from contextlib import contextmanager
from pathlib import Path
from typing import Literal

from fastapi import FastAPI, File, HTTPException, UploadFile
from fastapi.responses import FileResponse, HTMLResponse
from pydantic import BaseModel

from copilot import orchestrator
from copilot.agents.base import VisitContext
from copilot.agents.electrical import agent as electrical
from copilot.agents.photo_sorter import agent as sorter
from copilot.checklist import flatten, load_checklist
from copilot.review import finish_readiness
from copilot.tracing import VISION_MODEL

IMAGES = Path("data/images")
SYNTHETIC = Path("eval/synthetic/photos")
UPLOADS = Path("out/lab/uploads")
CHECKLIST = "data/checklist.example.en.json"
OFFLINE_VARS = ("SORTER_OFFLINE", "ELECTRICAL_OFFLINE", "ROOF_OFFLINE", "VOICE_OFFLINE", "SITE_GEO_OFFLINE")
MINE = {"electrical", "photo_sorter", "heating"}
STATIC = Path(__file__).parent / "static"
SAFE = re.compile(r"^[\w.-]+\.(jpe?g|png)$", re.I)

app = FastAPI(title="Agent Lab")
_lock = threading.Lock()   # one run at a time: offline switches are env vars, wrappers are module patches


def _photo_path(name: str) -> Path:
    if not SAFE.match(name):
        raise HTTPException(400, f"bad file name {name!r}")
    for d in (IMAGES, SYNTHETIC, UPLOADS):
        if (d / name).is_file():
            return d / name
    raise HTTPException(404, f"no photo {name}")


@app.get("/", response_class=HTMLResponse)
def index():
    return (STATIC / "index.html").read_text()


@app.get("/img/{name}")
def img(name: str):
    return FileResponse(_photo_path(name))


@app.get("/api/photos")
def photos():
    labels = {}
    if sorter.LABELS.exists():
        labels = {r["file"]: r for r in csv.DictReader(sorter.LABELS.open())}
    out = []
    for p in sorted([*IMAGES.glob("*.jp*g"), *SYNTHETIC.glob("*.jp*g")]):
        r = labels.get(p.name, {})
        out.append({"file": p.name, "category": r.get("category") or "?", "description": r.get("description", ""),
                    "uploaded": False})
    for p in sorted(UPLOADS.glob("*")) if UPLOADS.exists() else []:
        out.append({"file": p.name, "category": "upload", "description": "your upload", "uploaded": True})
    return out


@app.get("/api/cases")
def cases():
    out = []
    for c in sorted(Path("eval/cases").glob("case_*")):
        txt = c / "photos.txt"
        if not txt.exists():
            continue
        files = [Path(l.strip()).name for l in txt.read_text().splitlines() if l.strip() and not l.startswith("#")]
        story = (c / "STORY.md").read_text().splitlines() if (c / "STORY.md").exists() else []
        out.append({"name": c.name, "photos": files, "story": " ".join(l for l in story[1:4] if l.strip())})
    return out


@app.get("/api/status")
def status():
    return {"live_available": bool(os.getenv("OPENAI_API_KEY")), "model": VISION_MODEL,
            "sorter_model": sorter.MODEL}


@app.post("/api/upload")
async def upload(file: UploadFile = File(...)):
    UPLOADS.mkdir(parents=True, exist_ok=True)
    ext = Path(file.filename or "x.jpg").suffix.lower()
    if ext not in (".jpg", ".jpeg", ".png"):
        raise HTTPException(400, "jpg or png only")
    name = f"upload_{uuid.uuid4().hex[:8]}{ext}"
    (UPLOADS / name).write_bytes(await file.read())
    return {"file": name}


class RunRequest(BaseModel):
    photos: list[str]
    mode: Literal["offline", "live"] = "offline"
    case: str | None = None


@contextmanager
def _mode(mode: str):
    old = {k: os.environ.get(k) for k in OFFLINE_VARS}
    for k in OFFLINE_VARS:
        if mode == "offline":
            os.environ[k] = "1"
        else:
            os.environ.pop(k, None)
    try:
        yield
    finally:
        for k, v in old.items():
            if v is None:
                os.environ.pop(k, None)
            else:
                os.environ[k] = v


@contextmanager
def _capture(trace: dict):
    """Wrap the pipeline steps to record what each one returned (and how long it took)."""
    patches = [(sorter, "sort_all", "sorter"), (sorter, "hot_water_facts", "hot_water"),
               (electrical, "observe_all", "vision"), (electrical, "aggregate", "facts")]
    saved = []
    for mod, name, key in patches:
        fn = getattr(mod, name)
        saved.append((mod, name, fn))

        def wrapped(*a, _fn=fn, _key=key, **kw):
            t = time.time()
            res = _fn(*a, **kw)
            trace[_key] = res
            trace.setdefault("seconds", {})[_key] = round(time.time() - t, 2)
            return res
        setattr(mod, name, wrapped)
    try:
        yield
    finally:
        for mod, name, fn in saved:
            setattr(mod, name, fn)


def _ev(e) -> dict:
    return {"type": e.type, "file": e.file, "segment": e.segment, "quote": e.quote, "region": e.region,
            "box": e.box, "source_agent": e.source_agent}


@app.post("/api/run")
def run(req: RunRequest):
    if not req.photos:
        raise HTTPException(400, "pick at least one photo")
    if req.mode == "live" and not os.getenv("OPENAI_API_KEY"):
        raise HTTPException(400, "no OPENAI_API_KEY in .env: use offline mode")
    paths = [_photo_path(p) for p in req.photos]
    transcript = None
    if req.case:
        if not re.fullmatch(r"case_[a-z0-9_]+", req.case):
            raise HTTPException(400, "Invalid test case")
        transcript_file = Path("eval/cases") / req.case / "transcript.json"
        if transcript_file.is_file():
            transcript = json.loads(transcript_file.read_text(encoding="utf-8"))
    items = flatten(load_checklist(CHECKLIST))
    by_id = {i.id: i for i in items}
    trace: dict = {}
    with _lock, _mode(req.mode), _capture(trace):
        t0 = time.time()
        ctx = VisitContext(checklist_items=items, photos=paths, transcript=transcript)
        out = orchestrator.run(ctx)
        total = round(time.time() - t0, 2)

    def title(iid):
        return by_id[iid].title if iid in by_id else iid

    res_items = []
    for iid, r in out.items.items():
        it = by_id.get(iid)
        res_items.append({
            "id": iid, "title": title(iid), "block": it.block if it else "", "segment": it.segment if it else "",
            "type": it.type if it else "", "required": bool(it and it.required), "value": r.value,
            "status": r.status, "review_state": r.review_state, "confidence": r.confidence, "note": r.note,
            "source_agent": r.source_agent, "mine": r.source_agent in MINE,
            "evidence": [_ev(e) for e in r.evidence],
            "parts": {p["id"]: (p.get("title") or p.get("text")) for p in (it.parts if it else [])}})
    order = {iid: n for n, iid in enumerate(by_id)}
    res_items.sort(key=lambda x: order.get(x["id"], 1e9))

    flags = [{"level": f.level, "code": f.code, "text": f.text, "explanation": f.explanation,
              "item_titles": [title(i) for i in f.item_ids],
              "append_note": ({"title": title(f.append_note.item_id), "text": f.append_note.text}
                              if f.append_note else None),
              "evidence": [_ev(e) for e in f.evidence],
              "mine": bool({e.source_agent for e in f.evidence} & MINE)} for f in out.flags]
    rules = sorted({e.quote for r in out.items.values() for e in r.evidence if e.type == "rule"} |
                   {e.quote for f in out.flags for e in f.evidence if e.type == "rule"})

    facts, sources = trace.get("facts", ({}, {}))
    hw = trace.get("hot_water")
    return {
        "mode": req.mode, "model": VISION_MODEL if req.mode == "live" else "hand labels (offline)",
        "seconds": total, "step_seconds": trace.get("seconds", {}),
        "transcript_notice": "No cached transcript answers for this case in offline mode."
        if req.mode == "offline" and transcript and not any(
            e.type == "transcript" for item in out.items.values() for e in item.evidence
        ) else None,
        "sorter": [s.model_dump() for s in trace.get("sorter", [])],
        "vision": [o.model_dump() for o in trace.get("vision", [])],
        "facts": facts, "hot_water_facts": hw[0] if hw else {},
        "rules": rules, "items": res_items, "flags": flags,
        "finish": finish_readiness(out.items, items, out.flags),
    }
