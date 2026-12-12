"""Unified Project Store API for the mobile UI (bridges Electrical, Photo Sorter, Roof + 3D, Maps/Site-Geo + LoD2, and Voice + Mia).

Run:  uvicorn copilot.api.app:app --port 8000          (frontend dev server proxies /api to it)

Core Project Store endpoints (contract: .agents/skills/reonic-ux-workflow/references/ui_and_api_contract.md):
  GET  /api/projects                          -> list active projects
  POST /api/projects                          {"name": "Family Weber", "address": "", "mode": "offline"|"live"} -> state
  GET  /api/projects/{id}                     -> state (items, flags, roof_insights, site_dossier_summary, voice_notes)
  PATCH /api/projects/{id}/metadata           {"name": "...", "phone": "..."} -> state
  POST /api/projects/{id}/ingest              multipart files, demo_photos, optional voice_note/transcript_json, replaces -> {state, batch_delta}
  POST /api/projects/{id}/address             {"address": "..."} -> {state, batch_delta}
  POST /api/projects/{id}/voice               voice_note / transcript_preset / transcript_json / audio -> {state, batch_delta}
  GET  /api/projects/{id}/mia                 -> Mia "Before You Leave" open questions & context notes
  POST /api/projects/{id}/mia/answer          {"question": "...", "answer": "..."} or {"conversation_id": "..."} -> {state, batch_delta}
  POST /api/projects/{id}/roof/review         {"field": "mossiness"|"roof_condition", "action": "confirm"|"override", "value": ...} -> state
  POST /api/projects/{id}/items/review        {"action": confirm|override|skip|acknowledge_flag|append_note, ...} -> state
  POST /api/projects/{id}/finish              -> finish_readiness
  GET  /api/projects/{id}/export              -> handoff JSON
  GET  /api/projects/{id}/dossier             -> cached Stefano Maps/LoD2 3D dossier JSON
  GET  /api/demo-photos                       -> photos in data/images
  GET  /api/demo-addresses                    -> pre-cached München demo addresses + fixture keys
  GET  /api/demo-transcripts                  -> available transcripts for one-tap batch simulation
  GET  /api/photos/{name}                     -> photo file
  GET  /api/system-status                     -> live API key / capability readiness
  GET  /viewer3d.js                           -> Stefano's interactive Three.js LoD2 solar viewer script
  GET  /maps-viewer                           -> Standalone pre-visit Maps/LoD2 viewer page
"""
from __future__ import annotations

import csv
import hashlib
import json
import os
import re
import threading
import uuid
from contextlib import contextmanager
from datetime import date, datetime, timezone
from functools import wraps
from io import BytesIO
from pathlib import Path
from typing import Any, Literal, Optional

from dotenv import load_dotenv
from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.responses import FileResponse, HTMLResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from PIL import Image, UnidentifiedImageError
from pydantic import BaseModel

# Load root .env (override stale shell env unless running pytest), with quiet fallback to roof PoC .env
if not os.getenv("PYTEST_CURRENT_TEST"):
    load_dotenv(Path(".env"), override=True)
else:
    load_dotenv(Path(".env"), override=False)
_ROOF_ENV = Path("roof_tiles_classifications/backend/.env")
if not os.getenv("OPENAI_API_KEY") and _ROOF_ENV.exists():
    load_dotenv(_ROOF_ENV, override=False)

from copilot import orchestrator, visit_workflow  # noqa: E402
from copilot.agents.base import VisitContext  # noqa: E402
from copilot.agents.roof.schema import RoofObservation  # noqa: E402
from copilot.agents.roof.vision import observe_all as roof_observe_all  # noqa: E402
from copilot.agents.site_geo.agent import fetch_dossier_sync  # noqa: E402
from copilot.checklist import FlatItem, flatten, is_visible, load_checklist  # noqa: E402
from copilot.review import finish_readiness  # noqa: E402
from copilot.schema import CONFIDENCE_GATE, ChecklistOutput, Evidence, Flag, ItemResult, PhotoLabel, SourceAnswer  # noqa: E402
from copilot.crosscheck import evidence_refs, source_answers  # noqa: E402
from copilot.demo_photos import (  # noqa: E402
    BEAVER_TAIL_CATEGORY, BEAVER_TAIL_DEMO, BEAVER_TAIL_DESCRIPTION, PUBLIC_DEMO_DIR,
)

ROOT = Path(__file__).resolve().parents[2]
CHECKLIST = "data/checklist.example.en.json"
IMAGES = Path("data/images")
SYNTHETIC = Path("eval/synthetic/photos")   # our generated test photos (copilot/synthetic.py)
UPLOADS = Path(os.getenv("REONIC_PROJECT_STORE", "out/projects"))
LABELS = IMAGES / "LABELS.csv"
FIXTURES = ROOT / "fixtures" / "demo.json"
OFFLINE_VARS = ("SORTER_OFFLINE", "ELECTRICAL_OFFLINE", "ROOF_OFFLINE", "SITE_GEO_OFFLINE", "VOICE_OFFLINE")
SAFE = re.compile(r"^[\w.-]+\.(jpe?g|png)$", re.I)
HUMAN = ("confirmed_by_user", "corrected_by_user")

app = FastAPI(title="Site Visit Copilot - Guided Project Store API")
app.mount("/vendor/three", StaticFiles(directory=ROOT / "frontend/node_modules/three", check_dir=False), name="three")
_run_lock = threading.Lock()   # offline switches are env vars: one pipeline run at a time


def flag_key(f: Flag) -> str:
    if f.code == "retake_photo":
        files = ",".join(sorted({e.file for e in f.evidence if e.file}))
        return f"{f.code}|{f.text}|{files}"
    return f"{f.code or ''}|{f.text}"


def is_answer_disagreement(flag: Flag) -> bool:
    return (flag.text.startswith("Sources disagree, human decision needed:")
            or (flag.text.startswith("Photo shows") and "but voice note mentions" in flag.text))


def item_version(item: ItemResult) -> str:
    return hashlib.sha256(item.model_dump_json().encode()).hexdigest()


class Project:
    def __init__(self, name: str, mode: str, address: str = "", phone: str = "",
                 visit_type: visit_workflow.VisitType = "both"):
        self.id = uuid.uuid4().hex[:10]
        self.name = name
        self.mode = mode
        self.address = address.strip()
        self.phone = phone.strip()
        self.set_visit_type(visit_type)
        self.photos: list[Path] = []
        self.transcript: dict | None = None
        self.transcript_label: str | None = None
        self.voice_notes: list[str] = []
        self.items: dict[str, ItemResult] = {}
        self.flags: list[Flag] = []
        self.labels: list = []
        self.roof_obs: list = []
        self.roof_overrides: dict[str, dict[str, Any]] = {}
        self.site_dossier: dict | None = None
        self._house_preview: tuple[dict | None, dict | None, str] | None = None
        self.overrides: dict[str, ItemResult] = {}
        self.lena_items: dict[str, ItemResult] = {}
        self.pulled_calls: dict[str, dict] = {}
        self.acknowledged: set[str] = set()
        self.batches = 0
        self.finished = False
        self.lock = threading.RLock()
        self.revision = 0
        self.review_batches: list[dict] = []
        self.photo_attachments: dict[str, dict[str, list[str]]] = {}
        self.evidence_attachments: dict[str, list[str]] = {}
        self.flagged_items: set[str] = set()
        self.replaced_photos: set[str] = set()
        self.follow_ups: set[str] = set()
        self.excluded_parts: set[str] = set()
        self.submitted_at: str | None = None

    def set_visit_type(self, visit_type: visit_workflow.VisitType) -> None:
        self.visit_type = visit_type
        self.checklist: list[FlatItem] = visit_workflow.checklist_for(flatten(load_checklist(CHECKLIST)), visit_type)
        self.by_id = {i.id: i for i in self.checklist}

    def visible_items(self) -> list[FlatItem]:
        values = {iid: r.value for iid, r in self.items.items() if r.status == "filled"}
        return [i for i in self.checklist if is_visible(i, values, self.by_id)]

    def lena_pending(self) -> list[str]:
        return [i.id for i in self.visible_items() if i.id in self.lena_items
                and i.title not in visit_workflow.AUTOMATIC_CHECK_ITEMS
                and self.items.get(i.id) and self.items[i.id].review_state not in HUMAN
                and self.items[i.id].status in ("filled", "conflict", "needs_human")]


    # ---- pipeline
    def run(self) -> None:
        ctx = VisitContext(
            checklist_items=self.checklist,
            photos=list(self.photos),
            transcript=self.transcript,
            voice_notes=list(self.voice_notes),
            address=self.address or None,
            user_overrides={iid: result for iid, result in self.overrides.items()
                            if iid in self.by_id and self.by_id[iid].type != "Image"
                            and self.by_id[iid].title not in visit_workflow.AUTOMATIC_CHECK_ITEMS},
            site_dossier=self.site_dossier,
            evidence_first=True,
            customer_answers=[r for iid, r in self.lena_items.items() if iid in self.by_id
                              and self.by_id[iid].title not in visit_workflow.AUTOMATIC_CHECK_ITEMS],
        )
        with _run_lock, _mode(self.mode):
            out = orchestrator.run(ctx)
            self.roof_obs = roof_observe_all(list(self.photos)) if self.photos else []
        self.items = dict(out.items)
        # Missing-photo reminders ("Missing photo: ...") belong to Finish Gate / unfilled slots,
        # never noisy mid-visit banners when entering an address or shooting unrelated sections.
        self.flags = [f for f in out.flags if not f.text.startswith("Missing photo:") and not is_answer_disagreement(f)]
        self.labels = list(out.photos)
        if ctx.site_dossier and ctx.site_dossier.get("geocode_status") != "unavailable":
            self.site_dossier = ctx.site_dossier

    def apply_overrides(self) -> None:
        available = {photo.name for photo in self.photos}
        for iid, override in self.overrides.items():
            item = self.by_id.get(iid)
            current = self.items.get(iid)
            if not item or item.title in visit_workflow.AUTOMATIC_CHECK_ITEMS or (current and current.status == "conflict"):
                continue
            if item.type != "Image" or not isinstance(override.value, dict):
                continue
            previous = {part: [file for file in files if file in available] for part, files in override.value.items()}
            previous = {part: files for part, files in previous.items() if files}
            if not previous:
                continue
            observed = current.value if current and current.status == "filled" and isinstance(current.value, dict) else {}
            new_evidence = any(file not in previous.get(part, []) for part, files in observed.items() for file in files)
            combined = {**previous, **{part: list(dict.fromkeys([*previous.get(part, []), *files]))
                                      for part, files in observed.items()}}
            if new_evidence and current:
                evidence = [ev for ev in override.evidence if ev.file in available]
                evidence.extend(ev for ev in current.evidence if ev not in evidence)
                self.items[iid] = current.model_copy(update={"value": combined, "evidence": evidence})
            else:
                self.items[iid] = override.model_copy(update={
                    "value": combined, "evidence": [ev for ev in override.evidence if ev.file in available],
                })

    def apply_reported_conflicts(self) -> None:
        for iid in self.flagged_items:
            if iid not in self.by_id:
                continue
            current = self.items.get(iid) or ItemResult(item_id=iid)
            if current.status != "conflict":
                self.items[iid] = current.model_copy(update={
                    "status": "conflict", "value": None, "confidence": 0.0, "review_state": None,
                    "candidates": source_answers(current), "note": "Flagged for correction during the visit.",
                })

    def apply_photo_attachments(self) -> None:
        rejected = {e.file for f in self.flags if f.code == "retake_photo" for e in f.evidence}
        available = {photo.name for photo in self.photos} - rejected
        for iid, parts in self.photo_attachments.items():
            item = self.items.get(iid) or ItemResult(item_id=iid)
            photos = dict(item.value) if item.status == "filled" and isinstance(item.value, dict) else {}
            added = set()
            for part_id, names in parts.items():
                usable = [name for name in names if name in available]
                if usable:
                    photos[part_id] = list(dict.fromkeys([*usable, *photos.get(part_id, [])]))
                    added.update(usable)
            if added:
                if item.review_state in HUMAN and photos == item.value:
                    continue
                # The consultant explicitly chose these attachments for this slot.
                evidence = [ev for ev in item.evidence if ev.file not in rejected]
                evidence.extend(Evidence(type="photo", file=name, source_agent="user")
                                for name in sorted(added) if not any(ev.file == name for ev in evidence))
                self.items[iid] = item.model_copy(update={
                    "value": photos, "status": "filled", "confidence": 1.0,
                    "review_state": "confirmed_by_user", "source_agent": "user", "evidence": evidence, "note": None,
                })

    def pending_reviews(self) -> list[dict]:
        live_flags = {flag_key(f): self.flag_json(f) for f in self.flags if not self._is_flag_superseded(f)}
        active = []
        roof = self._roof_insights()
        roof_pending = any(roof[key]["review_state"] in ("ai_estimate", "needs_human", "conflict")
                           for key in ("mossiness", "roof_condition"))
        values = {iid: item.value for iid, item in self.items.items() if item.status == "filled"}
        for batch in self.review_batches:
            ids = [iid for iid in batch["affected_item_ids"] if iid in self.items and iid in self.by_id
                   and self.items[iid].status != "missing" and self.items[iid].review_state not in HUMAN
                   and self.by_id[iid].type != "Image"
                   and self.by_id[iid].title not in visit_workflow.AUTOMATIC_CHECK_ITEMS
                   and is_visible(self.by_id[iid], values, self.by_id)]
            flags = [live_flags[f["key"]] for f in batch["new_flags"] if f["key"] in live_flags and f["level"] == "high"]
            retakes = [r for r in batch["rejected_photos"] if r["flag_key"] in live_flags]
            review_roof = bool(batch.get("review_roof") and roof_pending)
            if ids or flags or retakes or review_roof:
                active.append({**batch, "affected_item_ids": ids, "new_flags": flags,
                               "rejected_photos": retakes, "review_roof": review_roof})
        return active

    # ---- structured views
    def _roof_insights(self) -> dict[str, Any]:
        tile_item = next((self.items.get(i.id) for i in self.checklist if i.title == "Tile type"), None)
        rejected = {e.file for f in self.flags if f.code == "retake_photo" for e in f.evidence}
        ranked = sorted(
            (o for o in self.roof_obs if o.photo_type != "not_roof" and o.file not in rejected),
            key=lambda o: (2 if o.photo_type in ("roof_tile", "roof_asbestos_fibre_cement") else 1, o.confidence),
            reverse=True,
        )
        best_obs = next(iter(ranked), None)

        def sub_field(field: str):
            # A photo can show moss clearly without showing enough roof surface to judge damage (or vice versa).
            candidates = []
            for o in ranked:
                hazard = field == "roof_condition" and o.asbestos_suspected
                if field == "mossiness":
                    value, confidence = o.mossiness, o.mossiness_confidence
                elif hazard:
                    value = "Poor"
                    confidence = max(o.asbestos_confidence, o.condition_confidence if o.roof_condition == value else 0.0)
                else:
                    value, confidence = o.roof_condition, o.condition_confidence
                if value is not None:
                    candidates.append((hazard and confidence >= CONFIDENCE_GATE, confidence, value, o))
            _, ai_conf, ai_val, observation = max(candidates, key=lambda c: c[:2], default=(False, 0.0, None, None))
            reason = (observation.description or observation.file) if observation else ""
            evidence = [Evidence(type="photo", file=observation.file, source_agent="roof").model_dump()] if observation else []
            ov = self.roof_overrides.get(field)
            if ov:
                if ov.get("dismissed"):
                    return {"value": None, "review_state": None, "confidence": 0.0, "reason": ""}
                if ov.get("flagged"):
                    return {"value": None, "review_state": "conflict", "confidence": 0.0,
                            "reason": "Flagged for correction during the visit.", "evidence": evidence}
                return {
                    "value": ov["value"],
                    "review_state": ov["review_state"],
                    "confidence": 1.0,
                    "reason": ov.get("reason") or reason,
                    "evidence": evidence,
                }
            if ai_val:
                confident = ai_conf >= CONFIDENCE_GATE
                return {
                    "value": ai_val if confident else None,
                    "review_state": "ai_estimate" if confident else "needs_human",
                    "confidence": round(float(ai_conf), 2),
                    "reason": reason if confident else f"Possible assessment: {ai_val}. {reason}",
                    "evidence": evidence,
                }
            return {"value": None, "review_state": None, "confidence": 0.0, "reason": ""}

        return {
            "tile_item_id": next((i.id for i in self.checklist if i.title == "Tile type"), None),
            "tile_value": tile_item.value if tile_item else None,
            "asbestos_suspected": any(o.asbestos_suspected for o in ranked),
            "defects": best_obs.defects if best_obs else [],
            "obstacles": best_obs.obstacles if best_obs else [],
            "mossiness": sub_field("mossiness"),
            "roof_condition": sub_field("roof_condition"),
        }

    def _site_dossier_summary(self) -> dict[str, Any] | None:
        d = self.site_dossier
        if not d:
            return None
        raw = d.get("raw") or {}
        geo = d.get("geo") or {}
        sol = raw.get("solar") or {}
        sp = sol.get("solarPotential") or {}
        lod = raw.get("lod2_3d") or {}
        m3d = raw.get("model3d") or {}
        roof3d = raw.get("roof3d") or {}
        bld_wrap = raw.get("buildings") or {}
        bld = bld_wrap.get("building") or bld_wrap
        grid_fact = (raw.get("grid_operator") or {}).get("fact") or {}
        her = raw.get("heritage") or {}

        dirs = ("N", "NE", "E", "SE", "S", "SW", "W", "NW")
        def _dir(az: float | None) -> str:
            if az is None:
                return "Flat"
            return dirs[int(((az % 360) + 22.5) // 45) % 8]

        solar_segs = [
            s for s in (sp.get("roofSegmentStats") or [])
            if ((s.get("stats") or {}).get("areaMeters2") or 0) >= 3
        ]
        total_roof_area = round(sum((s.get("stats") or {}).get("areaMeters2", 0) for s in solar_segs), 1) if solar_segs else None
        south_area = sum(
            (s.get("stats") or {}).get("areaMeters2", 0)
            for s in solar_segs
            if s.get("azimuthDegrees") is not None and abs(((s["azimuthDegrees"] - 180 + 540) % 360) - 180) <= 60
        )
        south_share = round(south_area / total_roof_area * 100) if total_roof_area else None

        dims = roof3d.get("dims") or {}
        dims_faces = dims.get("faces") or {}
        panels_map = roof3d.get("panels") or {}
        obst_list = roof3d.get("obstacles") or []
        open_list = roof3d.get("openings") or []
        tree_list = roof3d.get("trees") or []

        faces_out: list[dict[str, Any]] = []
        if lod and roof3d and (m3d.get("center") or (geo.get("lat") and geo.get("lng"))):
            try:
                from maps_agent.roof3d import faces_of as _faces_of
                center = m3d.get("center") or [geo["lat"], geo["lng"]]
                _, lod_faces = _faces_of(lod, center)
                for idx, f in enumerate(lod_faces, 1):
                    si = str(f["si"])
                    az = round(f["az"], 1) if f.get("az") is not None else None
                    pitch = round(f["pitch"], 1)
                    area = round(float(f["poly"].area), 1)
                    if area < 1.5:
                        continue
                    fdim = dims_faces.get(si) or dims_faces.get(f["si"]) or {}
                    fpv = panels_map.get(si) or panels_map.get(f["si"]) or {}
                    fon = [o for o in obst_list if o.get("si") == f["si"]]
                    # Match closest solar segment by orientation & pitch
                    sun_kwh = None
                    best_score = 1e9
                    for sg in solar_segs:
                        da = 0 if az is None or sg.get("pitchDegrees", 0) < 6 else abs(((sg.get("azimuthDegrees", 0) - az + 540) % 360) - 180)
                        dp = abs((sg.get("pitchDegrees") or 0) - pitch)
                        if da <= 25 and dp <= 15 and (da + dp) < best_score:
                            best_score = da + dp
                            q = (sg.get("stats") or {}).get("sunshineQuantiles") or []
                            if q:
                                sun_kwh = round(q[len(q) // 2])
                    faces_out.append({
                        "id": idx,
                        "direction": _dir(az),
                        "azimuth_deg": az,
                        "pitch_deg": pitch,
                        "area_m2": area,
                        "eave_m": fdim.get("eave_m"),
                        "rafter_m": fdim.get("rafter_m"),
                        "pv_n": fpv.get("n") or 0,
                        "obstacles": len(fon),
                        "sun_kwh_kw": sun_kwh,
                    })
            except Exception:
                faces_out = []

        if not faces_out:
            for idx, sg in enumerate(
                sorted(solar_segs, key=lambda s: (s.get("stats") or {}).get("areaMeters2", 0), reverse=True)[:8],
                1,
            ):
                az = round(sg["azimuthDegrees"], 1) if sg.get("azimuthDegrees") is not None else None
                q = (sg.get("stats") or {}).get("sunshineQuantiles") or []
                faces_out.append({
                    "id": idx,
                    "direction": _dir(az),
                    "azimuth_deg": az,
                    "pitch_deg": round(sg.get("pitchDegrees") or 0, 1),
                    "area_m2": round((sg.get("stats") or {}).get("areaMeters2") or 0, 1),
                    "eave_m": None,
                    "rafter_m": None,
                    "pv_n": 0,
                    "obstacles": 0,
                    "sun_kwh_kw": round(q[len(q) // 2]) if q else None,
                })
        faces_out.sort(key=lambda x: x["area_m2"], reverse=True)
        if not total_roof_area and faces_out:
            total_roof_area = round(sum(f["area_m2"] for f in faces_out), 1)
            south_area = sum(
                f["area_m2"] for f in faces_out
                if f["azimuth_deg"] is not None and abs(((f["azimuth_deg"] - 180 + 540) % 360) - 180) <= 60
            )
            south_share = round(south_area / total_roof_area * 100) if total_roof_area else None

        roof3d_panels = sum((p or {}).get("n", 0) for p in panels_map.values()) if panels_map else None
        max_panels = roof3d_panels or sp.get("maxArrayPanelsCount")
        panel_kwp = round((roof3d_panels * 0.43) if roof3d_panels else (sp.get("maxArrayPanelsCount", 0) * (sp.get("panelCapacityWatts") or 400) / 1000), 1) if max_panels else None
        if panel_kwp == 0:
            panel_kwp = None

        return {
            "address": d.get("address"),
            "mode": d.get("mode"),
            "formatted": geo.get("formatted"),
            "lat": geo.get("lat"),
            "lng": geo.get("lng"),
            "max_panels": max_panels,
            "panel_kwp": panel_kwp,
            "max_area_m2": sp.get("maxArrayAreaMeters2"),
            "total_roof_area_m2": total_roof_area,
            "south_share_pct": south_share,
            "sunshine_hours_yr": sp.get("maxSunshineHoursPerYear"),
            "roof_form": lod.get("dachform_label") or bld.get("roof_form") or bld.get("dachform_label"),
            "building_height_m": lod.get("building_height_m") or bld.get("height_m"),
            "eave_height_m": dims.get("eave_y"),
            "ridge_height_m": dims.get("ridge_y"),
            "footprint_m2": bld.get("footprint_m2") or lod.get("footprint_m2"),
            "storeys": bld.get("floors"),
            "nearest_neighbour_m": bld_wrap.get("nearest_neighbour_m"),
            "obstacles_count": len(obst_list),
            "openings_count": len(open_list),
            "trees_count": len(tree_list),
            "faces": faces_out[:8],
            "grid_operator": grid_fact.get("operator"),
            "listed_building": bool(her.get("listed") or her.get("monuments")),
            "has_3d_viewer": _has_house_geometry(d),
            "has_roof3d": bool(roof3d),
            "has_lod2": bool(lod),
        }

    def item_json(self, iid: str, r: ItemResult) -> dict:
        it = self.by_id.get(iid)
        evidence = list(r.evidence)
        if linked := self.evidence_attachments.get(iid):
            attached = {e.file for e in evidence}
            evidence.extend(Evidence(type="photo", file=photo.name, source_agent="user")
                            for photo in self.photos if photo.name in linked and photo.name not in attached)
        return {
            "id": iid,
            "title": it.title if it else iid,
            "type": it.type if it else "",
            "block": it.block if it else "",
            "segment": it.segment if it else "",
            "required": bool(it and it.type != "Image" and it.required),
            "section": visit_workflow.section_for(it) if it else None,
            "added_by_lena": iid in self.lena_items and r.review_state not in HUMAN and r.status != "missing",
            "required_parts": [],
            "version": item_version(r),
            "options": it.options if it else [],
            "parts": {p["id"]: (p.get("title") or p.get("text")) for p in (it.parts if it else [])},
            "value": r.value,
            "status": r.status,
            "review_state": r.review_state,
            "confidence": r.confidence,
            "note": r.note,
            "source_agent": r.source_agent,
            "evidence": [e.model_dump() for e in evidence],
            "candidates": [answer.model_dump() for answer in r.candidates],
            "acknowledged_evidence_refs": r.acknowledged_evidence_refs,
        }

    def _is_flag_superseded(self, flag: Flag) -> bool:
        # A field decision does not acknowledge the independent safety finding.
        return flag_key(flag) in self.acknowledged

    def flag_json(self, f: Flag) -> dict:
        d = f.model_dump()
        d["key"] = flag_key(f)
        d["section"] = self.flag_section(f)
        d["acknowledged"] = self._is_flag_superseded(f)
        d["item_titles"] = [self.by_id[i].title for i in f.item_ids if i in self.by_id]
        if f.append_note:
            d["append_note"]["item_title"] = (
                self.by_id[f.append_note.item_id].title
                if f.append_note.item_id in self.by_id
                else f.append_note.item_id
            )
        return d

    def readiness(self) -> dict:
        checklist = [i for i in self.checklist if i.type != "Image" and i.title not in visit_workflow.AUTOMATIC_CHECK_ITEMS]
        flags = [f for f in self.flags if f.code != "retake_photo"
                 and self.flag_section(f) in visit_workflow.sections_for(self.visit_type)]
        readiness = finish_readiness(
            self.items, checklist, flags,
            acknowledged_flags={flag_key(f) for f in flags if self._is_flag_superseded(f)},
            flag_keys=[flag_key(f) for f in flags],
        )
        if not self.address:
            readiness["blocking_sections"].insert(0, {
                "segment": "Address", "item_ids": [], "reasons": ["Property address is missing"],
                "blockers": [{"item_id": "address", "reason": "Property address is missing"}],
            })
        for item in self.visible_items():
            if item.type == "Image" or item.title in visit_workflow.AUTOMATIC_CHECK_ITEMS:
                continue
            result = self.items.get(item.id)
            if result and result.status == "filled" and result.review_state not in HUMAN:
                title = visit_workflow.SECTIONS[visit_workflow.section_for(item)]
                section = next((b for b in readiness["blocking_sections"] if b["segment"] == title), None)
                if section is None:
                    section = {"segment": title, "item_ids": [], "reasons": [], "blockers": []}
                    readiness["blocking_sections"].append(section)
                section["item_ids"].append(item.id)
                section["reasons"].append(f"{item.title}: awaiting human confirmation")
                section["blockers"].append({"item_id": item.id, "reason": "Awaiting human confirmation"})
        if self.visit_type != "heat_pump":
            insights = self._roof_insights()
            pending = [field for field in ("mossiness", "roof_condition")
                       if insights[field]["review_state"] in ("ai_estimate", "needs_human", "conflict")]
            if pending:
                readiness["blocking_sections"].append({
                    "segment": "Roof & Existing Solar", "item_ids": pending,
                    "reasons": [f"{field.replace('_', ' ').capitalize()}: awaiting human review" for field in pending],
                    "blockers": [{"item_id": field, "reason": "Awaiting human review"} for field in pending],
                })
        readiness["ready"] = not readiness["blocking_sections"]
        return readiness

    def flag_section(self, flag: Flag) -> str:
        if flag.code in ("listed_building", "grid_operator_check"):
            return "address"
        if flag.code in ("outdated_cabinet", "main_fuse_too_small"):
            return "electrical"
        categories = {label.category for label in self.labels if any(e.file == label.file for e in flag.evidence)}
        if categories & {"solar_thermal"} and self.visit_type == "heat_pump":
            return "heating"
        if "asbestos" in flag.text.lower() or any(c.startswith("roof") for c in categories):
            return "roof"
        for iid in flag.item_ids:
            if iid in self.by_id:
                return visit_workflow.section_for(self.by_id[iid])
        return "address"


    def state(self) -> dict:
        items = [self.item_json(i.id, self.items.get(i.id) or ItemResult(item_id=i.id))
                 for i in self.visible_items()]
        sections = visit_workflow.sections_for(self.visit_type)
        readiness = self.readiness()
        roof = self._roof_insights()
        open_keys = {i["id"] for i in items if i["review_state"] not in HUMAN}
        open_keys.update(flag_key(f) for f in self.flags if not self._is_flag_superseded(f))
        open_keys.update(field for field in ("mossiness", "roof_condition")
                         if roof[field]["review_state"] in ("needs_human", "ai_estimate", "conflict"))
        if not self.address:
            open_keys.add("address")
        return {
            "id": self.id,
            "revision": self.revision,
            "metadata": {
                "name": self.name,
                "mode": self.mode,
                "address": self.address,
                "phone": self.phone,
                "visit_type": self.visit_type,
            },
            "finished": bool(self.submitted_at and readiness["ready"]),
            "submitted_at": self.submitted_at,
            "sections": [{"id": key, "title": title} for key, title in sections.items()],
            "follow_ups": sorted(self.follow_ups & open_keys),
            "excluded_parts": sorted(self.excluded_parts),
            "lena_pending": self.lena_pending(),
            "photos": [p.name for p in self.photos],
            "photo_labels": [l.model_dump() for l in self.labels],
            "voice_notes": list(self.voice_notes),
            "transcript_label": self.transcript_label,
            "roof_insights": roof,
            "review_batches": self.pending_reviews(),
            "site_dossier": self._site_dossier_summary(),
            "checklist": {"items": items, "flags": [self.flag_json(f) for f in self.flags if self.flag_section(f) in sections]},
            "finish_readiness": readiness,
        }


PROJECTS: dict[str, Project] = {}


def _write_json(path: Path, payload: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_suffix(".tmp")
    temporary.write_text(json.dumps(payload, ensure_ascii=False), encoding="utf-8")
    temporary.replace(path)


def _save_project(p: Project) -> None:
    fields = ("name", "mode", "address", "phone", "visit_type", "transcript", "transcript_label", "voice_notes",
              "roof_overrides", "site_dossier", "batches", "finished", "revision", "review_batches",
              "photo_attachments", "evidence_attachments", "submitted_at")
    payload = {key: getattr(p, key) for key in fields}
    for key in ("items", "overrides", "lena_items"):
        payload[key] = {iid: item.model_dump(mode="json") for iid, item in getattr(p, key).items()}
    for key in ("flags", "labels", "roof_obs"):
        payload[key] = [item.model_dump(mode="json") for item in getattr(p, key)]
    for key in ("acknowledged", "replaced_photos", "follow_ups", "excluded_parts", "flagged_items"):
        payload[key] = sorted(getattr(p, key))
    payload["photos"] = [str(file) for file in p.photos]
    payload["pulled_calls"] = list(p.pulled_calls)
    _write_json(UPLOADS / p.id / "visit.json", payload)


def _restore_projects() -> None:
    import logging

    for path in sorted(UPLOADS.glob("*/visit.json"), key=lambda file: file.stat().st_mtime):
        try:
            stored = json.loads(path.read_text(encoding="utf-8"))
            project = Project(stored.pop("name"), stored.pop("mode"), stored.pop("address"),
                              stored.pop("phone"), stored.pop("visit_type", "both"))
            project.id = path.parent.name
            for key in ("items", "overrides", "lena_items"):
                setattr(project, key, {iid: ItemResult.model_validate(v) for iid, v in stored.pop(key, {}).items()})
            for key, model in (("flags", Flag), ("labels", PhotoLabel), ("roof_obs", RoofObservation)):
                setattr(project, key, [model.model_validate(v) for v in stored.pop(key, [])])
            for key in ("acknowledged", "replaced_photos", "follow_ups", "excluded_parts", "flagged_items"):
                setattr(project, key, set(stored.pop(key, [])))
            project.photos = [Path(file) for file in stored.pop("photos", [])]
            project.pulled_calls = dict.fromkeys(stored.pop("pulled_calls", []))
            project.__dict__.update(stored)
            project.flags = [f for f in project.flags if not is_answer_disagreement(f)]
            for item in project.checklist:
                result = project.items.get(item.id)
                if (item.title == "More information about the building" and result
                        and result.source_agent in ("roof", "site_geo") and result.review_state not in HUMAN):
                    project.items[item.id] = ItemResult(item_id=item.id)
            PROJECTS[project.id] = project
        except (OSError, ValueError, KeyError) as exc:
            logging.getLogger(__name__).warning("Could not restore visit %s: %s", path.parent.name, exc)


_restore_projects()


@contextmanager
def _mode(mode: str):
    old = {k: os.environ.get(k) for k in OFFLINE_VARS}
    for k in OFFLINE_VARS:
        if mode == "offline":
            os.environ[k] = "1"
        elif k == "SITE_GEO_OFFLINE":
            os.environ[k] = "0"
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


def _edit_project(endpoint):
    """Serialize writes per visit, including the stale-value check and its save."""
    @wraps(endpoint)
    def edit(pid, *args, **kwargs):
        project = _get(pid)
        with project.lock:
            project.revision += 1
            result = endpoint(pid, *args, **kwargs)
            _save_project(project)
            return result
    return edit


def _photo_path(name: str) -> Path:
    if not SAFE.match(name):
        raise HTTPException(400, f"bad file name {name!r}")
    for p in [PUBLIC_DEMO_DIR / name, IMAGES / name, SYNTHETIC / name, *UPLOADS.glob(f"*/{name}")]:
        if p.is_file():
            return p
    raise HTTPException(404, f"no photo {name}")


def _batch_delta(
    p: Project,
    *,
    source: str,
    new_photos: list[Path],
    affected: list[str],
    new_flags: list[Flag],
    rejected: list[dict],
    conflicts: list[str],
) -> dict:
    high = [f for f in new_flags if f.level == "high" and f.code != "retake_photo"]
    titles = list(dict.fromkeys(p.by_id[i].title for i in affected if i in p.by_id))
    if rejected:
        kind, title, sub = "retake", "Blurry image", rejected[0]["reason"]
    elif conflicts:
        kind = "conflict"
        title = f"{len(conflicts)} conflict" + ("s" if len(conflicts) > 1 else "")
        sub = "Sources disagree: tap to pick"
    elif high:
        kind, title, sub = "alert", high[0].text, f"{len(titles)} items · tap to review"
    else:
        segs = sorted({p.by_id[i].segment for i in affected if i in p.by_id})
        kind = "review"
        if titles:
            if source == "address":
                title = f"Address lookup · {len(titles)} filled"
            elif source == "voice":
                title = f"Voice & Transcript · {len(titles)} filled"
            else:
                title = f"{segs[0]} · {len(titles)} filled" if len(segs) == 1 else f"{len(titles)} items filled"
            sub = ", ".join(titles[:3]) + ("…" if len(titles) > 3 else "")
        else:
            title = (
                f"Address checked · nothing new"
                if source == "address"
                else f"Voice checked · nothing new"
                if source == "voice"
                else (f"{len(new_photos)} photos added" if len(new_photos) > 1 else "Photo added") + " · nothing new"
            )
            sub = "Tap to review"

    return {
        "batch_id": f"{p.id}-{p.batches}",
        "source": source,
        "photos": [n.name for n in new_photos],
        "toast_kind": kind,
        "toast_title": title,
        "toast_subtitle": sub,
        "affected_item_ids": affected,
        "new_flags": [p.flag_json(f) for f in new_flags],
        "rejected_photos": rejected,
        "new_conflicts": conflicts,
        "finish_readiness": p.readiness(),
    }


def _run_with_delta(p: Project, *, source: str, new_photos: list[Path] | None = None,
                    replaces: str = "", target: tuple[str, str] | None = None) -> dict:
    before_items = {k: item_version(v) for k, v in p.items.items()}
    before_flags = {flag_key(f) for f in p.flags}
    before_conflicts = {k for k, v in p.items.items() if v.status == "conflict"}
    before_roof = p._roof_insights()

    new_list = list(dict.fromkeys(n for n in (new_photos or []) if n.name not in p.replaced_photos))
    if replaces and new_list:
        previous = next((label.category for label in p.labels if label.file == replaces), None)
        if previous and previous not in ("other", "unknown"):
            from copilot.agents.photo_sorter.agent import sort_all

            with _run_lock, _mode(p.mode):
                incoming = sort_all(new_list)
            if not any(label.category == previous for label in incoming):
                replaces, target = "", None
    if replaces:
        if new_list and target is None:
            target = next(((iid, part) for iid, parts in p.photo_attachments.items()
                           for part, names in parts.items() if replaces in names), None)
        p.photos = [x for x in p.photos if x.name != replaces]
        p.replaced_photos.add(replaces)
        p.follow_ups.difference_update(flag_key(f) for f in p.flags if any(e.file == replaces for e in f.evidence))
        for iid, parts in p.photo_attachments.items():
            if any(replaces in names for names in parts.values()):
                for names in parts.values():
                    if replaces in names:
                        names.remove(replaces)
                p.overrides.pop(iid, None)
    p.photos += [n for n in new_list if n not in p.photos]
    p.run()
    p.apply_overrides()
    rejected_names = {e.file for f in p.flags if f.code == "retake_photo" for e in f.evidence}
    if target:
        iid, part = target
        matching = [i for i in p.checklist if i.title == p.by_id[iid].title and i.type == "Image"]
        part_index = next(j for j, field in enumerate(p.by_id[iid].parts) if field["id"] == part)
        for item in matching:
            if part_index >= len(item.parts) or item.parts[part_index].get("title") != p.by_id[iid].parts[part_index].get("title"):
                continue
            photo_part = item.parts[part_index]
            names = p.photo_attachments.setdefault(item.id, {}).setdefault(photo_part["id"], [])
            row = p.items.get(item.id)
            usable = {ref for refs in row.value.values() for ref in refs} if (
                row and row.status == "filled" and isinstance(row.value, dict)
            ) else set()
            labelled = {label.file for label in p.labels if label.category not in ("other", "unknown")}
            candidates = [n.name for n in new_list if n.name not in rejected_names and n.name not in names
                          and (not item.title.startswith("Photo of meter ") or n.name in usable or n.name not in labelled)]
            if candidates:
                # The newest direct capture takes precedence when replacing a full slot.
                names[:] = [*candidates, *names][:photo_part.get("maxAttachments", 10)]
                p.overrides.pop(item.id, None)
    p.apply_photo_attachments()
    p.apply_reported_conflicts()

    p.batches += 1
    p.finished = False

    new_names = {n.name for n in new_list}
    # Verify-AI toast delta only contains concrete AI predictions or conflicts to confirm/dismiss —
    # never push empty "Unfilled" rows into the Verify AI toast dialog.
    affected = [
        k for k, v in p.items.items()
        if item_version(v) != before_items.get(k) and k in p.by_id
        and p.by_id[k].type != "Image" and p.by_id[k].title not in visit_workflow.AUTOMATIC_CHECK_ITEMS
        and (v.status in ("conflict", "needs_human") or (v.status == "filled" and v.value is not None))
    ]
    new_flags = [f for f in p.flags if flag_key(f) not in before_flags]
    rejected = []
    for f in p.flags:
        if f.code == "retake_photo":
            for e in f.evidence:
                if (e.file in new_names and flag_key(f) not in before_flags
                        and e.file not in {r["file"] for r in rejected}):
                    lab = next((l for l in p.labels if l.file == e.file), None)
                    rejected.append({
                        "file": e.file,
                        "reason": f.text,
                        "flag_key": flag_key(f),
                        "quality_issues": lab.quality_issues if lab else [],
                    })
    conflicts = [k for k, v in p.items.items() if v.status == "conflict" and k not in before_conflicts]
    delta = _batch_delta(
        p,
        source=source,
        new_photos=new_list,
        affected=affected,
        new_flags=new_flags,
        rejected=rejected,
        conflicts=conflicts,
    )
    after_roof = p._roof_insights()
    delta["review_roof"] = any(
        after_roof[key] != before_roof[key] and after_roof[key]["review_state"] in ("ai_estimate", "needs_human")
        for key in ("mossiness", "roof_condition")
    )
    claimed = set(affected)
    older = p.pending_reviews()
    for batch in older:
        batch["affected_item_ids"] = [iid for iid in batch["affected_item_ids"] if iid not in claimed]
        if delta["review_roof"]:
            batch["review_roof"] = False
    p.review_batches = [delta, *older]
    return {**p.state(), "batch_delta": delta}


# ---------------------------------------------------------------- system status
@app.get("/api/system-status")
def system_status():
    return {
        "openai_configured": bool(os.getenv("OPENAI_API_KEY")),
        "maps_live": bool(os.getenv("GOOGLE_MAPS_API_KEY")),
        "elevenlabs_configured": bool(os.getenv("ELEVENLABS_API_KEY")),
        "mia_configured": bool(os.getenv("ELEVENLABS_AGENT_ID") and os.getenv("ELEVENLABS_API_KEY")),
        "default_mode": "live" if os.getenv("OPENAI_API_KEY") else "offline",
        "guide_live": bool(os.getenv("ELEVENLABS_GUIDE_AGENT_ID")),
    }


# ---------------------------------------------------------------- projects
class NewProject(BaseModel):
    name: str = "New customer"
    address: str = ""
    manual_address: bool = False
    phone: str = ""
    mode: Optional[Literal["offline", "live"]] = None
    visit_type: visit_workflow.VisitType = "both"


@app.get("/api/projects")
def list_projects():
    out = []
    for p in reversed(list(PROJECTS.values())):
        values = {iid: r.value for iid, r in p.items.items() if r.status == "filled"}
        visible = {}
        for it in p.checklist:
            if it.type != "Image" and it.title not in visit_workflow.AUTOMATIC_CHECK_ITEMS and is_visible(it, values, p.by_id):
                result = p.items.get(it.id)
                if it.title not in visible or (result and result.status == "conflict"):
                    visible[it.title] = result
        filled = sum(r is not None and r.status == "filled" for r in visible.values())
        verified = sum(r is not None and r.status == "filled" and r.review_state in HUMAN for r in visible.values())
        conflicts = sum(r is not None and r.status == "conflict" for r in visible.values())
        needs_human = sum(r is not None and r.status == "needs_human" for r in visible.values())
        out.append({
            "id": p.id,
            "name": p.name,
            "visit_type": p.visit_type,
            "lena_pending": len(p.lena_pending()),
            "submitted_at": p.submitted_at,
            "address": p.address,
            "mode": p.mode,
            "finished": bool(p.submitted_at and p.readiness()["ready"]),
            "filled": filled,
            "verified": verified,
            "review": filled - verified + conflicts + needs_human,
            "has_house_preview": _has_house_geometry(p.site_dossier),
            "total": len(visible),
            "conflicts": conflicts,
        })
    return out


@app.post("/api/projects")
def create(req: NewProject):
    mode = req.mode or ("live" if os.getenv("OPENAI_API_KEY") else "offline")
    if mode == "live" and not os.getenv("OPENAI_API_KEY"):
        raise HTTPException(503, "Live photo analysis requires OPENAI_API_KEY.")
    p = Project(req.name, mode, phone=req.phone, visit_type=req.visit_type)
    if req.address.strip():
        _apply_address(p, req.address, req.manual_address)
        state = _run_with_delta(p, source="address")
    else:
        p.run()
        state = p.state()
    _save_project(p)
    PROJECTS[p.id] = p
    return state


@app.get("/api/projects/{pid}")
def get(pid: str):
    p = _get(pid)
    with p.lock:
        return p.state()


class MetadataUpdate(BaseModel):
    name: Optional[str] = None
    phone: Optional[str] = None
    visit_type: Optional[visit_workflow.VisitType] = None


@app.patch("/api/projects/{pid}/metadata")
@_edit_project
def update_metadata(pid: str, req: MetadataUpdate):
    p = _get(pid)
    if req.name is not None and req.name.strip():
        p.name = req.name.strip()
    if req.phone is not None:
        p.phone = req.phone.strip()
    if req.visit_type and req.visit_type != p.visit_type:
        p.set_visit_type(req.visit_type)
        return _run_with_delta(p, source="scope")
    return p.state()


class AddressRequest(BaseModel):
    address: str
    manual: bool = False


@app.post("/api/projects/{pid}/address")
@_edit_project
def set_address(pid: str, req: AddressRequest):
    p = _get(pid)
    _apply_address(p, req.address, req.manual)
    return _run_with_delta(p, source="address")


def _apply_address(p: Project, address: str, manual: bool):
    addr = " ".join(address.split())
    if len(addr) < 3:
        raise HTTPException(400, "address must be at least 3 characters")
    if manual:
        p.address = addr
        p.follow_ups.discard("address")
        p.site_dossier = {
            "address": addr, "geo": {"formatted": addr}, "geocode_status": "manual", "mode": "manual", "items": [],
        }
        p.overrides = {iid: item for iid, item in p.overrides.items()
                       if not any(ev.type == "geo" for ev in item.evidence)}
        return
    with _run_lock, _mode(p.mode):
        dossier = fetch_dossier_sync(addr)
    geo = (dossier or {}).get("geo") or {}
    suggestion = (dossier or {}).get("address_suggestion")
    geocode = ((dossier or {}).get("raw") or {}).get("geocode") or {}
    if geocode:
        has_number = any("street_number" in component.get("types", []) for component in geocode.get("address_components", []))
        if geocode.get("partial_match") and has_number:
            suggestion = geo.get("formatted")
        if geocode.get("partial_match") or not has_number:
            geo = {}
    if suggestion:
        raise HTTPException(422, detail={
            "message": "Maps found a similar address. Check the suggestion before using it.",
            "address_suggestion": suggestion,
        })
    if not geo.get("formatted"):
        if (dossier or {}).get("geocode_status") == "unavailable":
            raise HTTPException(503, "Address lookup is temporarily unavailable. Try again.")
        raise HTTPException(422, "Address not found. Check the street number, postcode, and city.")
    saved = dossier.get("address", addr)
    if p.address != saved:
        p.overrides = {iid: item for iid, item in p.overrides.items()
                       if not any(ev.type == "geo" for ev in item.evidence)}
    p.address = saved
    p.follow_ups.discard("address")
    p.site_dossier = dossier


@app.get("/api/projects/{pid}/dossier")
def get_project_dossier(pid: str, preview: bool = False):
    p = _get(pid)
    if preview:
        return _house_preview_data(p)[0]
    if not p.site_dossier and p.address:
        with _run_lock, _mode(p.mode):
            p.site_dossier = fetch_dossier_sync(p.address)
    if not p.site_dossier:
        raise HTTPException(404, "no address dossier yet")
    return p.site_dossier


def _has_house_geometry(dossier: dict | None) -> bool:
    raw = (dossier or {}).get("raw") or {}
    return bool(raw.get("lod2_3d") or raw.get("model3d"))


# Example house (public LoD2 geometry, LDBV CC BY 4.0), shown until a visit's address has a 3D model of its own.
DEFAULT_HOUSE = json.loads((Path(__file__).with_name("default_house.json")).read_text(encoding="utf-8"))
DEFAULT_HOUSE_VERSION = "sample-" + hashlib.sha256(json.dumps(DEFAULT_HOUSE, sort_keys=True).encode()).hexdigest()[:12]


def _house_preview_data(project: Project) -> tuple[dict, str]:
    """Send the selected geometry, excluding neighbouring roofs and large image layers; the example house when there is none."""
    with project.lock:
        dossier = project.site_dossier
        cached = project._house_preview
        if cached is not None and cached[0] is dossier:
            return cached[1], cached[2]
        source = dossier or {}
        raw = source.get("raw") or {}
        lod = raw.get("lod2_3d") or {}
        target = next((building for building in lod.get("buildings", []) if building["id"] == lod.get("target_id")), None)
        facade = raw.get("facade") or {}
        geometry = None
        if target:
            geometry = {"lod2_3d": {"target_id": target["id"], "ground_z": lod["ground_z"], "buildings": [target]},
                        "facade": facade}
        elif raw.get("model3d"):
            model = {key: value for key, value in raw["model3d"].items() if key != "rgb"}
            geometry = {"model3d": model, "facade": facade}
        payload = None
        version = ""
        if geometry is not None:
            geometry["buildings"] = {"building": (raw.get("buildings") or {}).get("building")}
            geo = source.get("geo") or {}
            payload = {"geo": {"lat": geo.get("lat"), "lng": geo.get("lng")}, "raw": geometry}
            version = hashlib.sha256(json.dumps(payload, sort_keys=True).encode()).hexdigest()[:16]
        else:
            payload, version = DEFAULT_HOUSE, DEFAULT_HOUSE_VERSION
        project._house_preview = (dossier, payload, version)
        return payload, version


@app.get("/api/house-preview.js", include_in_schema=False)
def house_preview_js():
    return FileResponse(ROOT / "web" / "house-preview.js", media_type="text/javascript")


def _house_preview(project: Project) -> HTMLResponse:
    _, digest = _house_preview_data(project)
    revision = (ROOT / "web" / "viewer3d.js").stat().st_mtime_ns
    options = json.dumps({"id": project.id, "version": f"{digest}-{revision}",
                          "url": f"/api/projects/{project.id}/dossier?preview=1"})
    return HTMLResponse(f"""<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Property model</title>
<script type="importmap">{{"imports":{{"three":"/vendor/three/build/three.module.js","three/addons/":"/vendor/three/examples/jsm/"}}}}</script>
<style>
  html,body{{height:100%;margin:0;overflow:hidden;font:13px system-ui,sans-serif;color:#666675}}
  body{{display:flex;flex-direction:column}}
  main{{position:relative;flex:1;min-height:0;display:grid;place-items:center}}
  canvas,img{{position:absolute;inset:0;width:100%;height:100%;display:block;object-fit:contain}}
  #status{{position:relative;margin:1rem;text-align:center}}
  footer{{padding:.2rem .65rem .38rem;text-align:right;font-size:10px}}
  footer:empty{{display:none}}
</style>
</head>
<body>
  <main><p id="status" role="status">Loading property model…</p></main>
  <footer></footer>
  <script type="module">
    import {{ showHousePreview }} from "/api/house-preview.js";
    showHousePreview({options});
  </script>
</body>
</html>""", headers={"Cache-Control": "no-cache"})


@app.get("/api/projects/{pid}/view3d", response_class=HTMLResponse)
def get_project_view3d(pid: str, mode: str = "faces", compact: int = 1, preview: bool = False):
    """Focused Reonic embed of Stefano's Three.js LoD2 / Solar DSM / roof3d viewer."""
    project = _get(pid)
    if preview:
        return _house_preview(project)
    safe_mode = mode if mode in ("photo", "faces", "sun", "dims", "model") else "faces"
    faces_css = "display:none" if compact else "display:block;padding:8px 10px;background:#fff;border-top:1px solid #e1e1e5;font-size:11.5px;overflow-x:auto"
    html = f"""<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<script type="importmap">{{"imports":{{"three":"/vendor/three/build/three.module.js","three/addons/":"/vendor/three/examples/jsm/"}}}}</script>
<style>
  *{{box-sizing:border-box;margin:0;padding:0}}
  body{{font-family:-apple-system,BlinkMacSystemFont,"Segoe UI","Helvetica Neue",Arial,sans-serif;background:#f7f7f8;color:#1c1d21;overflow-wrap:anywhere}}
  body.compact{{display:flex;flex-direction:column;height:100dvh}}
  .bar{{display:flex;gap:6px;flex-wrap:wrap;align-items:center;padding:8px 10px;background:#fff;border-bottom:1px solid #e1e1e5}}
  .bar[hidden]{{display:none}}
  .modes{{display:flex;gap:5px;flex-wrap:wrap;align-items:center;width:100%}}
  .modes button{{min-height:36px;border:1px solid #e1e1e5;background:#f3f4f6;color:#1c1d21;font-family:inherit;font-size:12px;font-weight:600;line-height:1.25;padding:6px 10px;border-radius:999px;cursor:pointer}}
  .modes button:focus-visible{{outline:2px solid #374ce7;outline-offset:2px}}
  .modes button.on,#v3dPv.on{{background:#eaf0fe;border-color:#ccd9f1;color:#374ce7}}
  #v3d{{position:relative;height:clamp(7rem,calc(100dvh - 7rem),20rem);width:100%;background:#f3f4f6}}
  body.compact #v3d{{height:auto;flex:1;min-height:8rem}}
  #v3d.unavailable{{height:auto;min-height:4rem}}
  #v3d canvas{{display:block;width:100%;height:100%}}
  #v3dtip{{display:none;position:absolute;z-index:5;pointer-events:none;max-width:calc(100% - 1rem);background:rgba(28,29,33,.93);color:#fff;padding:6px 10px;border-radius:10px;font-size:11.5px;font-weight:700}}
  .v3dnote{{position:absolute;left:8px;bottom:6px;max-width:calc(100% - 16px);font-size:11px;font-weight:700;color:#1c1d21;background:rgba(255,255,255,.88);padding:3px 8px;border-radius:9px;pointer-events:none}}
  .legend{{display:flex;flex-wrap:wrap;gap:10px;padding:7px 10px;font-size:11px;font-weight:600;color:#666675;background:#fff;border-top:1px solid #e1e1e5}}
  .dot{{display:inline-block;width:8px;height:8px;border-radius:50%;margin-right:4px}}
  #v3dfaces{{{faces_css}}}
  .ftab{{width:100%;border-collapse:collapse;font-size:11.5px;color:#1c1d21}}
  .ftab th{{text-align:left;padding:5px 6px;border-bottom:1px solid #e1e1e5;font-size:10.5px;text-transform:uppercase;color:#666675}}
  .ftab td{{padding:5px 6px;border-bottom:1px solid #e1e1e5;font-weight:600}}
  .facerow.hot{{background:#eaf0fe}}
  .cap{{margin-top:6px;font-size:10.5px;color:#666675}}
  .msg{{padding:28px;text-align:center;font-weight:700;font-size:13px;color:#666675}}
  .msg.loading::before{{content:"";display:inline-block;width:16px;height:16px;margin-right:8px;vertical-align:middle;border:2px solid #ccd9f1;border-top-color:#374ce7;border-radius:50%;animation:spin .85s linear infinite}}
  @keyframes spin{{to{{transform:rotate(360deg)}}}}
  @media(prefers-reduced-motion:reduce){{.msg.loading::before{{animation:none}}}}
  .legend:empty{{display:none}}
  body.compact .legend{{display:none}}
  #v3d > .msg{{position:absolute;inset:0 0 auto;pointer-events:none}}
  #v3d.unavailable > .msg{{position:static}}
</style>
</head>
<body class="{'compact' if compact else ''}">
  <div class="bar" hidden><div class="modes">
    <button data-mode="photo" class="on">Realistic</button>
    <button data-mode="faces">Roof faces</button>
    <button data-mode="sun">Sun yield</button>
    <button data-mode="dims" class="r3d" style="display:none">Dimensions</button>
    <button data-mode="model" class="r3d" style="display:none">3D + PV</button>
    <button id="v3dPv" style="display:none">PV modules</button>
    <span style="flex:1"></span>
    <button id="v3dTop">Top</button>
    <button id="v3dReset">Reset</button>
  </div></div>
  <div id="v3d"><div id="v3dtip"></div><p class="msg loading" role="status">Loading 3D roof model…</p><span class="v3dnote" hidden>Drag to rotate · Pinch or scroll to zoom</span></div>
  <div class="legend" id="v3dleg"></div>
  <div id="v3dfaces"></div>
  <script type="module">
    const STOPS = [[22,132,74],[232,160,20],[86,112,150]];
    function azRGB(az){{
      const t = Math.abs(((az - 180 + 540) % 360) - 180) / 180;
      const [a,b,u] = t < 0.5 ? [STOPS[0],STOPS[1],t/0.5] : [STOPS[1],STOPS[2],(t-0.5)/0.5];
      return a.map((v,i)=>Math.round(v+(b[i]-v)*u));
    }}
    const viewer = document.querySelector("#v3d");
    const status = viewer.querySelector(".msg");
    const toolbar = document.querySelector(".bar");
    function unavailable(message) {{
      viewer.classList.add("unavailable");
      toolbar.hidden = true;
      viewer.replaceChildren(status);
      status.classList.remove("loading");
      status.textContent = message;
    }}
    (async () => {{
      try {{
        const r = await fetch("/api/projects/{pid}/dossier");
        if (!r.ok) {{ unavailable("Pin an address first."); return; }}
        const d = await r.json();
        if (!(d.raw?.model3d || d.raw?.lod2_3d)) {{
          unavailable("A 3D roof model is unavailable for this address.");
          return;
        }}
        await import("/viewer3d.js");
        if (d.raw?.roof3d) {{
          document.querySelectorAll(".modes .r3d").forEach((el) => {{ el.style.display = ""; }});
        }}
        await window.show3d(d, azRGB);
        status.remove();
        toolbar.hidden = false;
        viewer.querySelector(".v3dnote").hidden = false;
        const want = {json.dumps(safe_mode)};
        const btn = document.querySelector('.modes button[data-mode="' + want + '"]');
        if (btn && btn.style.display !== "none") btn.click();
      }} catch {{
        unavailable("The 3D preview could not load. Roof measurements are still available in the visit.");
      }}
    }})();
  </script>
</body>
</html>"""
    return HTMLResponse(html)


# ---------------------------------------------------------------- photo & multimodal ingest
def _parse_transcript(text: str) -> dict:
    try:
        payload = json.loads(text)
    except (ValueError, UnicodeError) as exc:
        raise ValueError("Invalid transcript JSON") from exc
    segments = payload.get("segments") if isinstance(payload, dict) else None
    if not isinstance(segments, list) or not segments or any(
        not isinstance(segment, dict) or not isinstance(segment.get("text"), str)
        for segment in segments
    ) or not any(segment["text"].strip() for segment in segments):
        raise ValueError("A transcript needs a non-empty segments list with text in each segment")
    return payload


def _save_photo(pid: str, name: str, data: bytes) -> Path:
    ext = Path(name).suffix.lower()
    if ext not in (".jpg", ".jpeg", ".png"):
        raise ValueError("Choose a JPEG, PNG, or Reonic transcript JSON")
    try:
        with Image.open(BytesIO(data), formats=["JPEG" if ext in (".jpg", ".jpeg") else "PNG"]) as image:
            image.verify()
        with Image.open(BytesIO(data)) as image:
            image.load()
    except (UnidentifiedImageError, OSError, SyntaxError, Image.DecompressionBombError) as exc:
        raise ValueError("Image is empty, corrupt, or does not match its file extension") from exc

    for folder in (PUBLIC_DEMO_DIR, IMAGES, SYNTHETIC):
        known = folder / name
        if SAFE.fullmatch(name) and known.is_file() and known.read_bytes() == data:
            return known
    folder = UPLOADS / pid
    folder.mkdir(parents=True, exist_ok=True)
    name = hashlib.sha256(data).hexdigest()[:24]
    dest = folder / f"{pid}_{name}{ext}"
    if not dest.exists():
        dest.write_bytes(data)
    return dest


@app.post("/api/projects/{pid}/ingest")
@_edit_project
def ingest(
    pid: str,
    files: list[UploadFile] = File(default=[]),
    demo_photos: str = Form("[]"),
    replaces: str = Form(""),
    voice_note: str = Form(""),
    transcript_preset: str = Form(""),
    transcript_json: str = Form(""),
    target_item_id: str = Form(""),
    target_part_id: str = Form(""),
):
    p = _get(pid)
    target = None
    if target_item_id:
        item = p.by_id.get(target_item_id)
        if not item or item.type != "Image" or target_part_id not in {part["id"] for part in item.parts}:
            raise HTTPException(400, "Choose a checklist photo slot")
        target = (item.id, target_part_id)
    try:
        demo = json.loads(demo_photos)
        if not isinstance(demo, list) or not all(isinstance(name, str) for name in demo):
            raise ValueError()
    except ValueError as exc:
        raise HTTPException(400, "Invalid demo photo selection") from exc
    new = [_photo_path(name) for name in demo]
    filenames = [(path.name, path) for path in new]
    rejected: list[dict] = []
    transcript = None
    transcript_label = None

    for f in files:
        name = Path(f.filename or "Untitled").name
        data = f.file.read()
        try:
            if Path(name).suffix.lower() == ".json" and not target:
                if transcript is not None or transcript_preset or transcript_json:
                    raise ValueError("Upload one transcript per selection")
                transcript = _parse_transcript(data.decode("utf-8-sig"))
                transcript_label = name
                continue
            photo = _save_photo(pid, name, data)
            if photo.name in p.replaced_photos or photo.name == replaces:
                raise ValueError("This photo was already replaced. Choose a new photo")
            new.append(photo)
            filenames.append((name, photo))
        except (ValueError, UnicodeError) as exc:
            rejected.append({"file": name, "reason": str(exc)})

    if transcript_preset:
        transcript = _load_transcript_preset(transcript_preset.strip())
        transcript_label = transcript_preset.strip()
    if transcript_json.strip():
        try:
            transcript = _parse_transcript(transcript_json)
        except ValueError as exc:
            raise HTTPException(400, str(exc)) from exc

    ignored = p.replaced_photos | ({replaces} if replaces else set())
    for name, photo in filenames:
        if photo.name in ignored:
            rejected.append({"file": name, "reason": "This photo was already replaced. Choose a new photo"})
    filenames = [(name, photo) for name, photo in filenames if photo.name not in ignored]
    new = [photo for _, photo in filenames]

    added_text = bool(voice_note.strip() or transcript is not None)
    if not new and not added_text:
        if rejected:
            return {**p.state(), "batch_delta": None,
                    "upload": {"accepted": [], "rejected": rejected}}
        raise HTTPException(400, "Choose a photo or Reonic transcript JSON")

    if transcript is not None:
        p.transcript = transcript
        p.transcript_label = transcript_label or transcript.get("meetingName") or "Uploaded transcript"
    if voice_note.strip():
        p.voice_notes.append(voice_note.strip())

    source = "voice" if added_text and not new else ("photo" if len(new) == 1 and not added_text else "photos_bulk")
    result = _run_with_delta(p, source=source, new_photos=new, replaces=replaces if new else "", target=target)
    if transcript is not None and p.mode == "offline" and not any(
        ev.type == "transcript" for item in p.items.values() for ev in item.evidence
    ):
        result["transcript_notice"] = "Transcript saved. Offline mode has no cached answers for this transcript."
    result["upload"] = {
        "accepted": [name for name, _ in filenames] + ([transcript_label] if transcript_label else []),
        "rejected": rejected,
    }
    return result


# ---------------------------------------------------------------- voice, audio & transcripts (Harismitha)
def _transcript_candidates() -> dict[str, Path]:
    out: dict[str, Path] = {}
    for p in [
        Path("eval/calls/transcript-1.json"),
        Path("eval/cases/case_03_hot_water_conflict/transcript.json"),
    ]:
        if p.is_file():
            key = "case_03_hot_water_conflict.json" if "case_03" in str(p) else p.name
            out[key] = p
    tdir = Path("data/transcripts")
    if tdir.is_dir():
        for p in sorted(tdir.glob("*.json")):
            out[p.name] = p
    return out


def _load_transcript_preset(name: str) -> dict:
    cands = _transcript_candidates()
    if name not in cands:
        raise HTTPException(404, f"unknown transcript preset {name!r}")
    return json.loads(cands[name].read_text(encoding="utf-8"))


@app.get("/api/demo-transcripts")
def demo_transcripts():
    out = []
    for name, path in _transcript_candidates().items():
        try:
            data = json.loads(path.read_text(encoding="utf-8"))
            segs = data.get("segments") or []
            out.append({
                "id": name,
                "title": data.get("meetingName") or name,
                "segments": len(segs),
                "preview": (segs[0].get("text", "")[:90] + "…") if segs else "",
            })
        except Exception:  # noqa: BLE001
            continue
    return out


@app.post("/api/projects/{pid}/voice")
@_edit_project
def ingest_voice(
    pid: str,
    voice_note: str = Form(""),
    transcript_preset: str = Form(""),
    transcript_json: str = Form(""),
    audio: UploadFile | None = File(default=None),
):
    p = _get(pid)
    changed = False

    if audio is not None:
        ext = Path(audio.filename or "note.m4a").suffix.lower() or ".m4a"
        folder = UPLOADS / pid
        folder.mkdir(parents=True, exist_ok=True)
        dest = folder / f"audio_{uuid.uuid4().hex[:8]}{ext}"
        dest.write_bytes(audio.file.read())
        try:
            from copilot.agents.voice.agent import transcribe
            text = transcribe(str(dest))
            if text.strip():
                p.voice_notes.append(text.strip())
                changed = True
        except Exception as exc:
            raise HTTPException(502, f"Audio transcription failed: {exc}") from exc

    if voice_note.strip():
        p.voice_notes.append(voice_note.strip())
        changed = True

    if transcript_preset.strip():
        p.transcript = _load_transcript_preset(transcript_preset.strip())
        p.transcript_label = transcript_preset.strip()
        changed = True

    if transcript_json.strip():
        try:
            p.transcript = json.loads(transcript_json)
            p.transcript_label = p.transcript.get("meetingName") or "Uploaded transcript"
            changed = True
        except json.JSONDecodeError as exc:
            raise HTTPException(400, f"invalid transcript JSON: {exc}") from exc

    if not changed:
        raise HTTPException(400, "provide voice_note, audio, transcript_preset, or transcript_json")

    return _run_with_delta(p, source="voice")


# ---------------------------------------------------------------- Lena / Mia Follow-up Agent (Harismitha)
@app.get("/api/projects/{pid}/lena/session")
@app.get("/api/projects/{pid}/mia")
def get_lena_session(pid: str):
    from copilot.agents.voice.assistant import dynamic_variables, open_questions

    p = _get(pid)
    out = ChecklistOutput(items=p.items, flags=p.flags, photos=p.labels)
    qs = open_questions(out, p.checklist)
    dv = dynamic_variables(out, p.checklist, visit_name=p.name)

    # Build deduplicated open + conflicted items so Lena can tidy up anything blocking Finish
    open_items: list[dict[str, Any]] = []
    seen_titles: set[str] = set()
    for it in p.visible_items():
        if it.type == "Image" or it.title in seen_titles or it.title in visit_workflow.AUTOMATIC_CHECK_ITEMS:
            continue
        cur = p.items.get(it.id)
        status = cur.status if cur else "missing"
        is_conflict = status == "conflict"
        is_missing = status == "missing" and (it.required or it.id in p.follow_ups)
        is_needs_human = status == "needs_human" and (cur is None or cur.value is None)
        if not (is_conflict or is_missing or is_needs_human):
            continue
        seen_titles.add(it.title)
        open_items.append({
            "id": it.id,
            "title": it.title,
            "type": it.type,
            "options": [o for o in (it.options or []) if o],
            "status": status,
            "note": cur.note if cur else None,
        })

    return {
        "name": "Lena",
        "questions": qs,
        "open_items": open_items,
        "open": str(len(open_items) or len(qs)),
        "variables": {k: str(v) for k, v in dv.items()},
        "dynamic_variables": dv,
        "agent_id": os.getenv("ELEVENLABS_AGENT_ID") or None,
        "live_enabled": bool(os.getenv("ELEVENLABS_AGENT_ID") and os.getenv("ELEVENLABS_API_KEY")),
    }


class LenaAnswerIn(BaseModel):
    item_id: Optional[str] = None
    question: str
    answer: str


class LenaPullRequest(BaseModel):
    conversation_id: Optional[str] = None
    turns: Optional[list[dict[str, str]]] = None
    answers: Optional[list[LenaAnswerIn]] = None
    item_ids: Optional[list[str]] = None


@app.post("/api/projects/{pid}/lena/pull")
@_edit_project
def pull_lena_call(pid: str, req: LenaPullRequest):
    from copilot.agents.voice import assistant, call_answers

    p = _get(pid)
    cid = (req.conversation_id or "").strip()
    turns: list[dict[str, str]] = list(req.turns or [])

    if cid:
        if cid in p.pulled_calls:
            return {**p.state(), "batch_delta": next((b for b in p.review_batches if b["source"] == "lena"), None)}
        if not (os.getenv("ELEVENLABS_API_KEY") and os.getenv("ELEVENLABS_AGENT_ID")):
            raise HTTPException(503, "ELEVENLABS_API_KEY and ELEVENLABS_AGENT_ID required for live pull")
        if not assistant.conversation_done(cid):
            return JSONResponse({"pending": True, "conversation_id": cid}, status_code=202)
        turns = assistant.fetch_turns(cid)

    selected = None if req.item_ids is None else set(req.item_ids)
    # Interactive in-app follow-up answers (works both with and without ElevenLabs keys)
    if req.answers:
        for a in req.answers:
            ans = a.answer.strip()
            if not ans:
                continue
            turns.append({"role": "agent", "message": a.question.strip()})
            turns.append({"role": "user", "message": ans})
            if a.item_id and a.item_id in p.by_id and (selected is None or a.item_id in selected):
                target = p.by_id[a.item_id]
                options = {value.casefold(): value for value in target.options if value}
                if target.type in ("Radio", "Checkbox"):
                    supplied = re.split(r",|\s+and\s+", ans) if target.type == "Checkbox" else [ans]
                    options_found = [options.get(value.strip().casefold()) for value in supplied]
                    val: Any = (options_found if target.type == "Checkbox" else options_found[0]) if all(options_found) else None
                else:
                    val = ans
                twins = [i.id for i in p.checklist if i.title == target.title and i.type == target.type]
                for iid in twins or [a.item_id]:
                    if val is not None or iid not in p.overrides:
                        p.lena_items[iid] = ItemResult(
                            item_id=iid,
                            value=val,
                            status="filled" if val is not None else "needs_human",
                            confidence=0.90 if val is not None else 0.4,
                            review_state="ai_estimate" if val is not None else None,
                            note=None if val is not None else f"Customer said “{ans}”. Choose the applicable checklist option.",
                            source_agent="lena",
                            evidence=[Evidence(type="voice_note", quote=f"{a.question.strip()} → {ans}", source_agent="lena")],
                        )

    if not turns:
        raise HTTPException(400, "conversation_id, turns, or answers required")

    if not req.answers and p.mode == "live":
        follow_up_items = [i for i in p.checklist if selected is None or i.id in selected]
        extra, _ = call_answers.from_call(turns, follow_up_items, include_voice=True)
        for result in extra:
            if result.value is not None or result.item_id not in p.overrides:
                p.lena_items[result.item_id] = result.model_copy(update={
                    "review_state": "ai_estimate" if result.status == "filled" else None,
                    "source_agent": "lena",
                    "evidence": [e.model_copy(update={"source_agent": "lena"}) for e in result.evidence],
                })

    res = _run_with_delta(p, source="lena")
    if res["batch_delta"]["affected_item_ids"]:
        n_unique = len({p.by_id[i].title for i in res["batch_delta"]["affected_item_ids"] if i in p.by_id})
        res["batch_delta"]["toast_title"] = f"Lena · {n_unique} filled"
    if cid:
        p.pulled_calls[cid] = None
    return res


@app.get("/api/projects/{pid}/mia/widget", response_class=HTMLResponse)
def get_mia_widget(pid: str):
    from copilot.agents.voice.assistant import dynamic_variables, widget_html

    p = _get(pid)
    agent_id = os.getenv("ELEVENLABS_AGENT_ID")
    if not agent_id:
        return HTMLResponse("<p style='font-family:sans-serif;padding:16px'>ELEVENLABS_AGENT_ID not configured in .env</p>")
    out = ChecklistOutput(items=p.items, flags=p.flags, photos=p.labels)
    dv = dynamic_variables(out, p.checklist, visit_name=p.name)
    return HTMLResponse(
        f"<!doctype html><html><body style='margin:0;background:#f3f4f6;display:grid;place-items:center;min-height:100vh'>"
        f"{widget_html(dv, agent_id)}</body></html>"
    )


class MiaAnswerRequest(BaseModel):
    question: Optional[str] = None
    answer: Optional[str] = None
    conversation_id: Optional[str] = None


@app.post("/api/projects/{pid}/mia/answer")
@_edit_project
def submit_mia_answer(pid: str, req: MiaAnswerRequest):
    p = _get(pid)
    if req.conversation_id:
        from copilot.agents.voice.assistant import fetch_conversation
        notes = fetch_conversation(req.conversation_id)
        if not notes:
            raise HTTPException(400, "No Q/A found in conversation")
        p.voice_notes.extend(notes)
    elif req.question and req.answer and req.answer.strip():
        p.voice_notes.append(f"Q: {req.question.strip()}\nA: {req.answer.strip()}")
    else:
        raise HTTPException(400, "question + answer or conversation_id required")
    return _run_with_delta(p, source="voice")


# ---------------------------------------------------------------- roof 3D insight review & checklist review
class RoofSubReview(BaseModel):
    field: Literal["mossiness", "roof_condition"]
    action: Literal["confirm", "override", "dismiss", "flag_conflict"]
    value: Optional[str] = None
    expected: dict | None = None


@app.post("/api/projects/{pid}/roof/review")
@_edit_project
def review_roof_sub(pid: str, req: RoofSubReview):
    p = _get(pid)
    cur = p._roof_insights()[req.field]
    if req.expected is not None and req.expected != cur:
        raise HTTPException(409, "This roof assessment changed. Review the current value before saving again.")
    if req.action == "flag_conflict":
        if not (cur["value"] or cur.get("evidence")):
            raise HTTPException(422, "Choose an assessment to flag")
        p.roof_overrides[req.field] = {"flagged": True}
        p.follow_ups.discard(req.field)
        p.finished = False
        return p.state()
    if req.action == "dismiss":
        p.roof_overrides[req.field] = {"value": None, "review_state": None, "dismissed": True}
        return p.state()
    if req.action == "confirm" and cur["review_state"] in ("needs_human", "conflict"):
        raise HTTPException(422, "Choose a roof assessment before confirming")
    val = req.value if req.action == "override" else cur["value"]
    if not val:
        raise HTTPException(400, "value required")
    state = "corrected_by_user" if (req.action == "override" and val != cur["value"]) else "confirmed_by_user"
    p.roof_overrides[req.field] = {"value": val, "review_state": state}
    p.follow_ups.discard(req.field)
    return p.state()


class Review(BaseModel):
    action: Literal["confirm", "override", "dismiss", "skip", "acknowledge_flag", "append_note", "flag_conflict"]
    item_id: Optional[str] = None
    value: Any = None
    expected_version: Optional[str] = None
    flag_key: Optional[str] = None
    note_item_id: Optional[str] = None
    note_text: Optional[str] = None


def _check_version(cur: ItemResult, expected: str | None) -> None:
    if expected is not None and expected != item_version(cur):
        raise HTTPException(409, "This field changed since you opened it. Review the current value before saving again.")


def _check_review_value(item: FlatItem, value: Any) -> None:
    if item.title == "Customer's date of birth":
        try:
            if not isinstance(value, str) or not re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}", value):
                raise ValueError()
            if date.fromisoformat(value) > date.today():
                raise ValueError()
        except ValueError as exc:
            raise HTTPException(422, "Enter a valid date of birth on or before today") from exc
    if item.type == "Freetext" and (not isinstance(value, str) or not value.strip()):
        raise HTTPException(422, "Enter a value before saving")


def _apply_review(p: Project, req: Review) -> None:
    if req.action in ("confirm", "override", "dismiss", "flag_conflict"):
        item = p.by_id.get(req.item_id)
        if item is None:
            raise HTTPException(400, "unknown item")
        cur = p.items.get(item.id) or ItemResult(item_id=item.id)
        _check_version(cur, req.expected_version)
        if req.action == "flag_conflict":
            if (item.type == "Image" or item.title in visit_workflow.AUTOMATIC_CHECK_ITEMS
                    or not (source_answers(cur) or cur.evidence)):
                raise HTTPException(422, "Choose an answer to flag")
            p.flagged_items.add(item.id)
            p.follow_ups.discard(item.id)
            p.apply_reported_conflicts()
            return
        if req.action == "dismiss" and (cur.review_state in HUMAN or cur.status in ("conflict", "needs_human")):
            raise HTTPException(422, "Resolve the open check or edit the verified value")
        if req.action == "confirm" and (cur.status != "filled" or cur.value in (None, "", [], {})):
            raise HTTPException(422, "Review the evidence and supply a usable value first")
        if req.action == "override" and item.type == "Image":
            raise HTTPException(422, "Use the photo slot to attach evidence")
        value = req.value if req.action == "override" else cur.value
        if req.action != "dismiss":
            _check_review_value(item, value)
        if item.title == "Is there a solar thermal system?":
            parts = {part["id"] for i in p.checklist
                     if i.title == "Photos of the solar thermal system" for part in i.parts}
            if value == "No":
                p.excluded_parts.update(parts)
            else:
                p.excluded_parts.difference_update(parts)
        twins = [i.id for i in p.checklist if i.title == item.title and i.type == item.type
                 and (p.items.get(i.id) or ItemResult(item_id=i.id)).value == cur.value]
        for iid in twins:
            current = p.items.get(iid) or ItemResult(item_id=iid)
            if iid != item.id and current.review_state in HUMAN and cur.review_state not in HUMAN:
                continue
            refs = sorted(evidence_refs(current) | set(p.evidence_attachments.get(iid, [])))
            if req.action == "dismiss":
                p.photo_attachments.pop(iid, None)
                updated = ItemResult(item_id=iid, source_agent="user", acknowledged_evidence_refs=refs)
            else:
                state = "corrected_by_user" if req.action == "override" and value != current.value else "confirmed_by_user"
                candidates = [answer for answer in source_answers(current) if answer.source_agent != "user"]
                if isinstance(value, (str, list)) and value:
                    candidates.append(SourceAnswer(value=value, source_agent="user"))
                updated = current.model_copy(update={
                    "value": value, "status": "filled", "confidence": 1.0,
                    "review_state": state, "source_agent": "user",
                    "note": current.note if req.action == "confirm" else None, "acknowledged_evidence_refs": refs,
                    "candidates": candidates,
                })
            p.overrides[iid] = p.items[iid] = updated
            if updated.review_state in HUMAN:
                p.flagged_items.discard(iid)
                p.follow_ups.discard(iid)

    elif req.action == "acknowledge_flag":
        if not any(flag_key(f) == req.flag_key for f in p.flags):
            raise HTTPException(400, "This alert is no longer active")
        p.acknowledged.add(req.flag_key)
        p.follow_ups.discard(req.flag_key)
    elif req.action == "append_note":
        iid, text = req.note_item_id, (req.note_text or "").strip()
        if iid not in p.by_id or not text:
            raise HTTPException(400, "note_item_id and note_text needed")
        flag = None
        if req.flag_key:
            flag = next((f for f in p.flags if flag_key(f) == req.flag_key), None)
            if not flag or not flag.append_note or (flag.append_note.item_id, flag.append_note.text.strip()) != (iid, text):
                raise HTTPException(409, "This alert or its suggested note changed. Review it again before saving.")
        cur = p.items.get(iid) or ItemResult(item_id=iid)
        old = cur.value if isinstance(cur.value, str) else ""
        value = old if text in old else (f"{old}\n{text}".strip())
        evidence = cur.evidence + [e for e in flag.evidence if e not in cur.evidence] if flag else cur.evidence
        p.overrides[iid] = p.items[iid] = cur.model_copy(update={
            "value": value, "status": "filled", "confidence": 1.0,
            "review_state": "confirmed_by_user", "source_agent": "user", "evidence": evidence,
        })
        if req.flag_key:
            p.acknowledged.add(req.flag_key)
            p.follow_ups.discard(req.flag_key)


@app.post("/api/projects/{pid}/items/review")
@_edit_project
def review(pid: str, req: Review):
    p = _get(pid)
    _apply_review(p, req)
    if p.finished and not p.readiness()["ready"]:
        p.finished = False
    return p.state()


@app.post("/api/projects/{pid}/items/confirm")
@_edit_project
def confirm_items(pid: str, decisions: list[Review]):
    p = _get(pid)
    # Check every revision before applying any decisions. Repeated PV/HP rows
    # can be confirmed together by one decision.
    for req in decisions:
        current = p.items.get(req.item_id)
        if req.action != "confirm" or current is None or current.status != "filled" or current.value in (None, "", [], {}):
            raise HTTPException(422, "Only filled answers can be confirmed")
        _check_version(current, req.expected_version)
        _check_review_value(p.by_id[req.item_id], current.value)
    for req in decisions:
        _apply_review(p, req.model_copy(update={"expected_version": None}))
    return p.state()


@app.post("/api/projects/{pid}/review-queue/{batch_id}/keep")
@_edit_project
def keep_estimates(pid: str, batch_id: str):
    p = _get(pid)
    for batch in p.review_batches:
        if batch["batch_id"] == batch_id:
            batch["affected_item_ids"] = [iid for iid in batch["affected_item_ids"] if iid in p.items
                                         and p.items[iid].status in ("conflict", "needs_human")]
            batch["review_roof"] = False
    return p.state()


@app.delete("/api/projects/{pid}/rejected-photos/{name}")
@_edit_project
def discard_rejected_photo(pid: str, name: str):
    p = _get(pid)
    if not any(f.code == "retake_photo" and any(e.file == name for e in f.evidence) for f in p.flags):
        raise HTTPException(409, "This photo no longer needs a retake")
    p.photos = [photo for photo in p.photos if photo.name != name]
    return _run_with_delta(p, source="photo", replaces=name)


class FollowUpRequest(BaseModel):
    key: str
    deferred: bool = True


@app.post("/api/projects/{pid}/follow-up")
@_edit_project
def follow_up(pid: str, req: FollowUpRequest):
    p = _get(pid)
    allowed = {"address", "mossiness", "roof_condition"} | set(p.by_id) | {flag_key(f) for f in p.flags}
    if req.key not in allowed:
        raise HTTPException(422, "Choose an open visit item")
    if req.deferred:
        p.follow_ups.add(req.key)
    else:
        p.follow_ups.discard(req.key)
    return p.state()


class PhotoAssignment(BaseModel):
    item_id: str
    part_id: str | None = None
    file: str | None = None
    not_applicable: bool = False


@app.post("/api/projects/{pid}/photo-assignment")
@_edit_project
def assign_photo(pid: str, req: PhotoAssignment):
    p = _get(pid)
    item = p.by_id.get(req.item_id)
    if item and item.type != "Image" and req.part_id is None and not req.not_applicable:
        if not req.file or req.file not in {file.name for file in p.photos}:
            raise HTTPException(422, "Choose a photo already in this visit")
        attachments = p.evidence_attachments.setdefault(item.id, [])
        if req.file not in attachments:
            attachments.append(req.file)
        return p.state()
    part = next((part for part in item.parts if part["id"] == req.part_id), None) if item else None
    if not item or item.type != "Image" or part is None:
        raise HTTPException(422, "Choose a photo field")
    if req.not_applicable:
        solar_thermal_absent = any(i.title == "Is there a solar thermal system?"
                                   and (result := p.items.get(i.id)) and result.value == "No"
                                   and result.review_state in HUMAN for i in p.checklist)
        if part.get("title") != "Roof surfaces not to cover" and not (
            item.title == "Photos of the solar thermal system" and solar_thermal_absent
        ):
            raise HTTPException(422, "This evidence is still applicable")
        p.excluded_parts.add(req.part_id)
    elif req.file is None:
        p.excluded_parts.discard(req.part_id)
    else:
        if req.file not in {file.name for file in p.photos} or any(
            flag.code == "retake_photo" and any(ev.file == req.file for ev in flag.evidence) for flag in p.flags
        ):
            raise HTTPException(422, "Choose a usable photo already in this visit")
        names = p.photo_attachments.setdefault(item.id, {}).setdefault(req.part_id, [])
        names[:] = list(dict.fromkeys([req.file, *names]))[:part.get("maxAttachments", 10)]
        p.excluded_parts.discard(req.part_id)
        p.apply_photo_attachments()
    return p.state()


@app.post("/api/projects/{pid}/finish")
@_edit_project
def finish(pid: str):
    p = _get(pid)
    readiness = p.readiness()
    p.finished = readiness["ready"]
    p.submitted_at = datetime.now(timezone.utc).isoformat()
    _write_json(UPLOADS / p.id / "submitted.json", _export_project(p))
    return {**p.state(), **readiness}


def _export_project(p: Project) -> dict:
    state = p.state()
    items = {i["id"]: i for i in state["checklist"]["items"] if i["type"] != "Image"}
    labels = {label["file"]: label for label in state["photo_labels"]}
    filled = [i for i in items.values() if i["status"] == "filled"]
    human = [i for i in filled if i["review_state"] in HUMAN]
    n = max(1, len(filled))
    return {
        "project": {"id": p.id, "name": p.name, "address": p.address, "visit_type": p.visit_type,
                    "finished": state["finished"], "submitted_at": p.submitted_at},
        "metrics": {"filled": len(filled), "human_verified_pct": round(100 * len(human) / n),
                    "ai_estimated_pct": round(100 * (len(filled) - len(human)) / n)},
        "roof_insights": state["roof_insights"] if p.visit_type != "heat_pump" else None,
        "site_dossier": state["site_dossier"],
        "items": items,
        "flags": state["checklist"]["flags"],
        "photos": [labels.get(file) or {"file": file, "category": "unknown", "description": "", "quality_issues": []}
                   for file in state["photos"]],
        "open_items": state["finish_readiness"]["blocking_sections"],
        "follow_ups": state["follow_ups"],
        "excluded_photo_parts": state["excluded_parts"],
    }


@app.get("/api/projects/{pid}/export")
def export(pid: str, snapshot: bool = False):
    p = _get(pid)
    with p.lock:
        if snapshot:
            path = UPLOADS / pid / "submitted.json"
            if not path.is_file():
                raise HTTPException(404, "This visit has not been submitted")
            return json.loads(path.read_text(encoding="utf-8"))
        return _export_project(p)


# ---------------------------------------------------------------- photos & static demos
@app.get("/api/demo-photos")
def demo_photos():
    from copilot.synthetic import photos as synthetic
    labels = {r["file"]: r for r in csv.DictReader(LABELS.open())} if LABELS.exists() else {}
    reonic = [
        {
            "file": f.name,
            "category": labels.get(f.name, {}).get("category", "?"),
            "description": labels.get(f.name, {}).get("description", ""),
            "generated": False,
        }
        for f in sorted(IMAGES.glob("*.jp*g"))
    ]
    ours = [
        {
            "file": p["file"],
            "category": p["sorter"].get("category", "?"),
            "description": p["desc"],
            "generated": True,
        }
        for p in synthetic()
    ]
    bundled = [{
        "file": BEAVER_TAIL_DEMO.name,
        "category": BEAVER_TAIL_CATEGORY,
        "description": BEAVER_TAIL_DESCRIPTION,
        "generated": False,
    }] if BEAVER_TAIL_DEMO.is_file() else []
    return bundled + ours + reonic


@app.get("/api/demo-addresses")
def demo_addresses():
    if FIXTURES.exists():
        keys = list(json.loads(FIXTURES.read_text(encoding="utf-8")).get("addresses", {}).keys())
        if keys:
            return [{"address": k, "fixture": True} for k in keys]
    return [
        {"address": "Marienplatz 8, 80331 München", "fixture": True},
        {"address": "Prinzregentenstraße 60, 81675 München", "fixture": True},
        {"address": "Werner-Heisenberg-Allee 25, 80939 München", "fixture": True},
    ]


@app.get("/api/photos/{name}")
def photo(name: str):
    return FileResponse(_photo_path(name))


@app.get("/viewer3d.js")
def viewer3d_js():
    p = ROOT / "web" / "viewer3d.js"
    if not p.is_file():
        raise HTTPException(404, "viewer3d.js not found")
    return FileResponse(p, media_type="text/javascript")


@app.get("/maps-viewer")
def maps_viewer():
    p = ROOT / "web" / "index.html"
    if not p.is_file():
        raise HTTPException(404, "maps viewer not found")
    return FileResponse(p)


@app.get("/map3d.html")
def map3d_html():
    p = ROOT / "app" / "static" / "map3d.html"
    if not p.is_file():
        raise HTTPException(404, "map3d.html not found")
    return FileResponse(p)


from maps_agent.room_api import router as _room_router  # noqa: E402  POST /maps/room (photo -> 3D room)
app.include_router(_room_router)

from copilot.agents.voice.guide import router as _guide_router  # noqa: E402  Lena as on-site guide (Harismitha)
app.include_router(_guide_router)


@app.post("/maps/dossier")
def maps_dossier_compat(req: AddressRequest):
    return fetch_dossier_sync(req.address.strip())
