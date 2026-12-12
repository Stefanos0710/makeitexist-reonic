# Site Visit Copilot engineering guide

Read [AGENTS.md](AGENTS.md) before changing code. Load the [Reonic UX workflow skill](.agents/skills/reonic-ux-workflow/SKILL.md) and [Reonic design system skill](.agents/skills/reonic-design-system/SKILL.md) before changing an agent, API endpoint, or UI component. The [design system](frontend/DESIGN_SYSTEM.md), [demo spec](docs/DEMO_WORKFLOW_SPEC.md), and [mobile storyboard](docs/demo_walkthrough_deck.html) describe the intended UX. Use the API and its callers below to verify current behavior.

Reference guides cover the [runtime and review flow](docs/ARCHITECTURE.md), [project API](docs/API.md), and [tests and evaluations](docs/TESTING.md). Each agent has its own guide for inputs, outputs, configuration, and diagnosis.

[Photo sorter](docs/agents/PHOTO_SORTER.md) · [Electrical](docs/agents/ELECTRICAL.md) · [Roof](docs/agents/ROOF.md) · [Site and Maps](docs/agents/SITE_GEO.md) · [Voice](docs/agents/VOICE.md)

## Main app

Site Visit Copilot helps a solar and heat-pump consultant turn an address, site photos, and conversations into a Reonic checklist with evidence, review tasks, and an engineering handoff.

```text
React / Vite → Project Store API → VisitContext
                                     ├─ photo_sorter assigns photo categories and slots
                                     └─ electrical, roof, site_geo, and voice run concurrently
                                          → crosscheck → confidence gate → project state + batch_delta
                                          → Checklist Home / Toast Stack → Finish → JSON export
```

- Projects opens visits for Solar PV, Heat Pump, or both. The Hub renders the applicable sections in API order. A direct link such as `#/visit/<id>/address` restores the visit and section. The API client checks the project shape before rendering and shows an error if an older API returns an incompatible response. [App](frontend/src/App.tsx) · [Checklist](frontend/src/screens/ChecklistHomeScreen.tsx) · [API client](frontend/src/api/copilotApi.ts)
- The API keeps an in-memory project index and saves visits as `out/projects/<id>/visit.json` by default. It reloads saved visits at startup. `REONIC_PROJECT_STORE` selects the directory for visit snapshots and uploaded evidence. Mutations use a per-project lock, project revisions guard against stale UI responses, and versioned item edits can return HTTP 409. [Project API](copilot/api/app.py)
- `capturePhoto` closes capture when processing starts. Address, voice, and upload results update the same project. The API returns the updated state, and review batches surface new findings in the applicable section. [Checklist](frontend/src/screens/ChecklistHomeScreen.tsx) · [Project API](copilot/api/app.py)
- Follow the Golden UX Rule in [AGENTS.md](AGENTS.md). Review work stays compactable and tracks live checklist state. Use the shared `ChecklistRow`, `CalloutBanner`, `ToastDock`, and `ReviewSheet`, with directly editable fields, side-by-side conflict candidates, Reonic tokens, and Phosphor bold icons. Generic completion messages belong outside the review queue.

## Checklist and review contract

- [data/checklist.example.en.json](data/checklist.example.en.json) is the checklist loaded by the app. [copilot/checklist.py](copilot/checklist.py) flattens fillable rows and evaluates visibility using prerequisite item and part IDs. Store and merge by item ID. Titles can repeat across PV and heat-pump blocks, and one observation may need to produce an answer for each applicable ID.
- [copilot/agents/base.py](copilot/agents/base.py) defines `VisitContext` and `AgentOutput`. Each agent returns candidates and flags via `run(ctx)`. [copilot/schema.py](copilot/schema.py) owns the unified `ItemResult`, `Evidence`, `Flag`, and `PhotoLabel` contracts. Values are exact option text for Radio, a list of option texts for Checkbox, a string for Freetext, and `{part_id: [filenames]}` for Image. Coordinate shared schema changes with the team.
- [copilot/orchestrator.py](copilot/orchestrator.py) routes photos, isolates agent failures, and passes candidates to [copilot/crosscheck.py](copilot/crosscheck.py). A disagreement becomes `conflict` with an empty value and source evidence. A human confirmation or correction records acknowledged photo and segment references. A later qualifying, contradictory answer with a new photo or segment can reopen that reviewed item.
- [copilot/review.py](copilot/review.py) turns provisional fills below **0.70** into `needs_human` and keeps the candidate in the note. Filled `ai_estimate` items are yellow and may pass Finish. The `confirmed_by_user` and `corrected_by_user` states are green. **Keep AI** clears eligible queue entries and leaves them yellow. Finish checks visible required answers and photo parts, open conflicts and human checks, and active unacknowledged high flags.
- Attach the best available evidence to each proposal or flag. Photo evidence can include a `region` and a normalized `box` of `[x_min, y_min, x_max, y_max]`. [copilot/annotate.py](copilot/annotate.py) and [PhotoWithBoxes.tsx](frontend/src/components/PhotoWithBoxes.tsx) render these. Use stable flag codes such as `retake_photo` and `outdated_cabinet`. Callouts can include an explanation and an optional `append_note` suggestion.

## Agent notes

| Agent | Current behavior and code to read | Offline inputs |
| --- | --- | --- |
| **Photo sorter** | Runs first. A low-detail vision pass assigns category, quality issues, and checklist photo slots. Roof and electrical own their specialist slots. The sorter fills other slots such as heating, outdoor heat-pump location, wall penetrations, and scaffolding. Its tank and instantaneous-heater observations feed [heating.yaml](copilot/rules/heating.yaml), so photo evidence can conflict with an account from the transcript. Failed or unknown classification can leave a photo unlabelled for specialist analysis. [Sorter](copilot/agents/photo_sorter/agent.py) | `SORTER_OFFLINE=1` uses [LABELS.csv](data/images/LABELS.csv) and [generated labels](copilot/synthetic.py). |
| **Electrical** | Structured photo observations → deterministic visit facts with source regions → YAML rules and direct checklist fills. Reads meter and cabinet labels, OBIS 1.8.0 and 2.8.0 close-ups, and service-connection evidence. Rules cover cabinet replacement, meter changes and merging, main fuses, and wallboxes. Wooden backing or screw fuses can raise an `outdated_cabinet` callout. An unreadable meter can raise a retake without inventing digits. [Agent](copilot/agents/electrical/agent.py) · [Aggregation](copilot/agents/electrical/aggregate.py) · [Rules](copilot/rules/electrical.yaml) | `ELECTRICAL_OFFLINE=1` uses [electrical golden observations](data/images/electrical_golden.json) and [synthetic observations](copilot/synthetic.py). |
| **Roof** | Structured results cover tile profile, photo quality, suspected asbestos, moss and condition, defects, obstacles, and visible PV or solar thermal. Tile classification prefers close-ups, can cross-check voice notes, and carries uncertainty into review. Moss and condition contribute to notes and flags. The project API also exposes them as separately reviewable `roof_insights` and selects a usable photo per field. Roof pitch usually comes through Maps or voice. [Agent](copilot/agents/roof/agent.py) · [Vision](copilot/agents/roof/vision.py) | `ROOF_OFFLINE=1` uses [roof golden observations](data/images/roof_golden.json). |
| **Site / geo** | Builds a pre-visit dossier from the address and converts eligible results to checklist candidates with geo evidence. Project state also exposes a summary and 3D viewer data. See the provider flow below. [Checklist adapter](copilot/agents/site_geo/agent.py) · [Dossier assembly](maps_agent/dossier.py) | `SITE_GEO_OFFLINE=1` forces [demo address fixtures](fixtures/demo.json). |
| **Voice** | Combines timestamped transcript segments and text voice notes. Structured extraction runs in overlapping chunks. Decision logic verifies quotes against the source, matches exact checklist options, surfaces hedged statements, and emits differing candidates for review. Covers customer wishes, timelines, ownership, existing systems, roof pitch, and hot water. Audio transcription prefers configured ElevenLabs Scribe and can fall back to OpenAI STT. [Agent](copilot/agents/voice/agent.py) · [Extraction](copilot/agents/voice/extract.py) | `VOICE_OFFLINE=1` reads matching extraction cache entries in `out/cache/voice/`. A new transcript can yield zero extracted facts with an empty cache. |

### Maps providers and 3D

- In the Address section, **Pin & analyze** runs geocoding. The UI offers a suggested address when Maps returns a partial building match or an offline fixture closely matches the typed address. A failed lookup preserves the saved address. **Save without map lookup** records the typed address without adding Maps evidence. Offline mode looks up demo addresses from fixtures. [Address form](frontend/src/screens/ChecklistHomeScreen.tsx) · [Project API](copilot/api/app.py) · [Dossier lookup](maps_agent/dossier.py)
- `build_dossier` geocodes first, requests Google Solar Building Insights, then fans out to Bavarian LoD2 building footprints, grid operator lookup, monument WMS, regional priors, and aerial vision. Solar Data Layers or Bavarian DOP20 can supply aerial imagery. Optional outputs include a terrain and roof surface model, LoD2 solids, parcel context, and a 3D roof scene. Street View facade analysis checks visible features across usable views and can corroborate or question aerial results. Set `MAPS_STREETVIEW=0` to disable it. [Dossier](maps_agent/dossier.py) · [Facade](maps_agent/facade.py) · [3D viewer](web/viewer3d.js)
- The Maps contract uses `ItemAnswer` with `stage="pre_visit"`, provider evidence references, and a **0.80** floor for a filled dossier item. [checklist_map.json](checklist_map.json) supplies full item and option IDs. The unified adapter converts those results to `ItemResult` for the shared checklist review gate. Standalone Maps reads `MAPS_MOCK` directly. In the unified app, project offline mode forces fixtures, and a configured Google key enables the live adapter path for live projects. [Maps contract](maps_agent/contract.py) · [Schema](schema/visit-result.schema.json) · [Adapter](copilot/agents/site_geo/agent.py)
- Provider coverage varies and Google Solar's nearest roof can be the wrong building. Preserve source attribution, ambiguity, and missing-data notes. The dossier includes provider licences. The on-disk Google Solar caches use a 30-day TTL. Import local Bavarian geometry with `python -m maps_agent.import_lod2 <lat,lng>` into the default directories `data/buildings/` and `data/lod2_3d/`. [Validation and known limitations](eval/MAPS_VALIDATION.md) · [Importer](maps_agent/import_lod2.py)

### Voice follow-up

Mia's “Before You Leave” prompts and the Lena follow-up use the current checklist to build questions and context. The Lena path can pull a completed ElevenLabs conversation by ID, accept supplied turns, or take in-app answers. An unfinished call returns HTTP 202 and the UI polls. Call answers feed checklist review. Live call integration uses `ELEVENLABS_API_KEY` and `ELEVENLABS_AGENT_ID`. [Question bank](copilot/agents/voice/questions.py) · [Assistant](copilot/agents/voice/assistant.py) · [Call answers](copilot/agents/voice/call_answers.py) · [React sheet](frontend/src/components/SendLenaSheet.tsx)

## HTTP entry points

The main FastAPI app publishes OpenAPI at `/docs`. In the project routes below, suffixes are relative to `/api/projects/{pid}`.

| Area | Routes and behavior |
| --- | --- |
| Projects and demo data | `GET/POST /api/projects`, `GET /api/projects/{pid}`, `PATCH /metadata`. `GET /api/system-status` reports configured capabilities. `GET /api/demo-photos`, `/api/demo-addresses`, `/api/demo-transcripts`, and `/api/photos/{name}` support the demo UI. |
| Evidence | `POST /address` takes JSON. `POST /ingest` takes multipart photos, demo names, optional transcript or text note, and optional retake, target photo part, or exterior side. `POST /voice` takes multipart audio, text, or transcript. These calls normally return project state with `batch_delta`. Ingest also reports accepted and rejected files and can return a null delta if every file is rejected. |
| Review and handoff | `POST /items/review`, `/items/confirm`, `/roof/review`, and `/review-queue/{batch_id}/keep`. Supply `replaces` with a retake or remove a rejected photo via `DELETE /rejected-photos/{name}`. `POST /capture-360/{action}` accepts `skip` or `resume` for four-side exterior capture. `POST /finish` returns readiness and blockers. `GET /export` returns checklist, evidence, flags, and verification metrics. |
| Follow-up and Maps | `GET /lena/session` and `/mia`, `POST /lena/pull`, `POST /mia/answer`, and `GET /mia/widget`. `GET /dossier` and `/view3d` expose project Maps data. Root-level routes include `POST /maps/dossier`, `/maps/facade-photo`, `/maps/room`, and the `GET /maps-viewer` page. |

### Standalone surfaces

- **Guided electrical capture** uses its own FastAPI app at `copilot.guided.api:app` and `/api/guided`. Session actions cover photos, answers, skip, reopen, summary, and confirm. Branches come from [electrical.yaml](copilot/guided/parts/electrical.yaml), and the session reuses electrical observations, facts, rules, and the Finish gate. [Guided API](copilot/guided/api.py) · [Session](copilot/guided/session.py)
- **Agent Lab** is a developer UI for inspecting sorter, electrical observations and regions, aggregated facts, fired rules, and final answers. Run `python -m copilot.lab` on port 8765 or use `--port 8001` for the frontend's Lab link. [Lab](copilot/lab/app.py)
- **Maps standalone** runs with `python -m uvicorn main:app` and serves the dossier viewer at `/`. **Roof tile PoC** has its own frontend and FastAPI gatekeeper, tile and condition specialists, review actions, and tests under [roof_tiles_classifications/](roof_tiles_classifications/README.md). The main visit pipeline calls `copilot.agents.roof`.
- **Streamlit** has a [voice sandbox](app/voice_demo.py) and [mobile voice and house walkthrough](app/mobile_app.py). The original [pipeline screen](app/streamlit_app.py) is a placeholder. [Voice and house demo guide](docs/DEMO_GUIDE_HARISMITHA.md)

## Run and verify

From the repo root in an activated Python environment:

```bash
python -m pip install -r requirements.txt
python -X utf8 -m uvicorn copilot.api.app:app --host 127.0.0.1 --port 8010
```

In another terminal:

```bash
npm --prefix frontend ci
npm --prefix frontend run dev
```

Open `http://127.0.0.1:5174/`. Vite proxies the API and Maps viewer routes to port 8010 by default. If 8010 is occupied by an older API, start the API from this checkout on a free port and set `API_TARGET` before starting Vite. The Projects screen uses the mode reported by `/api/system-status`. With no OpenAI key the default is offline. [Vite configuration](frontend/vite.config.ts)

Configure optional keys and models via [.env.example](.env.example). Import `openai` and `observe` from [copilot.tracing](copilot/tracing.py) for Langfuse wiring. Keep `.env`, Reonic source photos, raw transcripts, and private output caches local. Use `python scripts/setup_data.py <folder-or-zip>` when a demo or live evaluation needs the original Reonic assets. The committed generated photos and golden labels support offline development. [Data guide](data/README.md)

### Phone preview and pairing

Desktop browsers show an interactive iPhone 14 Pro frame on a white dotted background. The device scales uniformly from a 428 × 868 layout, so resizing the window preserves the proportions and the app inside it. The iframe shares visit navigation with the desktop URL. Touch-first browsers open the full-screen app. [Phone preview](frontend/src/PhonePreview.tsx) · [Frame styles and template license](frontend/src/phone-preview.css) · [Visit routing](frontend/src/visitWindow.ts)

1. Open the app on the computer running Vite. Click the **Pair phone** QR icon beside the preview. The icon grows on hover or keyboard focus.
2. Choose a connection.
   - **Wi-Fi or Ethernet:** Connect the phone and computer to the same local network. Select the computer’s corresponding adapter under **Connection**.
   - **iPhone over USB:** Connect a USB data cable, enable **Personal Hotspot**, and tap **Trust** if prompted. If Windows needs the driver, install Apple Devices or iTunes. Choose **USB tethering** or the new Ethernet adapter under **Connection**.
   - **Android over USB:** Connect a USB data cable, enable **USB tethering** in the phone’s hotspot and tethering settings, and select the new USB or Ethernet adapter under **Connection**.
3. Scan the QR code with your phone and tap **Connect**. If a visit or section was open when the code was generated, the phone opens there. Both devices use the same project store. Use **Disconnect phone** on the computer to end the session.

Pairing runs in Vite dev and preview. The Vite server accepts requests on local IPv4 interfaces and checks the pairing session before serving the app or proxying the API to the phone. FastAPI can stay bound to `127.0.0.1`. The QR code is single-use, expires after ten minutes, and changes when you switch adapters. Pairing allows one active phone session for up to eight hours. A Vite restart clears the session. Use a trusted local network for the HTTP preview. [Pairing middleware](frontend/phonePairing.ts) · [Pairing sheet](frontend/src/components/PairPhone.tsx)

- If the phone cannot open the link, check the selected adapter, the Vite port in the terminal, Windows Firewall on the private network, and whether the network allows devices to reach each other. A tethered phone must appear as a network adapter on the computer.
- The paired HTTP app uses the phone’s native camera picker. Live in-browser camera and microphone access require a secure browser context. [Capture screen](frontend/src/components/CaptureScreen.tsx)
- The pairing flow and adapter switching were verified in an emulated mobile browser. Physical USB testing on iPhone and Android remains pending.

### Test cases and evaluations

Run the offline suite and case scorecard before pushing to `main`, as directed by [AGENTS.md](AGENTS.md). Example for PowerShell with Langfuse credentials unset:

```powershell
$env:ELECTRICAL_OFFLINE = "1"
$env:ROOF_OFFLINE = "1"
$env:SORTER_OFFLINE = "1"
$env:SITE_GEO_OFFLINE = "1"
$env:VOICE_OFFLINE = "1"
python -X utf8 -m pytest
python -X utf8 eval/run_cases.py
npm --prefix frontend run build
```

- [tests/](tests/) covers shared checklist, rules, merge, gating, the agents, guided capture, and Maps providers and geometry. [test_api.py](tests/test_api.py) exercises the project flow, including rejected and replaced photos, targeted capture, reopened visits, stale edits, address and voice, and Finish blockers. The [Maps regression matrix](tests/test_maps_validation.py) contains strict expected failures tracked in the [Maps validation report](eval/MAPS_VALIDATION.md). Run the roof PoC's own pytest suite from `roof_tiles_classifications/backend/`.
- [eval/run_cases.py](eval/run_cases.py) compares item values, statuses, and expected flag text from `expected.json`. It writes per-case JSON and `out/scores.json`. Pass a case-name substring to run a subset. The scorecard reports mismatches in its metrics. Inspect those metrics alongside the process exit code.
- [eval/cases/](eval/cases/) has ten runnable cases. **02, 04, 07** cover old and modern electrical equipment, unreadable evidence, and retakes. **03, 09** cover a hot-water conflict and an instantaneous heater. **08** covers roof tile type, damage, and solar thermal. **10–13** use [held-out generated photos](eval/synthetic/README.md) for readable meters, older equipment, difficult two-meter photos, and existing PV and heating equipment.
- Specialist evaluations live under [eval/](eval/): `electrical_eval.py` and `compare_models.py` measure observations, box overlap, and model performance, `roof_live_eval.py` evaluates the roof PoC, `voice_eval.py` and `voice_persona_suite.py` cover extraction and simulated follow-up calls, and `run_maps.py` checks public-site dossier accuracy. Live runs depend on provider keys and their respective sample data.
