# Unified Backend API & `batch_delta` Contract Reference

The mobile-first frontend talks to a thin FastAPI **Project Store** wrapping `copilot/orchestrator.py`, `copilot/review.py`, and `copilot/guided/api.py`.

---

## 1. Shared `batch_delta` Payload (Drives the Bottom Toast Stack)

Every ingestion or guided-capture endpoint returns the same `batch_delta` structure (already matched by `copilot/guided/api.py`!):

```json
{
  "batch_id": "batch-9f3a1c",
  "source": "photo | photos_bulk | address | transcript | voice_note | guided_step",
  "toast_kind": "review | guide_360 | retake | alert | conflict",
  "toast_title": "Roof photo · 3 fields filled",
  "toast_subtitle": "Tap to open visual review",
  "affected_item_ids": [
    "d9a11fbf-48f0-41ce-a06a-4ff3ad12a64b",
    "8386b490-4831-4fd2-b8b1-2b2029872d15"
  ],
  "new_flags": [
    {
      "level": "high",
      "code": "outdated_cabinet",
      "text": "Energy system appears to be heavily outdated and incompatible",
      "explanation": "Wooden mounting board, ceramic screw-in fuses, no RCD.",
      "item_ids": ["9e18fc3f-02f8-4064-bc94-9179ee9393de"],
      "append_note": {
        "item_id": "c492d8da-7a50-4054-b0ee-6a3420847abf",
        "text": "Old wooden meter board with screw fuses, no RCD — cabinet replacement needed."
      },
      "evidence": [
        {
          "type": "photo",
          "file": "img_hsizg1hsizg1hsiz.jpg",
          "region": "screw_fuses",
          "box": [0.58, 0.31, 0.78, 0.56],
          "source_agent": "electrical"
        }
      ]
    }
  ],
  "rejected_photos": [
    {
      "file": "img_dojgfxdojgfxdojg.jpg",
      "reason": "Too much glare/blur to read meter number — please retake.",
      "quality_issues": ["reflection", "blur"]
    }
  ],
  "new_conflicts": ["b4da743f-5a00-4b3f-b8d5-2a2760ad8a3a"],
  "capture_360": {
    "active": true,
    "captured_sides": ["front"],
    "next_recommended_side": "right",
    "ready_for_3d": false
  },
  "finish_readiness": {
    "ready": false,
    "blocking_sections": [
      {
        "segment": "HP: Indoor technical feasibility",
        "item_ids": ["4de79312-09c1-4786-af04-56ff91d32a12"],
        "reasons": ["Narrowest passage dimensions: required, still missing"]
      }
    ]
  }
}
```

---

## 2. Project Store REST Endpoints

| Method & Path | Purpose | Notes |
|---|---|---|
| `POST /api/projects` | Create new customer project | Loads `data/checklist.example.en.json` (or any checklist JSON) via `copilot/checklist.py` |
| `GET /api/projects/{id}` | Fetch project state | Returns `metadata`, `checklist` (`ChecklistOutput`), active `toast_stack[]`, `finish_readiness`, `finished` |
| `PATCH /api/projects/{id}/metadata` | Update customer name / family name / address | Setting `address` triggers async `site_geo` ingestion |
| `POST /api/projects/{id}/ingest` | Incremental capture (1 photo, bulk 20 photos, transcript, voice note, address) | Appends to project's `VisitContext`, runs affected agents + `crosscheck.merge` + `confidence_gate`, returns `{ checklist, batch_delta }` |
| `POST /api/projects/{id}/items/review` | Human action inside Review Sheet or inline row | Supports `confirm`, `override`, `skip` (`✕ Keep AI`), `acknowledge_flag`, `append_note` (`+ Add to notes`). Stores `acknowledged_evidence_refs`. |
| `POST /api/projects/{id}/finish` | Run Finish Gate (`copilot/review.py::finish_readiness`) | Returns `{ finished: true }` (adds Green `✓` to project name) or `{ finished: false, blocking_sections }` (triggers `!` badges) |
| `GET /api/projects/{id}/export` | Engineer Handoff JSON | Returns finalized Reonic checklist JSON, provenance metrics (`human_verified_pct`, `ai_estimated_pct`), pinned risk flags, annotated evidence links |

### Mounting Guided Capture Alongside Project Store
`copilot/guided/api.py` already exposes `router = APIRouter(prefix="/api/guided")` with matching `batch_delta` and `finish_readiness` shapes — mount it directly onto the unified FastAPI app via `app.include_router(guided_router)` so guided flows (Electrical / Roof 360°) share the exact same Toast Stack UI!
