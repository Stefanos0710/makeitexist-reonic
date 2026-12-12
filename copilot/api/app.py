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
import json
import os
import re
import threading
import uuid
from contextlib import contextmanager
from pathlib import Path
from typing import Any, Literal, Optional

from dotenv import load_dotenv
from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.responses import FileResponse, HTMLResponse, JSONResponse
from pydantic import BaseModel

# Load root .env (override stale shell env unless running pytest), with quiet fallback to roof PoC .env
if not os.getenv("PYTEST_CURRENT_TEST"):
    load_dotenv(Path(".env"), override=True)
else:
    load_dotenv(Path(".env"), override=False)
_ROOF_ENV = Path("roof_tiles_classifications/backend/.env")
if not os.getenv("OPENAI_API_KEY") and _ROOF_ENV.exists():
    load_dotenv(_ROOF_ENV, override=False)

from copilot import orchestrator  # noqa: E402
from copilot.agents.base import VisitContext  # noqa: E402
from copilot.agents.roof.vision import observe_all as roof_observe_all  # noqa: E402
from copilot.agents.site_geo.agent import fetch_dossier_sync, get_cached_dossier  # noqa: E402
from copilot.checklist import FlatItem, flatten, load_checklist  # noqa: E402
from copilot.review import finish_readiness  # noqa: E402
from copilot.schema import ChecklistOutput, Evidence, Flag, ItemResult  # noqa: E402

ROOT = Path(__file__).resolve().parents[2]
CHECKLIST = "data/checklist.example.en.json"
IMAGES = Path("data/images")
SYNTHETIC = Path("eval/synthetic/photos")   # our generated test photos (copilot/synthetic.py)
UPLOADS = Path("out/projects")
LABELS = IMAGES / "LABELS.csv"
FIXTURES = ROOT / "fixtures" / "demo.json"
OFFLINE_VARS = ("SORTER_OFFLINE", "ELECTRICAL_OFFLINE", "ROOF_OFFLINE", "SITE_GEO_OFFLINE")
SAFE = re.compile(r"^[\w.-]+\.(jpe?g|png)$", re.I)
HUMAN = ("confirmed_by_user", "corrected_by_user")

app = FastAPI(title="Site Visit Copilot - Unified Project Store API")
_run_lock = threading.Lock()   # offline switches are env vars: one pipeline run at a time


def flag_key(f: Flag) -> str:
    return f"{f.code or ''}|{f.text}"


class Project:
    def __init__(self, name: str, mode: str, address: str = "", phone: str = "+49 170 482 9910"):
        self.id = uuid.uuid4().hex[:10]
        self.name = name
        self.mode = mode
        self.address = address.strip()
        self.phone = phone.strip()
        self.checklist: list[FlatItem] = flatten(load_checklist(CHECKLIST))
        self.by_id = {i.id: i for i in self.checklist}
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
        self.overrides: dict[str, ItemResult] = {}
        self.lena_items: dict[str, ItemResult] = {}
        self.pulled_calls: dict[str, dict] = {}
        self.acknowledged: set[str] = set()
        self.batches = 0
        self.finished = False

    # ---- pipeline
    def run(self) -> None:
        ctx = VisitContext(
            checklist_items=self.checklist,
            photos=list(self.photos),
            transcript=self.transcript,
            voice_notes=list(self.voice_notes),
            address=self.address or None,
            user_overrides=dict(self.overrides),
        )
        with _run_lock, _mode(self.mode):
            out = orchestrator.run(ctx)
            self.roof_obs = roof_observe_all(list(self.photos)) if self.photos else []
        self.items = dict(out.items)
        # Missing-photo reminders ("Missing photo: ...") belong to Finish Gate / unfilled slots,
        # never noisy mid-visit banners when entering an address or shooting unrelated sections.
        self.flags = [f for f in out.flags if not f.text.startswith("Missing photo:")]
        self.labels = list(out.photos)
        if self.address:
            self.site_dossier = get_cached_dossier(self.address)

    def apply_overrides(self) -> None:
        for iid, lena_r in self.lena_items.items():
            if iid not in self.overrides:
                self.items[iid] = lena_r
        for iid, o in self.overrides.items():
            self.items[iid] = o

    # ---- structured views
    def _roof_insights(self) -> dict[str, Any]:
        tile_item = next((self.items.get(i.id) for i in self.checklist if i.title == "Tile type"), None)
        best_obs = None
        ranked = sorted(
            [o for o in self.roof_obs if o.photo_type in ("roof_tile", "roof_overview", "roof_asbestos_fibre_cement") and not o.quality_issues],
            key=lambda o: (2 if o.photo_type in ("roof_tile", "roof_asbestos_fibre_cement") else 1, o.confidence),
            reverse=True,
        )
        if ranked:
            best_obs = ranked[0]

        exterior_angles = sum(1 for o in self.roof_obs if o.photo_type == "roof_overview" and not o.quality_issues)

        def sub_field(field: str, ai_val: Any, ai_conf: float, reason: str):
            ov = self.roof_overrides.get(field)
            if ov:
                if ov.get("dismissed"):
                    return {"value": None, "review_state": None, "confidence": 0.0, "reason": ""}
                return {
                    "value": ov["value"],
                    "review_state": ov["review_state"],
                    "confidence": 1.0,
                    "reason": ov.get("reason") or reason,
                }
            if ai_val:
                return {
                    "value": ai_val,
                    "review_state": "ai_estimate" if ai_conf >= 0.70 else "needs_human",
                    "confidence": round(float(ai_conf), 2),
                    "reason": reason,
                }
            return {"value": None, "review_state": None, "confidence": 0.0, "reason": ""}

        moss_val = best_obs.mossiness if best_obs else None
        moss_conf = best_obs.mossiness_confidence if best_obs else 0.0
        cond_val = best_obs.roof_condition if best_obs else None
        cond_conf = best_obs.condition_confidence if best_obs else 0.0
        if best_obs and best_obs.asbestos_suspected:
            cond_val = "Poor"
            cond_conf = max(cond_conf, best_obs.asbestos_confidence or 0.9)

        return {
            "tile_item_id": next((i.id for i in self.checklist if i.title == "Tile type"), None),
            "tile_value": tile_item.value if tile_item else None,
            "exterior_angles": exterior_angles,
            "asbestos_suspected": bool(best_obs and best_obs.asbestos_suspected),
            "defects": best_obs.defects if best_obs else [],
            "obstacles": best_obs.obstacles if best_obs else [],
            "mossiness": sub_field("mossiness", moss_val, moss_conf, best_obs.description if best_obs else ""),
            "roof_condition": sub_field("roof_condition", cond_val, cond_conf, best_obs.description if best_obs else ""),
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
            "has_3d_viewer": bool(raw.get("model3d") or raw.get("lod2_3d")),
            "has_roof3d": bool(roof3d),
            "has_lod2": bool(lod),
        }

    def item_json(self, iid: str, r: ItemResult) -> dict:
        it = self.by_id.get(iid)
        return {
            "id": iid,
            "title": it.title if it else iid,
            "type": it.type if it else "",
            "block": it.block if it else "",
            "segment": it.segment if it else "",
            "required": bool(it and it.required),
            "options": it.options if it else [],
            "parts": {p["id"]: (p.get("title") or p.get("text")) for p in (it.parts if it else [])},
            "value": r.value,
            "status": r.status,
            "review_state": r.review_state,
            "confidence": r.confidence,
            "note": r.note,
            "source_agent": r.source_agent,
            "evidence": [e.model_dump() for e in r.evidence],
            "acknowledged_evidence_refs": r.acknowledged_evidence_refs,
        }

    def _is_flag_superseded(self, f: Flag) -> bool:
        """True if acknowledged or contradicted by a human override/dismissal on its linked item(s)."""
        if flag_key(f) in self.acknowledged:
            return True
        if f.code == "listed_building":
            linked = [self.items.get(i) for i in f.item_ids if i in self.items]
            if linked and all(
                (it.review_state in HUMAN and it.value in ("No", "Not sure"))
                or (i in self.overrides and self.overrides[i].status == "missing")
                for i, it in zip(f.item_ids, linked)
            ):
                return True
        if f.code == "outdated_cabinet":
            linked = [(i, self.items.get(i)) for i in f.item_ids if i in self.items]
            if linked and any(
                it.review_state in HUMAN and it.value == "No"
                for _, it in linked
            ):
                return True
            if linked and all(
                i in self.overrides and self.overrides[i].status == "missing"
                for i, _ in linked
            ):
                return True
        if f.code == "asbestos_roof" or "asbestos" in (f.text or "").lower():
            tile_items = [
                (i.id, self.items.get(i.id)) for i in self.checklist
                if i.title == "Tile type" and i.id in self.items
            ]
            if tile_items and any(
                (it.review_state in HUMAN and it.value not in (None, "Other"))
                or (iid in self.overrides and self.overrides[iid].status == "missing")
                for iid, it in tile_items if it is not None
            ):
                return True
        return False

    def flag_json(self, f: Flag) -> dict:
        d = f.model_dump()
        d["key"] = flag_key(f)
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
        return finish_readiness(self.items, self.checklist, self.flags, acknowledged_flags=self._ack_texts())

    def _ack_texts(self) -> set[str]:
        return {f.text for f in self.flags if self._is_flag_superseded(f)}

    def state(self) -> dict:
        items = [self.item_json(i.id, self.items[i.id]) for i in self.checklist if i.id in self.items]
        return {
            "id": self.id,
            "metadata": {
                "name": self.name,
                "mode": self.mode,
                "address": self.address,
                "phone": self.phone,
            },
            "finished": self.finished,
            "photos": [p.name for p in self.photos],
            "photo_labels": [l.model_dump() for l in self.labels],
            "voice_notes": list(self.voice_notes),
            "transcript_label": self.transcript_label,
            "roof_insights": self._roof_insights(),
            "site_dossier": self._site_dossier_summary(),
            "checklist": {"items": items, "flags": [self.flag_json(f) for f in self.flags]},
            "finish_readiness": self.readiness(),
        }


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
    new_names = {n.name for n in new_photos}
    overview_shots = [
        o for o in p.roof_obs if o.file in new_names and o.photo_type == "roof_overview" and not o.quality_issues
    ]
    exterior_angles = sum(1 for o in p.roof_obs if o.photo_type == "roof_overview" and not o.quality_issues)

    if rejected:
        kind, title, sub = "retake", "Blurry image", rejected[0]["reason"]
    elif conflicts:
        kind = "conflict"
        title = f"{len(conflicts)} conflict" + ("s" if len(conflicts) > 1 else "")
        sub = "Sources disagree: tap to pick"
    elif high:
        kind, title, sub = "alert", high[0].text, f"{len(titles)} items · tap to review"
    elif overview_shots and exterior_angles < 4 and source in ("photo", "photos_bulk") and not titles:
        kind = "guide_360"
        title = f"360° House View · {exterior_angles}/4 sides"
        sub = f"Add {4 - exterior_angles} more exterior angles for 3D roof model"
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
        "exterior_angles": exterior_angles,
        "finish_readiness": p.readiness(),
    }


def _run_with_delta(p: Project, *, source: str, new_photos: list[Path] | None = None, replaces: str = "") -> dict:
    before_items = {k: (repr(v.value), v.status) for k, v in p.items.items()}
    before_flags = {flag_key(f) for f in p.flags}
    before_conflicts = {k for k, v in p.items.items() if v.status == "conflict"}

    new_list = list(new_photos or [])
    if replaces:
        p.photos = [x for x in p.photos if x.name != replaces]
    p.photos += [n for n in new_list if n not in p.photos]
    p.run()
    p.apply_overrides()
    p.batches += 1
    p.finished = False

    new_names = {n.name for n in new_list}
    # Verify-AI toast delta only contains concrete AI predictions or conflicts to confirm/dismiss —
    # never push empty "Unfilled" rows into the Verify AI toast dialog.
    affected = [
        k for k, v in p.items.items()
        if (repr(v.value), v.status) != before_items.get(k)
        and (p.by_id.get(k) is None or p.by_id[k].title != "Photo quality check")
        and (
            v.status == "conflict"
            or (v.status in ("filled", "needs_human") and v.value is not None)
        )
    ]
    new_flags = [f for f in p.flags if flag_key(f) not in before_flags]
    rejected = []
    for f in p.flags:
        if f.code == "retake_photo":
            for e in f.evidence:
                if e.file in new_names and e.file not in {r["file"] for r in rejected}:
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
    return {**p.state(), "batch_delta": delta}


# ---------------------------------------------------------------- system status
@app.get("/api/system-status")
def system_status():
    return {
        "openai_configured": bool(os.getenv("OPENAI_API_KEY")),
        "maps_live": bool(os.getenv("GOOGLE_MAPS_API_KEY")) and os.getenv("MAPS_MOCK") != "1",
        "elevenlabs_configured": bool(os.getenv("ELEVENLABS_API_KEY")),
        "mia_configured": bool(os.getenv("ELEVENLABS_AGENT_ID") and os.getenv("ELEVENLABS_API_KEY")),
        "default_mode": "live" if os.getenv("OPENAI_API_KEY") else "offline",
    }


# ---------------------------------------------------------------- projects
class NewProject(BaseModel):
    name: str = "New customer"
    address: str = ""
    phone: str = "+49 170 482 9910"
    mode: Optional[Literal["offline", "live"]] = None


@app.get("/api/projects")
def list_projects():
    out = []
    for p in reversed(list(PROJECTS.values())):
        filled = sum(1 for r in p.items.values() if r.status != "missing")
        conflicts = sum(1 for r in p.items.values() if r.status == "conflict")
        out.append({
            "id": p.id,
            "name": p.name,
            "address": p.address,
            "mode": p.mode,
            "finished": p.finished,
            "filled": filled,
            "total": len(p.items),
            "conflicts": conflicts,
        })
    return out


@app.post("/api/projects")
def create(req: NewProject):
    mode = req.mode or ("live" if os.getenv("OPENAI_API_KEY") else "offline")
    if mode == "live" and not os.getenv("OPENAI_API_KEY"):
        raise HTTPException(400, "no OPENAI_API_KEY in .env: use offline mode")
    p = Project(req.name, mode, address=req.address, phone=req.phone)
    p.run()   # empty visit (or address prefill if provided), so the checklist renders cleanly
    PROJECTS[p.id] = p
    return p.state()


@app.get("/api/projects/{pid}")
def get(pid: str):
    return _get(pid).state()


class MetadataUpdate(BaseModel):
    name: Optional[str] = None
    phone: Optional[str] = None


@app.patch("/api/projects/{pid}/metadata")
def update_metadata(pid: str, req: MetadataUpdate):
    p = _get(pid)
    if req.name is not None and req.name.strip():
        p.name = req.name.strip()
    if req.phone is not None:
        p.phone = req.phone.strip()
    return p.state()


class AddressRequest(BaseModel):
    address: str


@app.post("/api/projects/{pid}/address")
def set_address(pid: str, req: AddressRequest):
    p = _get(pid)
    addr = req.address.strip()
    if len(addr) < 3:
        raise HTTPException(400, "address must be at least 3 characters")
    p.address = addr
    with _mode(p.mode):
        p.site_dossier = fetch_dossier_sync(addr)
    return _run_with_delta(p, source="address")


@app.get("/api/projects/{pid}/dossier")
def get_project_dossier(pid: str):
    p = _get(pid)
    if not p.site_dossier and p.address:
        with _mode(p.mode):
            p.site_dossier = fetch_dossier_sync(p.address)
    if not p.site_dossier:
        raise HTTPException(404, "no address dossier yet")
    return p.site_dossier


@app.get("/api/projects/{pid}/view3d", response_class=HTMLResponse)
def get_project_view3d(pid: str, mode: str = "faces", compact: int = 1):
    """Focused Reonic embed of Stefano's Three.js LoD2 / Solar DSM / roof3d viewer."""
    _get(pid)
    safe_mode = mode if mode in ("photo", "faces", "sun", "dims", "model") else "faces"
    faces_css = "display:none" if compact else "display:block;padding:8px 10px;background:#fff;border-top:2px solid #E6ECFF;font-size:11.5px;overflow-x:auto"
    html = f"""<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<script type="importmap">{{"imports":{{"three":"https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js","three/addons/":"https://cdn.jsdelivr.net/npm/three@0.160.0/examples/jsm/"}}}}</script>
<style>
  *{{box-sizing:border-box;margin:0;padding:0}}
  body{{font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;background:#F2F5FC;color:#071B71;overflow-x:hidden}}
  .bar{{display:flex;gap:6px;flex-wrap:wrap;align-items:center;padding:8px 10px;background:#071B71}}
  .modes{{display:flex;gap:5px;flex-wrap:wrap;align-items:center;width:100%}}
  .modes button{{border:2px solid #2A42B0;background:#13288A;color:#fff;font:700 11.5px/1 sans-serif;padding:6px 9px;border-radius:10px;cursor:pointer}}
  .modes button.on,#v3dPv.on{{background:#FFC043;border-color:#D4920E;color:#071B71}}
  #v3d{{position:relative;height:310px;width:100%;background:linear-gradient(#cfe0f1,#eef3f8)}}
  #v3d canvas{{display:block;width:100%;height:100%}}
  #v3dtip{{display:none;position:absolute;z-index:5;pointer-events:none;background:rgba(7,27,113,.94);color:#fff;padding:6px 10px;border-radius:10px;font-size:11.5px;font-weight:700;white-space:nowrap}}
  .v3dnote{{position:absolute;left:10px;bottom:8px;font-size:11px;font-weight:700;color:#071B71;background:rgba(255,255,255,.88);padding:3px 9px;border-radius:99px}}
  .legend{{display:flex;flex-wrap:wrap;gap:10px;padding:7px 10px;font-size:11px;font-weight:600;color:#394B82;background:#fff;border-top:2px solid #E6ECFF}}
  .dot{{display:inline-block;width:8px;height:8px;border-radius:50%;margin-right:4px}}
  #v3dfaces{{{faces_css}}}
  .ftab{{width:100%;border-collapse:collapse;font-size:11.5px;color:#071B71}}
  .ftab th{{text-align:left;padding:5px 6px;border-bottom:2px solid #E6ECFF;font-size:10.5px;text-transform:uppercase;color:#6E82B5}}
  .ftab td{{padding:5px 6px;border-bottom:1px solid #EEF2FC;font-weight:600}}
  .facerow.hot{{background:#FFF5DC}}
  .cap{{margin-top:6px;font-size:10.5px;color:#6E82B5}}
  .msg{{padding:28px;text-align:center;font-weight:700;font-size:13px;color:#394B82}}
</style>
</head>
<body>
  <div class="bar"><div class="modes">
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
  <div id="v3d"><div id="v3dtip"></div><span class="v3dnote">Drag to orbit · Scroll to zoom · Hover roof face</span></div>
  <div class="legend" id="v3dleg"></div>
  <div id="v3dfaces"></div>
  <script type="module" src="/viewer3d.js"></script>
  <script type="module">
    const STOPS = [[22,132,74],[232,160,20],[86,112,150]];
    function azRGB(az){{
      const t = Math.abs(((az - 180 + 540) % 360) - 180) / 180;
      const [a,b,u] = t < 0.5 ? [STOPS[0],STOPS[1],t/0.5] : [STOPS[1],STOPS[2],(t-0.5)/0.5];
      return a.map((v,i)=>Math.round(v+(b[i]-v)*u));
    }}
    const waitViewer = () => new Promise((res) => {{
      const tick = () => window.show3d ? res() : setTimeout(tick, 30);
      tick();
    }});
    (async () => {{
      const r = await fetch("/api/projects/{pid}/dossier");
      if (!r.ok) {{ document.querySelector("#v3d").innerHTML = '<p class="msg">Pin an address first.</p>'; return; }}
      const d = await r.json();
      if (!(d.raw?.model3d || d.raw?.lod2_3d)) {{
        document.querySelector("#v3d").innerHTML = '<p class="msg">No Solar 3D elevation layer for this address (mock/approximate).</p>';
        return;
      }}
      if (d.raw?.roof3d) {{
        document.querySelectorAll(".modes .r3d").forEach((el) => {{ el.style.display = ""; }});
      }}
      await waitViewer();
      await window.show3d(d, azRGB);
      const want = {json.dumps(safe_mode)};
      const btn = document.querySelector('.modes button[data-mode="' + want + '"]');
      if (btn && btn.style.display !== "none") btn.click();
    }})();
  </script>
</body>
</html>"""
    return HTMLResponse(html)


# ---------------------------------------------------------------- photo & multimodal ingest
@app.post("/api/projects/{pid}/ingest")
async def ingest(
    pid: str,
    files: list[UploadFile] = File(default=[]),
    demo_photos: str = Form("[]"),
    replaces: str = Form(""),
    voice_note: str = Form(""),
    transcript_preset: str = Form(""),
    transcript_json: str = Form(""),
):
    """replaces: file name of a rejected photo this upload retakes (it leaves the project, its retake toast clears)."""
    p = _get(pid)
    new: list[Path] = []
    folder = UPLOADS / pid
    for f in files:
        ext = Path(f.filename or "x.jpg").suffix.lower()
        if ext not in (".jpg", ".jpeg", ".png"):
            raise HTTPException(400, "jpg or png only")
        data = await f.read()
        # a picked copy of a demo photo (e.g. bulk upload from data/images or eval/synthetic) keeps its name,
        # so offline labels and the live vision cache still apply to it
        name = Path(f.filename or "").name
        known = next(
            (d / name for d in (IMAGES, SYNTHETIC) if SAFE.match(name) and (d / name).is_file() and (d / name).read_bytes() == data),
            None,
        )
        if known:
            new.append(known)
            continue
        folder.mkdir(parents=True, exist_ok=True)
        dest = folder / f"upload_{uuid.uuid4().hex[:8]}{ext}"
        dest.write_bytes(data)
        new.append(dest)
    for name in json.loads(demo_photos or "[]"):
        new.append(_photo_path(name))

    added_text = False
    if voice_note.strip():
        p.voice_notes.append(voice_note.strip())
        added_text = True
    if transcript_preset.strip():
        p.transcript = _load_transcript_preset(transcript_preset.strip())
        p.transcript_label = transcript_preset.strip()
        added_text = True
    if transcript_json.strip():
        try:
            p.transcript = json.loads(transcript_json)
            p.transcript_label = p.transcript.get("meetingName") or "Uploaded transcript"
            added_text = True
        except json.JSONDecodeError as exc:
            raise HTTPException(400, f"invalid transcript JSON: {exc}") from exc

    if not new and not added_text:
        raise HTTPException(400, "no photo")

    source = "voice" if (added_text and not new) else ("photo" if len(new) == 1 and not added_text else "photos_bulk")
    return _run_with_delta(p, source=source, new_photos=new, replaces=replaces)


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
async def ingest_voice(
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
        dest.write_bytes(await audio.read())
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
    for it in p.checklist:
        if it.type == "Image" or it.title in seen_titles:
            continue
        cur = p.items.get(it.id)
        status = cur.status if cur else "missing"
        is_conflict = status == "conflict"
        is_missing = status == "missing" and it.required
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
        "open_items": open_items[:12],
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


@app.post("/api/projects/{pid}/lena/pull")
def pull_lena_call(pid: str, req: LenaPullRequest):
    from copilot.agents.voice import assistant, call_answers, simulate

    p = _get(pid)
    cid = (req.conversation_id or "").strip()
    turns: list[dict[str, str]] = list(req.turns or [])

    if cid:
        if cid in p.pulled_calls:
            return p.pulled_calls[cid]
        if not (os.getenv("ELEVENLABS_API_KEY") and os.getenv("ELEVENLABS_AGENT_ID")):
            raise HTTPException(503, "ELEVENLABS_API_KEY and ELEVENLABS_AGENT_ID required for live pull")
        if not assistant.conversation_done(cid):
            return JSONResponse({"pending": True, "conversation_id": cid}, status_code=202)
        turns = assistant.fetch_turns(cid)

    # Interactive in-app follow-up answers (works both with and without ElevenLabs keys)
    if req.answers:
        for a in req.answers:
            ans = a.answer.strip()
            if not ans:
                continue
            turns.append({"role": "agent", "message": a.question.strip()})
            turns.append({"role": "user", "message": ans})
            if a.item_id and a.item_id in p.by_id:
                target = p.by_id[a.item_id]
                val: Any = [ans] if target.type == "Checkbox" else ans
                twins = [i.id for i in p.checklist if i.title == target.title and i.type == target.type]
                for iid in twins or [a.item_id]:
                    if iid not in p.overrides:
                        p.lena_items[iid] = ItemResult(
                            item_id=iid,
                            value=val,
                            status="filled",
                            confidence=0.90,
                            review_state="ai_estimate",
                            source_agent="voice",
                            evidence=[Evidence(type="voice_note", quote=f"{a.question.strip()} -> {ans}", source_agent="voice")],
                        )

    if not turns:
        raise HTTPException(400, "conversation_id, turns, or answers required")

    notes = simulate.turns_to_notes(turns)
    p.voice_notes.extend(notes)
    extra, _ = call_answers.from_call(turns, p.checklist)
    for r in extra:
        if r.item_id in p.by_id and r.status == "filled" and r.item_id not in p.overrides:
            p.lena_items[r.item_id] = r.model_copy(
                update={"review_state": "ai_estimate", "source_agent": "voice"}
            )

    res = _run_with_delta(p, source="voice")
    if res["batch_delta"]["affected_item_ids"]:
        n_unique = len({p.by_id[i].title for i in res["batch_delta"]["affected_item_ids"] if i in p.by_id})
        res["batch_delta"]["toast_title"] = f"Lena · {n_unique} filled"
    if cid:
        p.pulled_calls[cid] = res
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
        f"<!doctype html><html><body style='margin:0;background:#071B71;display:grid;place-items:center;min-height:100vh'>"
        f"{widget_html(dv, agent_id)}</body></html>"
    )


class MiaAnswerRequest(BaseModel):
    question: Optional[str] = None
    answer: Optional[str] = None
    conversation_id: Optional[str] = None


@app.post("/api/projects/{pid}/mia/answer")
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
    action: Literal["confirm", "override", "dismiss"]
    value: Optional[str] = None


@app.post("/api/projects/{pid}/roof/review")
def review_roof_sub(pid: str, req: RoofSubReview):
    p = _get(pid)
    if req.action == "dismiss":
        p.roof_overrides[req.field] = {"value": None, "review_state": None, "dismissed": True}
        return p.state()
    ins = p._roof_insights()
    cur = ins[req.field]
    val = req.value if req.action == "override" else cur["value"]
    if not val:
        raise HTTPException(400, "value required")
    state = "corrected_by_user" if (req.action == "override" and val != cur["value"]) else "confirmed_by_user"
    p.roof_overrides[req.field] = {"value": val, "review_state": state}
    return p.state()


class Review(BaseModel):
    action: Literal["confirm", "override", "dismiss", "skip", "acknowledge_flag", "append_note"]
    item_id: Optional[str] = None
    value: Any = None
    flag_key: Optional[str] = None
    note_item_id: Optional[str] = None
    note_text: Optional[str] = None


@app.post("/api/projects/{pid}/items/review")
def review(pid: str, req: Review):
    p = _get(pid)
    if req.action == "dismiss":
        if req.item_id not in p.by_id:
            raise HTTPException(400, "unknown item")
        cur = p.items.get(req.item_id) or ItemResult(item_id=req.item_id)
        title = p.by_id[req.item_id].title
        twins = [
            i.id for i in p.checklist
            if i.title == title and i.type == p.by_id[req.item_id].type
            and repr((p.items.get(i.id) or ItemResult(item_id=i.id)).value) == repr(cur.value)
        ]
        for iid in twins or [req.item_id]:
            c = p.items.get(iid) or ItemResult(item_id=iid)
            refs = sorted({e.file or f"segment:{e.segment}" for e in c.evidence if e.file or e.segment is not None})
            p.overrides[iid] = ItemResult(
                item_id=iid,
                value=None,
                status="missing",
                confidence=0.0,
                evidence=[],
                note=None,
                source_agent="user",
                review_state=None,
                acknowledged_evidence_refs=refs,
            )
    elif req.action in ("confirm", "override"):
        if req.item_id not in p.by_id:
            raise HTTPException(400, "unknown item")
        cur = p.items.get(req.item_id) or ItemResult(item_id=req.item_id)
        value = req.value if req.action == "override" else cur.value
        if value in (None, "", [], {}) and req.action == "confirm":
            raise HTTPException(400, "nothing to confirm: pick or type a value")
        title = p.by_id[req.item_id].title
        twins = [
            i.id for i in p.checklist
            if i.title == title and i.type == p.by_id[req.item_id].type
            and repr((p.items.get(i.id) or ItemResult(item_id=i.id)).value) == repr(cur.value)
        ]
        for iid in twins or [req.item_id]:
            c = p.items.get(iid) or ItemResult(item_id=iid)
            state = "corrected_by_user" if (req.action == "override" and value != c.value) else "confirmed_by_user"
            refs = sorted({e.file or f"segment:{e.segment}" for e in c.evidence if e.file or e.segment is not None})
            p.overrides[iid] = c.model_copy(
                update={
                    "item_id": iid,
                    "value": value,
                    "status": "filled",
                    "confidence": 1.0,
                    "review_state": state,
                    "source_agent": "user",
                    "note": c.note if req.action == "confirm" else None,
                    "acknowledged_evidence_refs": refs,
                }
            )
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
        p.overrides[iid] = cur.model_copy(
            update={
                "value": value,
                "status": "filled",
                "confidence": 1.0,
                "review_state": "confirmed_by_user",
                "source_agent": "user",
            }
        )
        if req.flag_key:
            p.acknowledged.add(req.flag_key)
        for f in p.flags:
            if f.append_note and f.append_note.item_id == iid:
                p.acknowledged.add(flag_key(f))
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
    return {
        "project": {"id": p.id, "name": p.name, "address": p.address, "finished": p.finished},
        "metrics": {
            "filled": len(filled),
            "human_verified_pct": round(100 * len(human) / n),
            "ai_estimated_pct": round(100 * (len(filled) - len(human)) / n),
        },
        "roof_insights": p._roof_insights(),
        "site_dossier": p._site_dossier_summary(),
        "items": {k: v.model_dump() for k, v in p.items.items()},
        "flags": [p.flag_json(f) for f in p.flags],
    }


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
    return ours + reonic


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


@app.post("/maps/dossier")
async def maps_dossier_compat(req: AddressRequest):
    return fetch_dossier_sync(req.address.strip())
