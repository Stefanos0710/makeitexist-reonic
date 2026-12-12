"""Project Store API for the mobile UI (contract: .agents/skills/reonic-ux-workflow/references/ui_and_api_contract.md).

Run:  uvicorn copilot.api.app:app --port 8000          (frontend dev server proxies /api to it)

  POST /api/projects                          {"name": "Family Weber", "mode": "offline" | "live"}  -> state
  GET  /api/projects/{id}                                                                            -> state
  POST /api/projects/{id}/ingest              multipart files=... and/or demo_photos=<json list>  -> {checklist, batch_delta}
  POST /api/projects/{id}/items/review        {"action": confirm|override|skip|acknowledge_flag|append_note, ...}
  POST /api/projects/{id}/finish                                                                     -> finish_readiness
  GET  /api/projects/{id}/export                                                                     -> handoff JSON
  GET  /api/demo-photos                       demo photos: our generated test photos + data/images (photo tray)
  GET  /api/photos/{name}                     a photo (data/images or an upload)

Every ingest re-runs the pipeline on all photos of the project (vision results are cached per photo, so only the
new photo costs a call) and returns batch_delta = what changed: affected items, new flags, rejected (unusable)
photos, new conflicts, plus finish_readiness. Human actions are stored as user overrides (review_state
confirmed_by_user / corrected_by_user), so later batches never overwrite them (crosscheck: the user wins).
Projects live in memory (hackathon scope); uploads go to out/projects/<id>/.
"""
from __future__ import annotations

import csv
import json
import os
import re
import threading
import uuid
from contextlib import contextmanager
from pathlib import Path
from typing import Any, Literal, Optional

from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.responses import FileResponse
from pydantic import BaseModel

from copilot import orchestrator
from copilot.agents.base import VisitContext
from copilot.checklist import FlatItem, flatten, load_checklist
from copilot.review import finish_readiness
from copilot.schema import Flag, ItemResult

CHECKLIST = "data/checklist.example.en.json"
IMAGES = Path("data/images")
SYNTHETIC = Path("eval/synthetic/photos")   # our generated test photos (copilot/synthetic.py)
UPLOADS = Path("out/projects")
LABELS = IMAGES / "LABELS.csv"
OFFLINE_VARS = ("SORTER_OFFLINE", "ELECTRICAL_OFFLINE", "ROOF_OFFLINE")
SAFE = re.compile(r"^[\w.-]+\.(jpe?g|png)$", re.I)
HUMAN = ("confirmed_by_user", "corrected_by_user")

app = FastAPI(title="Site Visit Copilot - Project Store")
_run_lock = threading.Lock()   # offline switches are env vars: one pipeline run at a time


def flag_key(f: Flag) -> str:
    return f"{f.code or ''}|{f.text}"


class Project:
    def __init__(self, name: str, mode: str):
        self.id = uuid.uuid4().hex[:10]
        self.name, self.mode = name, mode
        self.checklist: list[FlatItem] = flatten(load_checklist(CHECKLIST))
        self.by_id = {i.id: i for i in self.checklist}
        self.photos: list[Path] = []
        self.items: dict[str, ItemResult] = {}
        self.flags: list[Flag] = []
        self.labels: list = []
        self.overrides: dict[str, ItemResult] = {}
        self.acknowledged: set[str] = set()
        self.batches = 0
        self.finished = False

    # ---- pipeline
    def run(self) -> None:
        ctx = VisitContext(checklist_items=self.checklist, photos=list(self.photos),
                           user_overrides=dict(self.overrides))
        with _run_lock, _mode(self.mode):
            out = orchestrator.run(ctx)
        self.items, self.flags, self.labels = dict(out.items), list(out.flags), list(out.photos)

    def apply_overrides(self) -> None:
        for iid, o in self.overrides.items():
            self.items[iid] = o

    # ---- views
    def item_json(self, iid: str, r: ItemResult) -> dict:
        it = self.by_id.get(iid)
        return {"id": iid, "title": it.title if it else iid, "type": it.type if it else "",
                "block": it.block if it else "", "segment": it.segment if it else "",
                "required": bool(it and it.required), "options": it.options if it else [],
                "parts": {p["id"]: (p.get("title") or p.get("text")) for p in (it.parts if it else [])},
                "value": r.value, "status": r.status, "review_state": r.review_state, "confidence": r.confidence,
                "note": r.note, "source_agent": r.source_agent,
                "evidence": [e.model_dump() for e in r.evidence],
                "acknowledged_evidence_refs": r.acknowledged_evidence_refs}

    def flag_json(self, f: Flag) -> dict:
        d = f.model_dump()
        d["key"] = flag_key(f)
        d["acknowledged"] = d["key"] in self.acknowledged
        d["item_titles"] = [self.by_id[i].title for i in f.item_ids if i in self.by_id]
        if f.append_note:
            d["append_note"]["item_title"] = self.by_id[f.append_note.item_id].title \
                if f.append_note.item_id in self.by_id else f.append_note.item_id
        return d

    def readiness(self) -> dict:
        return finish_readiness(self.items, self.checklist, self.flags, acknowledged_flags=self._ack_texts())

    def _ack_texts(self) -> set[str]:
        return {f.text for f in self.flags if flag_key(f) in self.acknowledged}

    def state(self) -> dict:
        items = [self.item_json(i.id, self.items[i.id]) for i in self.checklist if i.id in self.items]
        return {"id": self.id, "metadata": {"name": self.name, "mode": self.mode}, "finished": self.finished,
                "photos": [p.name for p in self.photos],
                "photo_labels": [l.model_dump() for l in self.labels],
                "checklist": {"items": items, "flags": [self.flag_json(f) for f in self.flags]},
                "finish_readiness": self.readiness()}


PROJECTS: dict[str, Project] = {}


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


def _get(pid: str) -> Project:
    if pid not in PROJECTS:
        raise HTTPException(404, "unknown project")
    return PROJECTS[pid]


def _photo_path(name: str) -> Path:
    if not SAFE.match(name):
        raise HTTPException(400, f"bad file name {name!r}")
    for p in [IMAGES / name, SYNTHETIC / name, *UPLOADS.glob(f"*/{name}")]:
        if p.is_file():
            return p
    raise HTTPException(404, f"no photo {name}")


# ---------------------------------------------------------------- projects
class NewProject(BaseModel):
    name: str = "New customer"
    mode: Optional[Literal["offline", "live"]] = None


@app.post("/api/projects")
def create(req: NewProject):
    mode = req.mode or ("live" if os.getenv("OPENAI_API_KEY") else "offline")
    if mode == "live" and not os.getenv("OPENAI_API_KEY"):
        raise HTTPException(400, "no OPENAI_API_KEY in .env: use offline mode")
    p = Project(req.name, mode)
    p.run()   # empty visit: every item missing, so the checklist renders
    PROJECTS[p.id] = p
    return p.state()


@app.get("/api/projects/{pid}")
def get(pid: str):
    return _get(pid).state()


@app.post("/api/projects/{pid}/ingest")
async def ingest(pid: str, files: list[UploadFile] = File(default=[]), demo_photos: str = Form("[]"),
                 replaces: str = Form("")):
    """replaces: file name of a rejected photo this upload retakes (it leaves the project, its retake toast clears)."""
    p = _get(pid)
    new: list[Path] = []
    folder = UPLOADS / pid
    for f in files:
        ext = Path(f.filename or "x.jpg").suffix.lower()
        if ext not in (".jpg", ".jpeg", ".png"):
            raise HTTPException(400, "jpg or png only")
        data = await f.read()
        # a picked copy of a demo photo (e.g. bulk upload from data/images) keeps its name, so offline labels
        # and the live vision cache still apply to it
        name = Path(f.filename or "").name
        known = next((d / name for d in (IMAGES, SYNTHETIC) if SAFE.match(name) and (d / name).is_file()
                      and (d / name).read_bytes() == data), None)
        if known:
            new.append(known)
            continue
        folder.mkdir(parents=True, exist_ok=True)
        dest = folder / f"upload_{uuid.uuid4().hex[:8]}{ext}"
        dest.write_bytes(data)
        new.append(dest)
    for name in json.loads(demo_photos or "[]"):
        new.append(_photo_path(name))
    if not new:
        raise HTTPException(400, "no photo")

    before_items = {k: (repr(v.value), v.status) for k, v in p.items.items()}
    before_flags = {flag_key(f) for f in p.flags}
    before_conflicts = {k for k, v in p.items.items() if v.status == "conflict"}
    if replaces:
        p.photos = [x for x in p.photos if x.name != replaces]
    p.photos += [n for n in new if n not in p.photos]
    p.run()
    p.apply_overrides()
    p.batches += 1
    p.finished = False

    new_names = {n.name for n in new}
    affected = [k for k, v in p.items.items()
                if (repr(v.value), v.status) != before_items.get(k) and v.status != "missing"]
    new_flags = [f for f in p.flags if flag_key(f) not in before_flags]
    rejected = []
    for f in p.flags:
        if f.code == "retake_photo":
            for e in f.evidence:
                if e.file in new_names and e.file not in {r["file"] for r in rejected}:
                    lab = next((l for l in p.labels if l.file == e.file), None)
                    rejected.append({"file": e.file, "reason": f.text, "flag_key": flag_key(f),
                                     "quality_issues": lab.quality_issues if lab else []})
    conflicts = [k for k, v in p.items.items() if v.status == "conflict" and k not in before_conflicts]
    delta = _batch_delta(p, new, affected, new_flags, rejected, conflicts)
    return {**p.state(), "batch_delta": delta}   # state carries "checklist" (contract: {checklist, batch_delta})


def _batch_delta(p: Project, new, affected, new_flags, rejected, conflicts) -> dict:
    high = [f for f in new_flags if f.level == "high" and f.code != "retake_photo"]
    titles = list(dict.fromkeys(p.by_id[i].title for i in affected if i in p.by_id))   # same title in PV + HP
    if rejected:
        kind, title, sub = "retake", "Blurry image", rejected[0]["reason"]
    elif conflicts:
        kind, title, sub = "conflict", f"{len(conflicts)} conflict" + ("s" if len(conflicts) > 1 else ""), \
            "Photo and transcript disagree: please pick"
    elif high:
        kind, title, sub = "alert", high[0].text, f"{len(titles)} items · tap to review"
    else:
        segs = sorted({p.by_id[i].segment for i in affected if i in p.by_id})
        kind = "review"
        title = (f"{segs[0]} · {len(titles)} filled" if len(segs) == 1 else f"{len(titles)} items filled") \
            if titles else (f"{len(new)} photos added" if len(new) > 1 else "Photo added") + " · nothing new"
        sub = ", ".join(titles[:3]) + ("…" if len(titles) > 3 else "") if titles else "Tap to review"
    return {"batch_id": f"{p.id}-{p.batches}", "source": "photo" if len(new) == 1 else "photos_bulk",
            "photos": [n.name for n in new], "toast_kind": kind, "toast_title": title, "toast_subtitle": sub,
            "affected_item_ids": affected, "new_flags": [p.flag_json(f) for f in new_flags],
            "rejected_photos": rejected, "new_conflicts": conflicts, "finish_readiness": p.readiness()}


class Review(BaseModel):
    action: Literal["confirm", "override", "skip", "acknowledge_flag", "append_note"]
    item_id: Optional[str] = None
    value: Any = None
    flag_key: Optional[str] = None
    note_item_id: Optional[str] = None
    note_text: Optional[str] = None


@app.post("/api/projects/{pid}/items/review")
def review(pid: str, req: Review):
    p = _get(pid)
    if req.action in ("confirm", "override"):
        if req.item_id not in p.by_id:
            raise HTTPException(400, "unknown item")
        cur = p.items.get(req.item_id) or ItemResult(item_id=req.item_id)
        value = req.value if req.action == "override" else cur.value
        if value in (None, "", [], {}) and req.action == "confirm":
            raise HTTPException(400, "nothing to confirm: pick or type a value")
        # the same field repeats in several blocks (e.g. Meter number in PV and heat pump grid registration):
        # one human answer covers every copy that showed the same AI answer
        title = p.by_id[req.item_id].title
        twins = [i.id for i in p.checklist if i.title == title and i.type == p.by_id[req.item_id].type and
                 repr((p.items.get(i.id) or ItemResult(item_id=i.id)).value) == repr(cur.value)]
        for iid in twins or [req.item_id]:
            c = p.items.get(iid) or ItemResult(item_id=iid)
            state = "corrected_by_user" if (req.action == "override" and value != c.value) else "confirmed_by_user"
            refs = sorted({e.file or f"segment:{e.segment}" for e in c.evidence if e.file or e.segment is not None})
            p.overrides[iid] = c.model_copy(update={
                "item_id": iid, "value": value, "status": "filled", "confidence": 1.0, "review_state": state,
                "source_agent": "user", "note": c.note if req.action == "confirm" else None,
                "acknowledged_evidence_refs": refs})
    elif req.action == "acknowledge_flag":
        if not req.flag_key:
            raise HTTPException(400, "flag_key needed")
        p.acknowledged.add(req.flag_key)
    elif req.action == "append_note":
        iid, text = req.note_item_id, (req.note_text or "").strip()
        if iid not in p.by_id or not text:
            raise HTTPException(400, "note_item_id and note_text needed")
        cur = p.items.get(iid) or ItemResult(item_id=iid)
        old = cur.value if isinstance(cur.value, str) else ""
        value = old if text in old else (f"{old}\n{text}".strip())
        p.overrides[iid] = cur.model_copy(update={"value": value, "status": "filled", "confidence": 1.0,
                                                  "review_state": "confirmed_by_user", "source_agent": "user"})
    # skip (Keep AI): nothing changes, the items stay ai_estimate
    p.apply_overrides()
    return p.state()


@app.post("/api/projects/{pid}/finish")
def finish(pid: str):
    p = _get(pid)
    r = p.readiness()
    p.finished = r["ready"]
    return {"finished": p.finished, **r}


@app.get("/api/projects/{pid}/export")
def export(pid: str):
    p = _get(pid)
    filled = [r for r in p.items.values() if r.status == "filled"]
    human = [r for r in filled if r.review_state in HUMAN]
    n = max(1, len(filled))
    return {"project": {"id": p.id, "name": p.name, "finished": p.finished},
            "metrics": {"filled": len(filled), "human_verified_pct": round(100 * len(human) / n),
                        "ai_estimated_pct": round(100 * (len(filled) - len(human)) / n)},
            "items": {k: v.model_dump() for k, v in p.items.items()},
            "flags": [p.flag_json(f) for f in p.flags]}


# ---------------------------------------------------------------- photos
@app.get("/api/demo-photos")
def demo_photos():
    from copilot.synthetic import photos as synthetic
    labels = {r["file"]: r for r in csv.DictReader(LABELS.open())} if LABELS.exists() else {}
    reonic = [{"file": f.name, "category": labels.get(f.name, {}).get("category", "?"),
               "description": labels.get(f.name, {}).get("description", ""), "generated": False}
              for f in sorted(IMAGES.glob("*.jp*g"))]
    ours = [{"file": p["file"], "category": p["sorter"].get("category", "?"), "description": p["desc"],
             "generated": True} for p in synthetic()]
    return ours + reonic


@app.get("/api/photos/{name}")
def photo(name: str):
    return FileResponse(_photo_path(name))
