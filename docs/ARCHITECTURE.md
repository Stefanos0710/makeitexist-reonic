# Site Visit Copilot architecture

The **FastAPI project owns the visit**. React submits evidence and displays the current checklist. The pipeline proposes answers with source references, and the project carries consultant decisions forward when new evidence arrives.

[Runtime boundaries](#runtime-boundaries) · [Evidence to checklist](#evidence-to-checklist) · [One answer over time](#one-answer-over-time) · [Review and Finish](#project-state-and-the-review-queue) · [Code map](#code-map)

## Runtime boundaries

<picture>
  <source media="(max-width: 600px)" srcset="media/runtime-boundaries-mobile.svg">
  <img src="media/runtime-boundaries.svg" alt="React submits visit requests to the FastAPI process, which owns in-memory projects and the visit pipeline. Uploaded files and analysis caches live on the local filesystem. Live requests use external provider APIs.">
</picture>

| Boundary | State it owns | How it is used |
| --- | --- | --- |
| **React and Vite** | Active project snapshot, capture controls, and open sheets | The visit hash reopens a project by ID. Vite on port 5174 forwards project and Maps viewer requests to the API on port 8010. |
| **FastAPI process** | `PROJECTS` in RAM, including answers, reviews, address, photos, and revision | Evidence mutates and recomputes a visit. Reloading the page can reopen the same running project. Restarting the server clears project records. |
| **Local filesystem** | Uploaded media in `out/projects/<pid>/`. Analysis caches in `out/cache/` and `cache/` | New photo names use a content hash scoped to the project. Byte-identical demo photos keep their fixture names. Caches can speed another analysis, and the project record is held in RAM. |
| **Providers** | Maps and imagery, model inference, speech services, and optional traces | The API calls configured providers in live mode. The live follow-up UI can also connect to ElevenLabs. Offline extraction uses agent-specific fixtures or cached observations. |

The shared pipeline lock protects runs that temporarily set the offline flags. Individual agents and photo or transcript workers can still run concurrently inside a visit. Audio transcription and follow-up have distinct provider paths. [Project state and mode](../copilot/api/app.py) · [Vite proxy](../frontend/vite.config.ts) · [Follow-up integration](agents/VOICE.md#mia-and-lena-follow-up)

## Evidence to checklist

```mermaid
sequenceDiagram
    accTitle: Evidence request from capture to review
    actor U as Consultant
    participant UI as React visit
    participant API as Project API
    participant P as Visit pipeline
    U->>UI: Take a photo or upload evidence
    UI->>API: POST /ingest
    Note over U,UI: Capture closes and the checklist stays available
    Note over API: Per-project write lock
    API->>P: Run with the accumulated evidence and overrides
    Note over P: Photo sorter first, then four domain agents in parallel
    P-->>API: Candidates merged by item ID and confidence gated
    API->>API: Apply project overlays and derive review delta
    API-->>UI: Current state + batch_delta + upload feedback
    U->>UI: Confirm an answer or enter a correction
    UI->>API: POST /items/review with expected_version
    API-->>UI: Updated checklist and pending review batches
```

1. **Ingest.** `/ingest` validates files and accepts optional replacement, target part, or exterior-side parameters. `/address` and `/voice` feed the same project recomputation. The analysis runs inside the HTTP request while the UI remains available.
2. **Build context.** Flatten the Reonic template, then pass its items, accumulated photos and notes, current transcript and address, and known human overrides to the pipeline as `VisitContext`.
3. **Extract.** The photo sorter fills shared photo slots and contributes heating facts. Its labels help route evidence to roof and electrical. Electrical, roof, site/geo, and voice return candidates and flags concurrently. An unexpected agent exception becomes a low flag and other agents can continue.
4. **Combine.** Cross-check answers with the same item ID, apply confidence rules, then hand the result back to the project. The project handles stored Lena fills, targeted photo attachments, and separately reviewed roof subfields.
5. **Publish.** `_run_with_delta` compares old and new results for changed values, statuses, flags, retakes, and roof insights. The response contains the full project state plus `batch_delta`. The frontend renders pending work from current project state.

[Ingest and review routes](API.md) · [Visit context](../copilot/agents/base.py) · [Orchestrator](../copilot/orchestrator.py) · [Photo sorter](agents/PHOTO_SORTER.md)

## One answer over time

Item IDs identify checklist fields. Repeated display titles in the PV and heat-pump blocks can refer to different IDs. Part IDs identify selectable options or photo slots. The checklist evaluates its inherited visibility conditions before showing fields and before checking required answers.

```mermaid
flowchart TD
    accTitle: How a proposed checklist answer reaches review
    candidates["Candidates and source evidence"] --> merge["Cross-check by item ID"]
    merge -->|"Sources disagree"| conflict["Conflict · choose a value"]
    merge -->|"One value remains"| gate{"Confidence ≥ 0.70?"}
    gate -->|"Yes"| estimate["AI estimate"]
    gate -->|"No"| check["Human check · value cleared"]
    conflict -->|"Consultant selects or edits"| verified["Human-verified answer"]
    check -->|"Consultant supplies a value"| verified
    estimate -->|"Confirm or edit"| verified
    verified -.->|"New qualifying contradictory evidence"| conflict
```

The diagram follows the ordinary scalar or list answer path. A field with no available answer can remain `missing`. Cross-check can pool evidence from agreeing candidates and raise confidence. Source disagreement can produce a conflict before the shared confidence gate runs. Some agents and the YAML rule engine apply their own confidence rules earlier.

| Contract | Representation |
| --- | --- |
| `ItemResult.value` | Radio uses option text. Checkbox uses a list of option texts. Freetext uses a string. Image uses `{part_id: [filenames]}`. |
| `ItemResult.status` | `filled`, `missing`, `conflict`, or `needs_human`. |
| `ItemResult.review_state` | `ai_estimate`, `confirmed_by_user`, or `corrected_by_user` after a value is accepted. |
| `Evidence` | Photo filename and optional box, transcript segment and quote, source metadata, rule evidence, or human input. Photo boxes use normalized `[x_min, y_min, x_max, y_max]`. |

**Example.** A consultant confirms a meter number and the API records the supporting filenames. A rerun on that evidence retains the answer. A different, sufficiently confident reading on a new photo can reopen the field as a conflict. The merge checks whether the human override acknowledges previous filenames or segments. Image slot attachments follow separate project logic. [Merge implementation](../copilot/crosscheck.py) · [Regression for new evidence](../tests/test_pipeline.py) · [Shared schema](../copilot/schema.py) · [Reonic template](../data/checklist.example.en.json)

## Project state and the review queue

The project API derives the queue from current checklist items and flags. When a newer batch claims an item, the server removes it from older batches. `Project.pending_reviews()` filters resolved, missing, and hidden items and retains active flags and retakes. The React visit displays those batches through `syncedJobs`. [Queue builder](../copilot/api/app.py) · [Visit screen](../frontend/src/screens/ChecklistHomeScreen.tsx)

| Action | Effect |
| --- | --- |
| **Confirm or correct** | Saves a human answer and acknowledges the evidence references used when reviewing. |
| **Keep AI** | Removes the eligible estimate from the batch. The item stays an AI estimate. |
| **Replace a rejected photo** | Removes the old photo from active evidence and reruns the pipeline with the new attachment. |
| **Acknowledge a flag** | Records the action against the flag key. Some flags can also be superseded by a corrected answer. |

Two version checks protect editing. A per-project lock serializes writes, and the frontend can ignore an older response using the project revision. A review can also send the item version it saw. When that version has changed, the API can return HTTP 409 so the client can reload current evidence before saving. [Review endpoints](API.md#review-finish-and-export)

### Finish and export

Finish checks visible required values and image parts, open conflicts and human checks, and active unacknowledged high flags. Filled AI estimates may pass. A blocked Finish returns the relevant sections and item or part IDs. Export includes answers, evidence, flags, site and roof results, and human verification metrics. [Readiness rules](../copilot/review.py) · [Handoff UI](../frontend/src/components/EngineerExportModal.tsx)

## Code map

| To trace | Start here |
| --- | --- |
| Frontend request, project revision, and review control | [React entry point](../frontend/src/App.tsx) · [Visit screen](../frontend/src/screens/ChecklistHomeScreen.tsx) · [API client](../frontend/src/api/copilotApi.ts) · [Design system](../frontend/DESIGN_SYSTEM.md) |
| Provider observation or agent rule | [Photo sorter](agents/PHOTO_SORTER.md) · [Electrical](agents/ELECTRICAL.md) · [Roof](agents/ROOF.md) · [Site and Maps](agents/SITE_GEO.md) · [Voice](agents/VOICE.md) |
| Checklist visibility and review logic | [Checklist adapter](../copilot/checklist.py) · [Cross-check](../copilot/crosscheck.py) · [Project API](../copilot/api/app.py) |
| Model quality or end-to-end regression | [Evaluation figures](RESULTS.md#llm-benchmarks) · [Tests and fixtures](TESTING.md) |

The guided electrical API, standalone Maps viewer, Agent Lab, roof prototype, and Streamlit voice demos are separate surfaces. See their entry points in the [API reference](API.md#viewers-and-standalone-routes).
