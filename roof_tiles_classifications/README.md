# Roof Tile Detection PoC — Reonic Site Visit Copilot

Standalone proof-of-concept for the **Roof Tile Detection** module of the Reonic Site Visit Copilot.

Built for effortless consultant use in the field: snap a roof tile photo or speak/type a short note (e.g., *"Note to myself: this roof is definitely a Frankfurt pan"*), run a **3-stage OpenAI Vision + Text pipeline** (`gpt-6-luna`), and verify **Tile Type**, **Mossiness**, and **Roof Condition** inside a **decluttered one-page Reonic checklist overview** that automatically opens the relevant **Roof planning** card with Duolingo-style visual SVGs and inline confidence chips.

---

## Architecture (3-Stage Pipeline — No Monolithic Prompt)

```
Input: Photo (optional) + Transcript Excerpt (optional)
  │
  ├─► Stage 1: Image Gatekeeper (OpenAI Vision, Structured Output)
  │     • Verifies photo shows a roof & checks blur / glare / fingers / distance
  │     • Blocks & flags unusable/non-roof photos instead of hallucinating
  │
  ├─► Stage 2: Parallel Specialists (asyncio.gather, Structured Outputs)
  │     • 2a. Tile Profile & Asbestos Classifier (Vision)
  │           → Exact 5 Reonic tile types + top-2 candidates + Asbestos check
  │     • 2b. Moss & Roof Condition Inspector (Vision)
  │           → 3-tier Mossiness + 4-tier Roof Condition + visual defects
  │     • 2c. Transcript Extractor (Text, when transcript is provided)
  │           → Extracts tile claim, speaker role, verbatim quote & corrections
  │
  └─► Stage 3: Deterministic Merger & Cross-Checker (Pure Python)
        • Confidence Gate (threshold = 0.70):
            - >= 0.70 → AI pre-selects option, enables 1-tap Confirm
            - <  0.70 → No pre-selection, highlights top 2 as "Unsure — please pick"
        • Photo vs. Transcript Cross-Check:
            - Disagreements trigger a 1-tap Conflict card (photo wins default)
            - Transcript-only inputs leave Mossiness & Condition explicitly "missing"
        • Critical Asbestos Alert Banner whenever corrugated fibre-cement is detected
        • Emits both Duolingo interactive cards AND Reonic's shared checklist contract
```

---

## Interactive Card Audit States

| Consultant Action | Resulting `review_state` | Resulting `status` | Notes |
|---|---|---|---|
| **Confirm** (on AI pre-selection) | `confirmed_by_user` | `filled` | Clears conflict flags; confidence → `1.0` |
| **Select another option + Save** | `corrected_by_user` | `filled` | Logs original AI guess vs. human correction |
| **`X` Skip for now** | `ai_estimate` (or `skipped_by_user`) | Keeps AI status (`filled` / `conflict` / `missing`) | Preserves AI estimate for office planner review |
| **Can't tell / Retake** | `needs_retake` | `needs_human` | Clears value & adds high-priority retake flag |

---

## Reonic Checklist Mapping (`checklist.example.en.json`)

Every output item adheres to the team's shared contract:

```json
{
  "item_id": "d9a11fbf-48f0-41ce-a06a-4ff3ad12a64b",
  "part_id": "60547455-9b00-432e-81f4-38548958e783",
  "item_key": "roof_tile_type",
  "title": "Tile type",
  "value": "Frankfurt pan tile",
  "status": "filled",
  "review_state": "confirmed_by_user",
  "confidence": 1.0,
  "evidence": [
    { "type": "photo", "ref": "frankfurt_pan_clean.jpeg" },
    { "type": "user", "ref": "consultant_confirmation" }
  ],
  "note": "Confirmed by consultant (Frankfurt pan tile)..."
}
```

### Exact Mapped UUIDs
- **Tile type (`Radio`)**: `d9a11fbf-48f0-41ce-a06a-4ff3ad12a64b`
  - `Beaver tail` → `1b6d6905-c58b-4505-88e7-330c4eeaa753`
  - `Flat tile` → `ea5661bf-9d8d-4c3f-b413-17b628a47bdf`
  - `Pantile` → `002aefcd-8cca-4587-98d2-43b3e3318e6a`
  - `Frankfurt pan tile` → `60547455-9b00-432e-81f4-38548958e783`
  - `Other` → `ffd2bb0f-a95b-4646-9773-2b72075e369d`
- **Photo of a roof tile (`Image` slot)**: `8386b490-4831-4fd2-b8b1-2b2029872d15` (part: `a21f5534-2048-4635-9a47-4786677b58da`)
- **More information about the building (`Freetext`)**: `c492d8da-7a50-4054-b0ee-6a3420847abf` *(synthesizes Mossiness, Roof Condition, defects, and Asbestos alert)*
- **Extension items for orchestrator**: `ext-roof-mossiness` (`Clean` | `Light moss` | `Heavy moss`) and `ext-roof-condition` (`Excellent` | `Good` | `Mediocre` | `Poor`)

---

## Quick Start

### 1. Backend (FastAPI + OpenAI)

```bash
cd roof_tiles_classifications/backend
cp .env.example .env
# Edit .env and paste your OPENAI_API_KEY (default model: gpt-6-luna)

# Run server (venv already created if built locally, otherwise: uv venv .venv && uv pip install -r requirements.txt)
.venv/bin/uvicorn app.main:app --reload --port 8000
```

Run unit & contract tests (no API key needed):
```bash
cd roof_tiles_classifications/backend
.venv/bin/pytest -v
```

### Live-API Evaluation & Stress-Test Suite (`eval/roof_live_eval.py`)

Tests the real OpenAI Vision + Text pipeline (zero mocks/offline fixtures) across 4 buckets:
- **`A_real_photos`** (14): hackathon close-ups, asbestos, flat gravel, 5 distant street shots (abstention check), 1 glare+finger bad photo, 1 non-roof meter cabinet.
- **`B_degradations`** (7): programmatic Pillow degradations auto-generated from clean close-ups (severe/moderate blur, 8%-dark, sun glare, 60% finger occlusion, `48×48` pixelation, edge-free crop).
- **`C_generated_challenges`** (12): tracked synthetic dataset-gap & adversarial photos in `eval/assets/roof_challenges/` (Flat tile, Pantile, terracotta Frankfurt pan, dark Beaver tail, galvanized metal, slate, mossy Eternit, clean-cracked, heavy-moss, snow, brick wall, driveway pavers).
- **`D_transcript_multimodal`** (9): German/English agreement, photo-vs-transcript conflict, in-transcript speaker correction, negation trap, color-only abstention, hedged uncertainty, irrelevant note, blocked-photo rescue, and mixed-roof asbestos mention.

```bash
# List all 42 case IDs (no API calls)
roof_tiles_classifications/backend/.venv/bin/python eval/roof_live_eval.py --list

# Run the full 42-case live suite (writes out/roof_live_eval/report.json)
roof_tiles_classifications/backend/.venv/bin/python eval/roof_live_eval.py

# Run only specific cases (fast regression check after a prompt change)
roof_tiles_classifications/backend/.venv/bin/python eval/roof_live_eval.py \
  --only real_frankfurt_clean,gen_heavy_moss_intact,real_asbestos_corrugated,tx_mixed_roof_asbestos

# Run specific buckets only (e.g., without generated Bucket C images)
roof_tiles_classifications/backend/.venv/bin/python eval/roof_live_eval.py --bucket A,B,D
```

### 2. Frontend (React + Vite + Tailwind)

```bash
cd roof_tiles_classifications/frontend
npm install
npm run dev
```

Open `http://localhost:5173`. Vite proxies `/api` and `/samples` to `http://127.0.0.1:8000`.

---

## HTTP API & Python Orchestrator Integration Guide

For the later consolidation agent integrating all sub-agents into one app:

1. **Direct Python import (no HTTP overhead):**
   ```python
   from app.pipeline import analyze_roof_tiles, apply_user_decisions

   analysis = await analyze_roof_tiles(
       image_bytes=photo_bytes,
       photo_filename="roof_01.jpg",
       transcript="Speaker 2: They're beaver tails, I think.",
   )
   # analysis.checklist_items -> list[ChecklistItemResult] (team shared contract)
   # analysis.flags           -> list[PlannerFlag]
   # analysis.cards           -> list[InteractiveCard] (for Duolingo UI)
   ```
2. **HTTP Endpoints:**
   - `GET /api/health` — model & API key readiness check
   - `GET /api/roof-tile/presets` — 7 curated hackathon test scenarios (Beaver tail, Frankfurt pan, Asbestos alert, Photo vs. Transcript conflict, Blurry/Finger bad photo, Transcript-only, Non-roof meter cabinet)
   - `POST /api/roof-tile/analyze` — multipart form (`photo`, `transcript`, `preset_id`) → `RoofTileAnalysisResponse`
   - `POST /api/roof-tile/confirm` — JSON (`{ analysis, decisions }`) → `ConfirmDecisionsResponse`
3. **Langfuse Tracing Hook:**
   Replace `from openai import AsyncOpenAI` in `backend/app/pipeline.py` with `from langfuse.openai import AsyncOpenAI` — all 3 stages use standard `client.chat.completions.parse(...)` so Aditya's tracing hooks in with a 1-line swap.
