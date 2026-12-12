"""Voice API for the team's mobile app (frontend/): real transcript analysis, the voice agent's call (Lena), the house video + 3D.

  .venv\\Scripts\\uvicorn copilot.agents.voice.api:app --port 8001     (frontend/vite.config.ts proxies /api/voice
                                                                       and /app/static here)

Endpoints (all JSON; items come back in the frontend's ChecklistItemData shape, section "voice_heating"):
  GET  /api/voice/visits                    demo visits with a transcript
  POST /api/voice/analyze   {visit}         voice agent on the transcript -> checklist items with quote evidence
  GET  /api/voice/session?visit=          agent id + this visit's questions for the in-app call (@elevenlabs/client)
  GET  /api/voice/mia?visit=&back=          (legacy) link to the separate voice page
  POST /api/voice/pull      {visit, conversation_id?}   the call -> answers on checklist items (caller's words)
  POST /api/voice/note      visit + audio   consultant's voice note -> Scribe -> answers (evidence "Voice note")
  POST /api/voice/text      {visit, text}   typed note, same path (evidence "Typed note")
  GET  /api/voice/house?visit=              house video (narrated), before/after, 3D model links
Never guesses: statuses map filled -> ai_preliminary, needs_human -> needs_review, conflict -> conflict, missing.
"""
from __future__ import annotations

import json
import os
import re
from functools import lru_cache
from pathlib import Path
from urllib.parse import urlencode

from dotenv import load_dotenv
from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

ROOT = Path(__file__).resolve().parents[3]
load_dotenv(ROOT / ".env")

from copilot.agents.base import VisitContext  # noqa: E402
from copilot.agents.voice import agent as voice  # noqa: E402
from copilot.agents.voice import assistant, building, call_answers  # noqa: E402
from copilot.agents.voice.prompt import ITEMS as VOICE_ITEMS  # noqa: E402
from copilot.checklist import flatten, load_checklist  # noqa: E402
from copilot.crosscheck import merge  # noqa: E402
from copilot.schema import ChecklistOutput, ItemResult  # noqa: E402

AGENT_NAME = os.getenv("VOICE_AGENT_NAME", "Lena")
app = FastAPI(title="Voice agent API (Lena + house view)")
app.mount("/app/static", StaticFiles(directory=ROOT / "app/static"), name="static")

CHECKLIST = flatten(load_checklist(ROOT / "data/checklist.example.en.json"))
BY_ID = {i.id: i for i in CHECKLIST}
VOICE_TITLES = {t for t, _ in VOICE_ITEMS.values()}
STATUS = {"filled": "ai_preliminary", "needs_human": "needs_review", "conflict": "conflict", "missing": "missing"}
# frontend demo rows that are the same Reonic fields (so we fill them instead of adding duplicates)
FRONTEND_IDS = {"Ownership": "ownership", "How is hot water supplied?": "hot_water_system",
                "When should the project be carried out?": "project_timeline"}
_NOTES: dict[str, list[str]] = {}          # visit -> voice notes from the agent's calls (demo: in memory)
_PULLED: dict[tuple[str, str], dict] = {}
VOICE_NOTE_PREFIX = "Consultant voice note: "
TYPED_NOTE_PREFIX = "Consultant typed note: "
MAX_TYPED_CHARS = 2000
MAX_NOTE_BYTES = 15 * 1024 * 1024           # ~ several minutes of compressed audio   # (visit, conversation id) -> pull result: one call is imported once


def _visits() -> dict[str, Path]:
    return {p.stem: p for p in sorted((ROOT / "data/transcripts").glob("*.json"))}


def _transcript(visit: str) -> dict:
    v = _visits()
    if visit not in v:
        raise HTTPException(404, f"unknown visit {visit!r}")
    return json.loads(v[visit].read_text(encoding="utf-8"))


@lru_cache(maxsize=32)
def _analyse(visit: str, notes: tuple) -> ChecklistOutput:
    out = voice.run(VisitContext(checklist_items=CHECKLIST, transcript=_transcript(visit), voice_notes=list(notes)))
    flags = list(out.flags)
    scope = [i for i in CHECKLIST if i.title in VOICE_TITLES]
    return ChecklistOutput(items=merge(out.items, scope, flags), flags=flags)


def _meta(visit: str, ev) -> str:
    segs = _transcript(visit).get("segments", [])
    if ev.type == "transcript" and ev.segment is not None and ev.segment < len(segs):
        t = int(segs[ev.segment].get("timeSeconds") or 0)
        return f"Transcript {t // 60:02d}:{t % 60:02d}"
    if ev.type == "voice_note":           # same evidence type for both: tell them apart by the stored note text
        q = re.sub(r"^(?:Q|A):\s*", "", ev.quote or "")
        for note in _NOTES.get(visit, []):
            if q and q in note:
                if note.startswith(VOICE_NOTE_PREFIX):
                    return "Voice note"
                if note.startswith(TYPED_NOTE_PREFIX):
                    return "Typed note"
                return f"{AGENT_NAME}'s call"
        return f"{AGENT_NAME}'s call"
    return {"user": "Corrected on site"}.get(ev.type, ev.type)


def _choices(visit: str, r: ItemResult):
    """Conflict -> the two answers side by side (frontend VS cards), each with where it was said."""
    heard = re.findall(r"says (.+?)(?=; \w+ says |$)", r.note or "")
    evs = r.evidence[:2]
    if len(heard) < 2 or len(evs) < 2:
        return None
    return [{"sourceLabel": _meta(visit, e), "sourceType": "transcript", "value": h.strip("'\"[] ")}
            for h, e in zip(heard[:2], evs)]


def _row(visit: str, item, r: ItemResult) -> dict:
    val = ", ".join(r.value) if isinstance(r.value, list) else (str(r.value) if r.value not in (None, "") else None)
    ev = r.evidence[0] if r.evidence else None
    row = {"id": FRONTEND_IDS.get(item.title, f"v_{item.id}"), "sectionId": "voice_heating", "label": item.title,
           "status": STATUS.get(r.status, "missing"), "confidence": r.confidence,
           "inputKind": "select" if item.type in ("Radio", "Checkbox") and item.options else "text",
           "options": [o for o in (item.options or []) if o] or None, "editableValue": True,
           "required": bool(item.required), "value": val,
           "evidenceSummary": (f"{_meta(visit, ev)}: “{re.sub(r'^(?:Q|A):\s*', '', ev.quote)}”"
                               if ev and ev.quote else (r.note or None))}
    if r.status == "conflict":
        row["value"] = None
        row["conflictChoices"] = _choices(visit, r)
    return row


def _rows(visit: str, out: ChecklistOutput) -> list[dict]:
    rows, seen = [], set()
    for item in CHECKLIST:
        if item.title in VOICE_TITLES and item.title not in seen:
            seen.add(item.title)
            rows.append(_row(visit, item, out.items.get(item.id) or ItemResult(item_id=item.id)))
    return rows


CID = re.compile(r"[A-Za-z0-9_-]{8,80}")


def _need_env(*names: str) -> None:
    missing = [n for n in names if not os.getenv(n)]
    if missing:
        raise HTTPException(503, f"voice agent not configured: {', '.join(missing)} missing")


class VisitIn(BaseModel):
    visit: str = "transcript-1"


class PullIn(VisitIn):
    conversation_id: str | None = None


@app.get("/api/voice/visits")
def visits():
    return [{"id": k, "name": json.loads(p.read_text(encoding="utf-8")).get("meetingName", k)}
            for k, p in _visits().items()]


@app.post("/api/voice/analyze")
def analyze(body: VisitIn):
    out = _analyse(body.visit, tuple(_NOTES.get(body.visit, [])))
    return {"visit": body.visit, "items": _rows(body.visit, out),
            "flags": [{"level": f.level, "text": f.text} for f in out.flags]}


def _variables(visit: str) -> dict:
    out = _analyse(visit, tuple(_NOTES.get(visit, [])))
    return assistant.dynamic_variables(out, [i for i in CHECKLIST if i.title in VOICE_TITLES],
                                       _transcript(visit).get("meetingName", visit))


@app.get("/api/voice/session")
def session(visit: str = "transcript-1"):
    """Everything the mobile app needs to run the call in-app (@elevenlabs/client): agent + this visit's questions."""
    _need_env("ELEVENLABS_AGENT_ID")
    agent_id = os.environ["ELEVENLABS_AGENT_ID"]
    v = _variables(visit)
    return {"agent_id": agent_id, "name": AGENT_NAME, "variables": {k: str(x) for k, x in v.items()},
            "open": v.get("n_open")}


@app.get("/api/voice/mia")
def mia(visit: str = "transcript-1", back: str = ""):
    agent_id = os.getenv("ELEVENLABS_AGENT_ID")
    if not agent_id:
        raise HTTPException(503, "ELEVENLABS_AGENT_ID not set")
    out = _analyse(visit, tuple(_NOTES.get(visit, [])))
    variables = assistant.dynamic_variables(out, [i for i in CHECKLIST if i.title in VOICE_TITLES],
                                            _transcript(visit).get("meetingName", visit))
    q = {"agent": agent_id, "vars": json.dumps(variables), "visit": visit}
    if back:
        q["back"] = back
    return {"url": "/app/static/voice.html?" + urlencode(q), "open_questions": variables.get("n_open")}


@app.post("/api/voice/pull")
def pull(body: PullIn):
    _transcript(body.visit)                   # unknown visit -> 404 before any network call
    _need_env("ELEVENLABS_API_KEY", "ELEVENLABS_AGENT_ID")
    given = body.conversation_id not in (None, "", "latest")
    if given and not CID.fullmatch(body.conversation_id):
        raise HTTPException(400, "invalid conversation id")
    # without an id: this agent's most recent call (demo convenience; the in-app call always passes its own id)
    cid = body.conversation_id if given else assistant.latest_conversation_id()
    if not cid:
        raise HTTPException(404, f"no call found yet — talk to {AGENT_NAME} first")
    if (body.visit, cid) in _PULLED:          # same call again (reload, second tap): same answers, no double import
        return _PULLED[(body.visit, cid)]
    if not assistant.conversation_done(cid):  # ElevenLabs still processing -> client retries; nothing cached
        return JSONResponse({"pending": True, "conversation_id": cid}, status_code=202)
    turns = assistant.fetch_turns(cid)
    before = _analyse(body.visit, tuple(_NOTES.get(body.visit, [])))
    from copilot.agents.voice import simulate
    _NOTES[body.visit] = _NOTES.get(body.visit, []) + simulate.turns_to_notes(turns)
    after = _analyse(body.visit, tuple(_NOTES[body.visit]))
    changed = [_row(body.visit, BY_ID[k], r) for k, r in after.items.items()
               if k in BY_ID and r.status == "filled" and (before.items.get(k) is None
                                                          or before.items[k].status != "filled")]
    extra, unanswered = call_answers.from_call(turns, CHECKLIST)     # answers outside the transcript scope
    for r in extra:
        if r.item_id in BY_ID and BY_ID[r.item_id].title not in VOICE_TITLES:
            row = _row(body.visit, BY_ID[r.item_id], r)
            row["sectionId"] = "voice_heating"
            changed.append(row)
    uniq = {c["id"]: c for c in changed}
    result = {"conversation_id": cid, "items": list(uniq.values()), "unanswered": unanswered, "turns": len(turns)}
    _PULLED[(body.visit, cid)] = result
    return result


_HOUSE: dict[tuple[str, int], dict] = {}   # (visit, number of call notes) -> links; built once, not per card mount


@app.post("/api/voice/note")
async def voice_note(visit: str = Form("transcript-1"), audio: UploadFile = File(...)):
    """Consultant's voice note (browser recording) -> ElevenLabs Scribe text -> voice agent -> changed checklist rows.
    The note's words become the evidence ("Voice note"); human-confirmed answers are protected in the app."""
    _transcript(visit)                        # unknown visit -> 404 before spending anything
    if not (os.getenv("ELEVENLABS_API_KEY") or os.getenv("OPENAI_API_KEY")):
        raise HTTPException(503, "speech-to-text not configured (ELEVENLABS_API_KEY or OPENAI_API_KEY)")
    data = await audio.read()
    if not data:
        raise HTTPException(400, "empty recording")
    if len(data) > MAX_NOTE_BYTES:
        raise HTTPException(413, "recording too long")
    folder = ROOT / "out" / "voice_notes"     # git-ignored
    folder.mkdir(parents=True, exist_ok=True)
    ext = {"audio/webm": ".webm", "audio/ogg": ".ogg", "audio/mp4": ".m4a", "audio/mpeg": ".mp3",
           "audio/wav": ".wav", "audio/x-wav": ".wav"}.get((audio.content_type or "").split(";")[0], ".webm")
    path = folder / f"{visit}-{len(_NOTES.get(visit, []))}{ext}"
    path.write_bytes(data)
    text = voice.transcribe(str(path)).strip()
    if not text:
        return {"text": "", "items": []}
    return _ingest_note(visit, VOICE_NOTE_PREFIX, text)


class TextNoteIn(VisitIn):
    text: str


@app.post("/api/voice/text")
def text_note(body: TextNoteIn):
    """Typed note (noisy place, or simply faster): same path as a voice note, evidence "Typed note"."""
    _transcript(body.visit)
    text = " ".join(body.text.split())
    if not text:
        raise HTTPException(400, "empty note")
    if len(text) > MAX_TYPED_CHARS:
        raise HTTPException(413, f"note too long (max {MAX_TYPED_CHARS} characters)")
    return _ingest_note(body.visit, TYPED_NOTE_PREFIX, text)


def _ingest_note(visit: str, prefix: str, text: str) -> dict:
    """Add one note (spoken or typed) to the visit, re-run the voice agent, return only answers grounded in it."""
    before = _analyse(visit, tuple(_NOTES.get(visit, [])))
    _NOTES[visit] = _NOTES.get(visit, []) + [prefix + text]
    after = _analyse(visit, tuple(_NOTES[visit]))
    # only answers that actually rest on THIS note (re-running the extraction rewords free-text answers; those are
    # not new information and must not overwrite what the app already shows)
    from_note = lambda r: any(e.type == "voice_note" and e.quote and re.sub(r"^(?:Q|A):\s*", "", e.quote) in text
                              for e in r.evidence)  # noqa: E731
    changed = []
    for k, r in after.items.items():
        b = before.items.get(k)
        if (k in BY_ID and r.status != "missing" and from_note(r)
                and (b is None or b.status != r.status or b.value != r.value)):
            changed.append(_row(visit, BY_ID[k], r))
    uniq = {c["id"]: c for c in changed}
    return {"text": text, "items": list(uniq.values())}


@app.get("/api/voice/house")
def house(visit: str = "transcript-1"):
    key = (visit, len(_NOTES.get(visit, [])))
    if key not in _HOUSE:
        _HOUSE[key] = _build_house(visit)
    return _HOUSE[key]


def _build_house(visit: str) -> dict:
    from app import building3d, house_story
    tr = _transcript(visit)
    out = _analyse(visit, tuple(_NOTES.get(visit, [])))
    by_title = {BY_ID[k].title: r for k, r in out.items.items() if k in BY_ID}
    bf = _facts(visit)
    house_story.build(visit, tr, out, bf)
    pitch_r, size_r = by_title.get("Roof pitch"), by_title.get("Desired system size in kWp")
    pitch = building3d.pitch_degrees(pitch_r.value if pitch_r else None)
    kwp = building3d.kwp_from_size(size_r.value if size_r else None)
    asbestos = any(f.level == "high" and re.search(r"asbestos", f.text, re.I) for f in out.flags)
    vis = f"/app/static/visits/{visit}"
    has_ba = (ROOT / f"app/static/visits/{visit}/before.jpg").exists() and (ROOT / f"app/static/visits/{visit}/after.jpg").exists()
    return {"video": f"/app/static/house/index.html?data={vis}/house.json",
            "video_fullscreen": f"/app/static/house/index.html?data={vis}/house.json&fs=1",
            "before_after": f"/app/static/compare.html?a={vis}/before.jpg&b={vis}/after.jpg" if has_ba else None,
            "model3d": building3d.house_url(bf, pitch, kwp, pitch_r.status if pitch_r else "missing", asbestos)}


@lru_cache(maxsize=16)
def _facts(visit: str):
    return building.building_facts(_transcript(visit), [])
