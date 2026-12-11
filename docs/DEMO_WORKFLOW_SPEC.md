# Site Visit Copilot — End-to-End Demo Workflow & Team Alignment Spec

> **Purpose:** Align the entire team (**Benno, Donghyun, Stefano, Harismitha, Aditya**) on the exact end deliverable, 5-minute demo user story, UX state machine, backend API contract, and per-person ownership before consolidating into the unified app.
>
> **Golden UX Rule (Mobile-First):** *At any point, any interaction can be abandoned for the user to add a photo or fill in information. Anything unresolved, needing review, or autofilled and never seen lives in the **bottom Toast Stack**. Every single dialog except the **take-picture screen (`📷`)** opens by tapping that Toast Stack (or clicking deeper inside a dialog) and can be **compacted (`⌄`) right back into the stack** without losing progress.*
>
> **Core Principle:** *Effortless capture, zero-friction confirmation, never invent.* Any checklist built from `data/checklist.types.ts` renders automatically; 3 hero domains (**Roof + 360° 3D**, **Electrical**, **Address/Maps**) get bespoke Duolingo-style visual widgets.

---

## 1. The 5-Minute Demo User Story (Beat-by-Beat)

| Beat | Actor Action | Backend Pipeline Triggered | UI Behavior & State Change | Owner(s) |
|---|---|---|---|---|
| **1. Create Project** | Salesperson clicks **Create New Customer**, enters project name (e.g. *"Family Weber"*). | `POST /api/projects` loads `data/checklist.example.en.json` and flattens fillable items (`copilot/checklist.py`). | Empty checklist overview opens, subdivided by Reonic sections (`PV: Basic customer info`, `Building & scaffolding`, `Roof planning`, `Meter cabinet`, `Heat pump`, `Grid registration`). Project settings drawer lets user edit metadata (family name, notes) or manually tap obvious fields (e.g. *Single-family house*). | Unified UI |
| **2. Address → Auto-Enrich** | User picks the home address on a **Google Maps-style picker** in Project Settings and closes it. | `POST /api/projects/{id}/ingest` (`address`) → `site_geo` agent (Google Maps / Solar API + subsidies). | Wide floating **Activity Toast** appears at bottom-center: `"Analyzing address details…"`. As results arrive, fields populate across the checklist with **preliminary yellow checkmarks** (`Autofilled by AI`). User taps one section, clicks **Confirm** on one row (turns **green**), edits another row (turns **green / corrected**). | **Stefano** (`site_geo`) + UI |
| **3a. Roof Photo → Duolingo Review** | User taps the **Camera FAB** (bottom-right) and snaps a close-up of the roof tiles. App returns immediately to the home overview. | `POST /api/projects/{id}/ingest` (`photo`) → `photo_sorter` → `roof` agent (Tile Type, Mossiness, Roof Condition, Asbestos check). | Bottom Activity Toast shows `"Analyzing image…"` → `"Roof planning: 3 items updated — Tap to review"`. Tapping the toast **expands it upward into a full Review Sheet**, sectioned by checklist part, showing **only items affected by this image**. Roof items show **Duolingo-style SVG chips** with inline confidence pills (`93%`). User confirms, edits, or leaves untouched (stays yellow). | **Benno** (`roof` + SVGs) |
| **3b. Outside House → 360° 3D Capture Help** | User steps back and takes an exterior photo of the house. | `photo_sorter` detects `whole_roof` / exterior facade → activates **360° Guided Capture** tracking 4 sides (Front, Right, Back, Left) → triggers 3D roof reconstruction. | Toast suggests `"Outside view (1/4 angles) · Build 3D?"`. Expanding shows a top-down **4-Angle House Compass** prompting 3 more sides (`📷 Capture Next Angle` or `Skip 360°`). Once 4/4 sides are captured, a **3D Outside View** preview appears and auto-fills **Roof pitch** (`28°`), **Scaffolding areas (all sides)**, and ticks **Photo quality: multiple angles**. | **Benno** + **Harismitha** (3D Roof) |
| **4. Basement: Blurry Photo → Retake → OCR** | In the basement, user taps Camera FAB and takes a blurry/glare photo of the meter. | `ingest(photo)` → `photo_sorter` / `electrical` quality gate rejects unusable photo (`blur` / `reflection` / `finger`). | Bottom toast pulses amber: **`"! Blurry image — Tap to review"`**. Tapping expands the dialog: *"Too blurry/glare to read meter number — please retake"* + 1-tap **Retake** button. User retakes sharp photo → toast updates → dialog shows **`Meter number` / `Electronics Box ID` autofilled via OCR**. User corrects 1 digit and taps **Confirm**. | **Donghyun** (`electrical` + `photo_sorter`) |
| **5. Basement: Incompatible Cabinet Callout** | User snaps the open meter cabinet (old wooden board + screw fuses). | `ingest(photo)` → `electrical` vision + YAML rule engine (`copilot/rules/electrical.yaml`). | Bottom toast pulses red (**Alert**). Expanding the dialog shows affected fields *plus* a prominent top callout: **`"Energy system appears to be heavily outdated and incompatible"`** with a **`?`** expandable explanation and a 1-tap **`"Add to further notes on electricity"`** button that appends the finding into the checklist's freetext notes. | **Donghyun** (`electrical` + YAML rules) |
| **6. Back Home: Bulk Upload (Transcript + 20 Photos) + Conflict** | At home/office, user bulk-uploads the meeting **transcript** (or voice note) + **~20 site photos**. | `ingest(photos[], transcript)` → `photo_sorter` → parallel `electrical`, `roof`, `voice`, `site_geo` → `crosscheck.merge`. | Activity Toast **auto-expands** into the Review Sheet after bulk upload finishes, showing all newly populated items grouped by section. A **Conflict card** pops up (e.g. *Photo: Frankfurt pan tile / Hot water tank* vs. *Transcript: Beaver tail / under-sink heater*): `"Transcript mismatches Photo AI estimation — please select correct option"` with expandable photo + verbatim quote evidence. User picks the right option and closes the dialog. | **Harismitha** (`voice`), **Donghyun**, **Benno**, `crosscheck.py` |
| **7. Finish Project Guardrail** | Home overview shows a mix of **fully human-confirmed (green)** sections, **AI-approved (yellow)** sections, and **1 unfilled** section. User clicks **Finish Project** at top. | `POST /api/projects/{id}/finish` validates finish gate rules. | **Small `!` exclamation badges** appear on sections that still have missing required fields, unresolved conflicts, or unacknowledged critical flags. Yellow (AI-approved) sections do **not** block Finish. User clicks the `!` sections, completes the remaining gaps, and clicks **Finish Project** again → **green checkmark** appears next to the project name! | Unified UI + Backend |
| **8. Engineer Handoff Overview** | User switches toggle to **Engineer Overview** (or exports JSON). | `GET /api/projects/{id}/export` emits completed Reonic checklist JSON + flags + provenance. | Downstream engineer sees a **Ready for Planning** summary: High-Risk Alerts pinned at top (Asbestos, Outdated Cabinet), `% Human Confirmed` vs `% AI Estimated`, every checklist value paired with **clickable photo/transcript evidence**, and a 1-click **Download / Copy JSON** button. | Unified UI + **Aditya** (Eval/Pitch) |

---

## 2. Item & Section State Machine (Team-Wide Visual Language)

Every fillable checklist item has **one visual state** derived from `status`, `review_state`, and `source_agent`:

| Visual State | Badge / Icon | Underlying Contract | Blocks "Finish Project"? |
|---|---|---|---|
| **Empty / Unfilled** | Grey hollow circle | `status: "missing"` | **Yes** (if `required: true`) |
| **Autofilled by AI** | **Yellow checkmark** | `status: "filled"`, `review_state: "ai_estimate"`, `source_agent != "user"` | **No** (allowed — counted as AI-estimated in Engineer Overview) |
| **Confirmed by Human** | **Green checkmark** | `status: "filled"`, `review_state: "confirmed_by_user"`, `source_agent: "user"` | **No** |
| **Corrected by Human** | **Green/Blue checkmark + "Edited"** | `status: "filled"`, `review_state: "corrected_by_user"`, `source_agent: "user"` | **No** |
| **Needs Human / Retake** | **Amber `!`** | `status: "needs_human"` (blurry photo, low confidence `< 0.70`, unreadable OCR) | **Yes** |
| **Conflict** | **Red/Orange conflict pill** | `status: "conflict"` (sources disagree — value stays `null` until human picks) | **Yes** |

### Critical Behavioral Rules (Agreed)
1. **Confidence Gate (`>= 0.70`):** Only pre-select an AI answer when `confidence >= 0.70`. Below `0.70`, leave value empty (`needs_human`), highlight top-2 candidates, and require a human tap.
2. **Clicking `X` / Dismissing a Review Dialog:** Leaves untouched items as **Yellow (`ai_estimate`)** — *never* silently upgrades them to `confirmed_by_user`.
3. **Human Confirmation & Later Contradictions:**
   - Human confirmations/edits are stored in `user_overrides` together with `acknowledged_evidence_refs` (the exact photo filenames / transcript segments already seen at confirmation time).
   - Re-running the pipeline on the **same** old evidence preserves the human's value (e.g., an OCR digit fix is never overwritten).
   - If a **brand-new** upload introduces genuinely **new contradicting evidence**, the item **re-opens as `status: "conflict"`** so the human sees the new discrepancy and resolves it explicitly.
4. **Signatures (`Signature` item type):** Excluded from the Finish gate (handled on-device at physical handover, matching `CONTEXT.md` and `copilot/checklist.py`).
5. **Section Rollup Status (on the One-Page Overview):**
   - Any required missing item, unresolved conflict, or unacknowledged critical flag → section shows **`!` badge** (blocks Finish).
   - Otherwise, if all filled items are human-confirmed/corrected → **Green checkmark** (*Human approved*).
   - Otherwise, if filled items exist and at least one is still `ai_estimate` → **Yellow checkmark** (*AI autofilled*).
   - Otherwise → **Empty / Grey**.

---

## 3. Core UI Architecture & Components

We build **one unified React + Tailwind + FastAPI app** wrapping `copilot/orchestrator.py` (superseding the empty `app/streamlit_app.py` placeholder for the live demo):

```
┌───────────────────────────────────────────────────────────────────┐
│  [R] Family Weber [✓]   │  [Field Visit | Engineer Handoff]  [⚙]  │
│                                                  [Finish Project] │
├───────────────────────────────────────────────────────────────────┤
│  Checklist Overview (auto-rendered from checklist.example.en.json)│
│  ┌─────────────────────────────────────────────────────────────┐  │
│  │ ▸ PV: Basic customer info                  [Yellow ✓ 4/5]   │  │
│  │ ▾ PV: Roof planning                        [Green  ✓ 3/3]   │  │
│  │     • Tile type: [Duolingo 5-SVG Chips w/ inline 93%]       │  │
│  │     • Mossiness: [Duolingo 3-SVG Chips]   ▸ Details         │  │
│  │     • Condition: [Duolingo 4-SVG Chips]   ▸ Details         │  │
│  │ ▸ PV: Meter cabinet                        [Amber  ! Alert] │  │
│  │ ▸ Heat pump: Basics                        [Grey   0/4]     │  │
│  └─────────────────────────────────────────────────────────────┘  │
│                                                                   │
│        ┌──────────────────────────────────────────┐     ┌────┐    │
│        │ ● 4 items updated · 1 alert  ▲ Review    │     │ 📷 │    │
│        └──────────────────────────────────────────┘     └────┘    │
│                 Floating Activity Toast               Camera FAB  │
└───────────────────────────────────────────────────────────────────┘
```

### Interaction Details (Mobile-First Toast-Stack Architecture)
- **Bottom Toast Stack (Persistent Universal Inbox — Wide, Centered beside `📷` FAB):**
  - **Every** async AI update, blurry alert, 360° capture prompt, outdated cabinet callout, and bulk conflict lands as a stacked card in the bottom Toast Stack (with visible stack-depth badge e.g. `2`).
  - **Nothing ever blocks the consultant:** even alerts & bulk uploads land cleanly in the stack so rapid photo snapping or manual checklist entry is never interrupted.
  - **Expand / Compact Symmetry:** Every dialog (except the direct `📷` camera screen) opens by tapping a toast in the stack, and every dialog has a **`⌄ Compact`** handle to fold right back into the stack mid-review with zero lost work!
  - Only explicit completion (`✓ Confirm`, `✕ Keep as AI`, `Skip 360°`, conflict resolution) removes a card from the stack.
- **Camera FAB (Bottom-Right) + Batch Upload (`📂`) + Voice/Note:**
  - Always reachable in the thumb zone; the **only** direct full-screen modal so snapping a photo is always 1 tap away from anywhere.
- **Decluttered Visual Density:**
  - Confidence scores live **inside** the selected chip (`93%`) — never in separate noisy banners.
  - AI reasoning, visual cues, and evidence thumbnails stay tucked inside a collapsed `▸ Details` toggle unless an item is **uncertain, conflicting, blurry, or flagged**.

---

## 4. Shared Backend API Contract (Wrapping `copilot/orchestrator.py`)

`copilot/schema.py` stays backwards-compatible (existing `ItemResult`, `Evidence`, `Flag`, `PhotoLabel` keep all current fields; we add optional `review_state` and `acknowledged_evidence_refs` for human approval tracking).

```mermaid
sequenceDiagram
    participant UI as React Frontend
    participant API as FastAPI Project Store
    participant Orch as copilot/orchestrator.py
    participant Agents as Parallel Agents (roof / electrical / site_geo / voice)

    UI->>API: POST /api/projects/{id}/ingest (address | photo | photos[] | transcript | voice_note)
    API->>Orch: run(VisitContext + accumulated inputs + user_overrides)
    Orch->>Agents: photo_sorter -> parallel agents -> crosscheck.merge
    Agents-->>Orch: AgentOutput (items + flags)
    Orch-->>API: ChecklistOutput
    API-->>UI: { checklist, batch_delta: { affected_item_ids, new_flags, rejected_photos, new_conflicts } }
    UI->>API: POST /api/projects/{id}/items/review (confirm | override | acknowledge_flag | add_note)
    API-->>UI: Updated ChecklistOutput + finish_readiness
```

### HTTP Endpoints

| Endpoint | Purpose | Key Request / Response Fields |
|---|---|---|
| `POST /api/projects` | Create new customer project | Req: `{ name, family_name?, checklist_path? }` → Res: `{ project_id, metadata, checklist, finish_readiness }` |
| `PATCH /api/projects/{id}/metadata` | Update customer metadata / address | Req: `{ family_name?, address?, lat?, lng? }` |
| `POST /api/projects/{id}/ingest` | Ingest 1 photo, bulk photos, transcript, voice note, or address | Multipart/JSON → Res: `{ checklist, batch_delta: { batch_id, affected_item_ids[], new_flags[], rejected_photos[], new_conflicts[] }, finish_readiness }` |
| `POST /api/projects/{id}/items/review` | Apply human Confirm / Override / Skip / Flag-Ack / Add-to-Notes | Req: `{ decisions: [{ item_id, action: "confirm"|"override"|"skip"|"cant_tell", value?, acknowledged_evidence_refs[] }], append_note?: { item_id, text } }` → Res: `{ checklist, finish_readiness }` |
| `POST /api/projects/{id}/finish` | Validate & finalize project | Returns `{ finished: true }` if no missing required items / conflicts / critical unacked flags, else `{ finished: false, blocking_sections: [{ segment, item_ids[], reasons[] }] }` |
| `GET /api/projects/{id}/export` | Engineer Handoff payload | Full Reonic-mapped JSON + provenance summary (`human_confirmed_pct`, `ai_estimated_pct`, `flags[]`) |

---

## 5. Team Ownership Matrix (Who Builds What)

Every agent plugs into `copilot/agents/<name>/agent.py` with the exact same `run(ctx: VisitContext) -> AgentOutput` signature so the UI works immediately with real or dummy/unfilled data:

| Owner | Module / Scope | Checklist Items & Flags Owned | Current Status | Next Milestone for Integration |
|---|---|---|---|---|
| **Benno** | `copilot/agents/roof/` + `roof_tiles_classifications/` + Unified UI shell | `Tile type` (Duolingo 5-SVG chips), `Roof mossiness` (3-SVG), `Roof condition` (4-SVG), `Photo of a roof tile`, `Photos of the roof surfaces`, `Solar thermal`, `Existing PV`; **Asbestos**, damage, moss, shading flags. | **Implemented** (`23/23` pytest, `4/4` eval cases at 100%, standalone Duolingo UI live) | Build unified React + FastAPI shell on top of `copilot/orchestrator.py` once team signs off on this spec. |
| **Donghyun** | `copilot/agents/electrical/` + `copilot/rules/electrical.yaml` + `photo_sorter/` | `Meter cabinet replacement`, `Meter change needed?`, `Meters need merging?`, `Meter number` (OCR), `Meter location`, meter & HAK photo slots, `Photo quality check`; **Outdated/incompatible cabinet** callout + blurry photo rejection. | **Implemented** (`electrical` agent + YAML rules + golden labels passing 100%) | Wire `photo_sorter/agent.py` (blur/glare/category routing) & expose `"Add to further notes"` text snippet in electrical high flags. |
| **Stefano** | `copilot/agents/site_geo/` | Address → `Property type`, `Roof area / footprint`, `Orientation`, `Solar irradiation`, `Distance to neighbouring buildings`, local **subsidies** lookup; cross-check roof size vs. photo agent. | Stub (`NotImplementedError`) | Implement `copilot/agents/site_geo/agent.py` returning `ItemResult`s + `Evidence(type="geo")` + map coordinates payload for UI. |
| **Harismitha** | `copilot/agents/voice/` (+ 3D roof pitch) | Speech-to-text for voice notes + transcript fact extraction (`Desired system size`, `Timeline`, `Ownership`, `Listed building`, `Hot water supply`, `Smart energy management`, `Competing offer`) with `Evidence(type="transcript", segment=..., quote=...)`; `Roof pitch` (Freetext). | Stub (`NotImplementedError`) | Implement `copilot/agents/voice/agent.py` so bulk transcript upload populates customer facts & triggers real photo-vs-transcript conflicts! |
| **Aditya** | `copilot/tracing.py` + `eval/` + Pitch & Demo | Langfuse tracing across every `@observe` agent call, `eval/cases/` synthetic test visits (blurry, conflict, asbestos, missing), accuracy scorecards, 5-min demo video & pitch deck. | Tracing + eval harness live (`eval/run_cases.py`) | Add end-to-end multi-agent conflict eval case (`eval/cases/case_10_full_visit_conflict/`) + Langfuse dashboard screenshots for Beat 4 of the demo rubric. |

---

## 6. Demo Fallback & Parallel Work Guardrails

- **Unfinished agents never block the UI:** `copilot/orchestrator.py` wraps every agent in `_safe()` — if `site_geo` or `voice` raises `NotImplementedError`, those sections simply stay cleanly unfilled (or can be driven by deterministic offline fixtures during rehearsals).
- **Offline / Cached Demo Safety:** Every vision agent (`electrical`, `roof`) caches structured outputs in `out/cache/` and supports `*_OFFLINE=1` golden mode so the live demo cannot be ruined by conference Wi-Fi or API rate limits.
- **Public Repo Data Rule:** Never commit Reonic `.jpg`/`.jpeg` photos or raw transcripts. Run `python scripts/setup_data.py <hackathon_data_folder>` locally to populate `data/images/` and `data/transcripts/`.
