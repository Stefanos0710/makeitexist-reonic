# Site Visit Copilot · Reonic track · CSEE x OpenAI Hackathon 2026

Photos + conversation from a home visit → a filled Reonic checklist, with **evidence for every answer** and
**flags** for what is missing, contradictory or easy to overlook (old meter cabinet, asbestos roof, …).

> **Decided Mobile-First UX Baseline (Read First):** [`AGENTS.md`](AGENTS.md) · [`.agents/skills/reonic-ux-workflow/SKILL.md`](.agents/skills/reonic-ux-workflow/SKILL.md) · [`docs/DEMO_WORKFLOW_SPEC.md`](docs/DEMO_WORKFLOW_SPEC.md) · Interactive 58-frame mobile storyboard: [`docs/demo_walkthrough_deck.html`](docs/demo_walkthrough_deck.html)

## Pipeline (separate steps, not one giant prompt)

```
photos ──► photo_sorter (vision: category, slot, quality) ─┐
                                                           ├─► electrical  (vision facts → YAML rules)
transcript / voice note ──► voice (STT + fact extraction)  ├─► roof        (tile type, condition, asbestos, obstacles)
address ──► site_geo (Maps / Solar API)                    ├─► site_geo    (area, irradiation, neighbours)
                                                           └─► voice       (wishes, timeline, ownership, hot water…)
                         all agents ──► crosscheck (agree / conflict / missing, conditions) ──► flags ──► UI
                                       user correction ──────────┘ (re-merge)
```

**Conflicts are flagged, not resolved.** If sources disagree (transcript: "small heater", photo: tank) the item gets
`status: conflict`, an empty value, all candidates with evidence, and a flag. The pipeline never picks a winner;
the consultant/planner decides in the UI.

## Repo structure

```
copilot/
  schema.py              shared output contract (ItemResult, Evidence, Flag, PhotoLabel) - don't change alone
  checklist.py           loads any Reonic checklist, flattens fillable items, evaluates conditions
  orchestrator.py        runs photo_sorter, then all agents in parallel, then crosscheck
  crosscheck.py          merges agents' answers: agree = filled, disagree = conflict (never auto-resolved)
  tracing.py             Langfuse + OpenAI wiring: import `openai` and `observe` from here
  annotate.py            draws evidence boxes on photos (red flag / green answer / dimmed = not relevant)
  agents/
    base.py              VisitContext (input) and AgentOutput (items + flags)
    photo_sorter/        Donghyun: photo -> category, checklist slot, quality   (implemented)
    electrical/          Donghyun: meter cabinet, meters, service connection box   (implemented)
    roof/                Benno (3D part: Harismitha): tile type, moss, condition, asbestos (implemented)
    site_geo/            Stefano: Maps / Solar API, neighbours, property type
    voice/               Harismitha: STT + transcript facts with segment quotes
  rules/
    engine.py            YAML rule engine (facts -> answers + flags, with evidence)
    electrical.yaml      electrical rules; add <agent>.yaml for your own rules
roof_tiles_classifications/  Interactive Duolingo-style Roof Tile UI (FastAPI + React/Tailwind SVGs)
app/streamlit_app.py     demo UI (TODO)
data/                    checklist, transcripts, photos (+ our labels)
eval/
  cases/<case>/          our synthetic site visits: photos.txt, transcript.json, expected.json, STORY.md
  run_cases.py           runs every case end to end and prints the score table
  score.py               value / status accuracy + flag recall
  electrical_eval.py     vision step vs golden labels (fields + box IoU)
  compare_models.py      same photos on several OpenAI models: accuracy, boxes, checklist score, latency, cost
tests/                   pytest, runs offline without API keys
```

## Add your agent (the contract)

1. Implement `run(ctx: VisitContext) -> AgentOutput` in `copilot/agents/<yours>/agent.py`.
   Until then it may raise `NotImplementedError`; a crash becomes a flag, never kills the pipeline.
2. Return `ItemResult(item_id=..., value=..., status=..., confidence=..., evidence=[...], source_agent="<yours>")`.
   Find item ids by title: `[i.id for i in ctx.checklist_items if i.title == "Tile type"]` (titles can repeat
   across blocks: fill every id). Value types: Radio -> option text, Checkbox -> list of option texts,
   Freetext -> str, Image -> `{part_id: [file names]}`.
3. Every answer needs evidence (photo file, transcript segment + quote, ...). No evidence -> `missing` or
   `needs_human`, never a guess. Don't resolve conflicts with other agents: the crosscheck flags them.
4. Add a test case in `eval/cases/` and a pytest; run `pytest` and `python eval/run_cases.py` before pushing.

Every agent returns `ItemResult` from [`copilot/schema.py`](copilot/schema.py):
`{item_id, value, status: filled|missing|conflict|needs_human, confidence, evidence[], note}`.

Team rules from [`docs/DEMO_WORKFLOW_SPEC.md`](docs/DEMO_WORKFLOW_SPEC.md) that the contract carries:
- **Confidence gate 0.70** (`CONFIDENCE_GATE`): below it don't pre-select. `value=None`, `needs_human`, top-2
  candidates in the note. The YAML rule engine applies it automatically (`engine.gate`).
- `ItemResult.review_state` (`ai_estimate` | `confirmed_by_user` | `corrected_by_user`, default `None`) and
  `acknowledged_evidence_refs`: agents leave them empty. `copilot/review.confidence_gate` marks filled AI answers
  `ai_estimate` (yellow) and gates non-rule items too; the API sets the human states (green) on review.
  `copilot/review.finish_readiness` is the shared Finish gate.
- `Flag.code` (stable id for the UI, e.g. `outdated_cabinet`, `retake_photo`), `Flag.explanation` (the "?" details),
  `Flag.append_note = {item_id, text}` (1-tap "Add to further notes"). `level: high` = critical, must be acknowledged
  before Finish.
- `Evidence.region` / `Evidence.box` (optional): where on the photo. `copilot/annotate.py` draws it.

## Setup

Run everything from the repo root.

```bash
python -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env                 # add OpenAI + Langfuse keys (never commit .env)
python scripts/setup_data.py ~/path/to/OneDrive_1_11-12-2026   # Reonic photos + transcripts (folder or .zip)
pytest                               # offline, no keys needed
python eval/run_cases.py             # score table over eval/cases
python -m copilot.orchestrator eval/cases/case_02_old_house_electrical   # full output JSON
streamlit run app/streamlit_app.py
```

## Electrical agent (Donghyun)

```
photo ──► vision (OpenAI Responses API, structured output: ElectricalObservation + region boxes, cached)
                                                                              copilot/agents/electrical/vision.py
      ──► aggregate (visit facts + which photo AND which region backs each fact, pure Python)
                                                                              copilot/agents/electrical/aggregate.py
      ──► YAML rules (decisions + flags, editable by domain experts)          copilot/rules/electrical.yaml
      ──► direct fills (meter number, location, photo slots, quality check)  copilot/agents/electrical/agent.py
      ──► annotate (boxes on the photo: red = flag, orange = human decides,   copilot/annotate.py
          green = backs an answer, grey = seen; the rest is dimmed = not relevant)
```

```bash
ELECTRICAL_OFFLINE=1 python -m copilot.agents.electrical data/images/img_hsizg1hsizg1hsiz.jpg data/images/img_z587n9z587n9z587.jpg
python -m copilot.agents.electrical --annotate <photos...>   # real vision model + annotated photos in out/annotated/
python eval/electrical_eval.py                       # vision vs. hand labels (fields + box IoU)
python eval/compare_models.py                        # several models: accuracy, boxes, checklist score, latency, $
```

Offline mode uses hand-labelled observations (incl. hand-drawn boxes), so the rule layer is testable without an
API key (`tests/test_electrical.py`, `tests/test_regions.py`).

**Regions (where on the photo).** The vision step also returns `regions`: one box per relevant component or problem
(`screw_fuses`, `wooden_board`, `meter_display`, `rating_label`, `closed_cover`, `glare`, `finger_or_object`, ...).
Every answer and flag carries photo `Evidence` with `region` + `box`, so the UI / annotate can show exactly which
part of which photo a flag comes from. The sales rep sees what to retake, the engineer what to check. Boxes come
from the model and are approximate (pointing at the thing, not pixel-exact segmentation); `compare_models.py`
measures how well each model points (IoU with the golden boxes). Problems that concern the whole photo (too dark,
blur) have no box and are listed as "whole photo".

**Spec alignment (`docs/DEMO_WORKFLOW_SPEC.md`).**
- Beat 4: a meter photo made unreadable by glare / blur / darkness gets a high `retake_photo` flag (AGENTS.md baseline) ("Too much glare to
  read the meter number: please retake this photo.") pointing at the glare box, and `Meter number` becomes
  `needs_human` (not `missing`, the photo exists). The photo sorter does the same for photo slots no agent owns.
- Beat 5: wooden board or screw-in fuses -> ONE high callout `outdated_cabinet`: "Energy system appears to be heavily
  outdated and incompatible", the reasons in `explanation`, every reason's box as evidence, and an `append_note`
  for *More information about the building* (the example checklist has no electrical notes field).
- Gate: "Meter change needed? = No" for a digital meter (60 %) and "Meter cabinet replacement = Not sure" (40 %)
  are no longer pre-selected; they become `needs_human` with candidates.
- `Meter cabinet number` (required) is read if a label is readable, else `missing` with what to photograph.

**Photo sorter** (`copilot/agents/photo_sorter/`, step 1). One cheap vision call per photo (`detail: low`) ->
category + quality issues -> `ctx.photo_labels` with the checklist slots. Domain agents skip photos the sorter put in
another domain. The sorter fills only the photo slots no agent owns (heating system + nameplate, heat pump
locations, wall penetrations, scaffolding). Offline (`SORTER_OFFLINE=1` or no key) it reads
`data/images/LABELS.csv`. Model: `OPENAI_SORTER_MODEL`, default = `OPENAI_VISION_MODEL`.

**Hot water (heat pump block).** The sorter also reports per photo whether a hot water tank or an instantaneous
heater is visible (`hot_water`; oil tanks and expansion vessels don't count). `copilot/rules/heating.yaml` turns
that into "How is hot water supplied?": tank -> Hot water storage tank; only an instantaneous heater -> that answer
plus a medium flag "a heat pump usually needs a new hot water tank" (`code: no_hot_water_tank`, 1-tap note for
"More information about the hot water"); heating photos without either -> `needs_human` ("ask: tank, combi boiler
or instantaneous heater?"). If the voice agent hears something else in the transcript, crosscheck shows a conflict
(spec beat 6, tested in `tests/test_photo_sorter.py`). Eval: `case_09_hot_water_no_tank`.

**Model.** Default `gpt-6.2-sol` (gpt-5 is deprecated and returns 404). Picked with `eval/compare_models.py`,
first live run 2026-12-11 on 23 photos (16 electrical), ~$1.11 in total:

| model | fields | critical fields | guessed numbers | boxes hit (IoU >= 0.3) | checklist values / status | median latency | $ / 100 photos |
|---|---|---|---|---|---|---|---|
| gpt-6-luna | 93% | 88% | 0 | 86% | 92% / 92% | 5.1 s | 0.05 |
| gpt-6.1-terra | 93% | 88% | 0 | 84% | 92% / 92% | 5.8 s | 0.45 |
| **gpt-6.2-sol** | 94% | 90% | 0 | 86% | **100% / 100%** | 6.1 s | 0.90 |
| gpt-6.2-astra | 95% | 93% | 0 | 88% | 100% / 100% | 7.5 s | 3.44 |

sol gets every checklist answer of our test visits right at a quarter of astra's price. terra never commits on
"free meter space" (answers null), which turns a modern cabinet into "Not sure". gpt-6-luna is ~18x cheaper and
fine for plain photo sorting. Flag recall is 92% for all models because the asbestos flag (roof agent) is not built
yet. Results are cached in `out/cache/` per model and prompt version (a prompt change triggers a fresh run).

**Any agent can use this:** set `region` / `box` (0-1 fractions, `[x_min, y_min, x_max, y_max]`) on your photo
`Evidence` and `copilot.annotate.annotate(photos, items, flags)` draws it.

## Guided capture mode (step by step)

Two input modes share one pipeline. **All at once**: upload everything, the agents fill the checklist.
**Guided**: the consultant picks a part (electrical first) and the app turns the checklist into a photo guide,
one step at a time. Each photo is checked right away (right subject? quality? does it show what we need?), then
the part's normal pipeline (vision -> aggregate -> YAML rules) re-runs, so later steps branch on what was seen.
No new judging logic: the summary equals the all-at-once result on the same photos (tested).

- Steps are data: `copilot/guided/parts/electrical.yaml` (prompt, hint, expected photo type, retake/warn quality
  issues, needs, branching `when`, `done_if`, max tries, linked checklist items, short questions).
  Electrical flow: whole cabinet -> meter close-up -> [2nd meter if 2 meters] -> fuses (auto-done if visible)
  -> [wall around cabinet if screw fuses] -> service connection box, cover closed -> [fuse label if rating unknown]
  -> meter count / location / planned wallbox + heat pump.
- Never invents: "Can't find it" -> needs_human + flag; step out of tries -> closed with gaps + flag; an answer
  that contradicts a photo -> item `conflict`, both candidates as evidence, high flag. Photos can be added until
  Confirm (`reopen` a skipped step).
- New part (roof, heating): add `parts/<part>.yaml` and register its pipeline in `copilot/guided/pipelines.py`.
- API for the UI: `uvicorn copilot.guided.api:app --reload` (`/api/guided/...`, list in `copilot/guided/api.py`). Follows `docs/DEMO_WORKFLOW_SPEC.md`: every action returns `batch_delta` (same shape as `/ingest`), items carry `review_state` (yellow `ai_estimate` / green `confirmed_by_user`), the 0.70 confidence gate applies (`copilot/review.py`), and the summary has `finish_readiness`.
- Terminal harness: `ELECTRICAL_OFFLINE=1 python -m copilot.guided demo old_house|modern_house|gaps` or
  `python -m copilot.guided interactive`.

## Guided site visit app

Run the Project Store and frontend on loopback:

```bash
python -m uvicorn copilot.api.app:app --host 127.0.0.1 --port 8010
cd frontend && npm run dev
```

Open [the local app](http://127.0.0.1:5174). Create a PV, Heat Pump, or combined visit, then open a section
from the Hub. The camera routes photos through the existing orchestrator. Review suggestions, retakes, and
alerts at the top of their sections. Follow-ups remain with their checklist steps. Submit or export the
current visit with open items included. The API stores visits and submission snapshots in `out/projects`
by default. Set `REONIC_PROJECT_STORE` to use a different local directory.

Without API keys the default is offline and the app can process the bundled and locally prepared photo
fixtures. The guided controls and typed replies work offline. See [Lena in the guided visit](docs/LENA_SITE_GUIDE.md)
for local speech, optional live voice configuration, and the customer follow-up flow.

## Agent Lab (watch the agents run)

`python -m copilot.lab` opens http://127.0.0.1:8765, a local test page (dev tool, not the product UI). Pick a test
case or photos from `data/images` (or upload your own), choose Offline (hand labels, free) or Live (`.env` key,
cached), press Run. It shows every step: sorter category / quality / hot water per photo, the electrical vision
output with its boxes, the aggregated facts, which YAML rules fired, the final items (yellow / amber / red /
green) and the flags with "?" explanation and "Add to notes". Edit `copilot/rules/*.yaml` and re-run to see the effect.

## Voice / transcript agent (Harismitha)

```
transcript + voice notes ──► segments [n] (transcript first, then one per voice note)
      ──► extract (OpenAI structured output TranscriptFacts per 60-segment chunk, parallel, cached)  copilot/agents/voice/extract.py
      ──► decide  (pure Python)                                                                     copilot/agents/voice/agent.py
            · quote verification: the verbatim quote must exist in the cited segment (else searched; else discarded + flag)
            · choice values must match a checklist option exactly, else needs_human
            · hedged statements ("ich glaube…") -> needs_human + "confirm before leaving" flag
            · two different answers in the conversation -> two candidates -> crosscheck marks conflict
```

Fills: system size, smart energy, timeline, competing offer, other wishes, listed building, ownership, hot water
(+ info), solar thermal, existing PV (+ details), date of birth. `transcribe(audio)` turns a voice note into text
(`ELEVENLABS_API_KEY` enables ElevenLabs Scribe; `OPENAI_STT_MODEL` is the fallback).
`VOICE_OFFLINE=1` (or no OpenAI key) uses only `out/cache/voice`; `tests/test_voice.py` runs offline.

## Mobile voice and house demo (Harismitha)

On Windows, run from `D:\Projects\makeitexist-reonic`:

```powershell
.\.venv\Scripts\python.exe -m streamlit run app/mobile_app.py --server.port 8502
```

Open `http://localhost:8502`. The flow is Start -> checklist -> Call -> House. For a cached recording shortcut,
use `?visit=transcript-1&jump=call` (or `jump=house`). Static serving is configured in `.streamlit/config.toml`.

- **Talk live (voice mode)** opens a top-level page using the ElevenLabs browser SDK. It needs microphone
  permission and `ELEVENLABS_AGENT_ID` from the same workspace as the backend API key. The SDK manages the
  microphone stream; repeated taps while connecting do not create extra sessions.
- After ending a call, return to the app and choose **Pull in my conversation**. This currently imports the
  agent's latest conversation: use one active visit/caller at a time. It is not yet a multi-user call-routing flow.
- **Demo call** uses ElevenLabs' agent-testing API; a saved simulated conversation is the fallback. The generated
  two-voice player is a simulation, not a phone call to a real homeowner. Simulation and TTS can consume credits.
- **House** embeds a parametric Three.js illustration driven by extracted conversation facts, with generated
  photo-real illustrations, a demo location map and a PVGIS yield estimate. Defaults and approximate dimensions
  must not be used as measurements or installation approval. This is not a surveyed reconstruction of the home.

Keep `OPENAI_API_KEY`, `LANGFUSE_PUBLIC_KEY`, `LANGFUSE_SECRET_KEY`, `LANGFUSE_BASE_URL`,
`ELEVENLABS_API_KEY` and `ELEVENLABS_AGENT_ID` in the ignored `.env`. Optional voice overrides are
`ELEVENLABS_AGENT_VOICE_ID` and `ELEVENLABS_CUSTOMER_VOICE_ID`; shared voices must be available in that workspace.

Offline verification: `.\.venv\Scripts\python.exe -m pytest -q` and `node tests/voice_page.cjs`.
The latter checks voice-session lifecycle with mocked browser/ElevenLabs objects; actual microphone, audio
playback and remote agent access still need an interactive check. `python eval/voice_eval.py --langfuse`
publishes the three-transcript dataset experiment; do not describe an experiment as run until its results exist.

For an opt-in **real audio** smoke test without a person or physical microphone:

```powershell
.\.venv\Scripts\python.exe scripts/live_audio_smoke.py
```

This consumes ElevenLabs TTS and agent credits. A scripted synthetic customer sends actual PCM speech to the
configured agent over its WebSocket audio protocol, and checks recognized timeline, heritage and existing-PV
answers plus the assistant's recap. It saves input WAVs, returned agent speech and a JSON report in ignored
`out/live-audio/<run>/`. It is distinct from the text-based simulation API and from a test of Chrome device
permissions, microphone capture or physical speaker playback. Keep runs short; the test ends after six replies
or 150 seconds. No calls to real homeowners are made.

### Mia — the bilingual voice agent, and the pitch website (Harismitha)

- **Mia** (ElevenLabs Agents, config as code in `scripts/create_assistant_agent.py --update`): a persona "from the
  planning team" who calls before you leave and asks only what is still open, conflicts first, naming both earlier
  answers. English by default; she switches to German mid-call (language detection, formal "Sie"). The voice is
  ElevenLabs' premade "Jessica" (multilingual) on `eleven_v4_turbo`. Turn-taking is patient, with a soft "take your
  time" filler in the caller's language; she hangs up herself after a spoken recap.
- ElevenLabs **evaluation criteria** and **data collection** run on every call as a cross-check. Our quote-verified
  extraction stays the source of truth.
- **Voice mode** (`app/static/voice.html`): a premium call screen (orb and rings react to each voice, live
  captions, EN/DE toggle, timer). The "What Mia noted" sheet → **Add to checklist** deep-links back
  (`/?visit=…&jump=call&pull=<conversation id>`) and re-runs the extraction, so the caller's words become evidence.
- **Voice notes**: hold-to-talk on the checklist screen → ElevenLabs Scribe → the same extraction; changed items are shown.
- **Checklist UI**: progress ring, status-edged cards, and a timeline dot showing when each quote was said
  (a conflict shows both moments). One-tap correction.
- **House**: a "Before / after" drag compare (`app/static/compare.html`, keyboard accessible) next to the
  stock-footage sequence and the 3D model.
- **Website**: `http://localhost:8502/app/static/site/index.html`, a one-page pitch site. Every number on it is measured:
  15/16 (`eval/voice_eval.py`), 10/10 (`eval/voice_persona_suite.py`), 6/6 (`scripts/live_audio_smoke.py`).
- Design references: `docs/DESIGN_REFERENCES.md` (Awwwards moodboard: patterns only, nothing copied).

Tests for Mia: `.venv/Scripts/python eval/voice_persona_suite.py` runs 5 simulated customers (T1–T3, German,
difficult) twice each with deterministic checks. `--recheck` re-scores the saved calls for free.
`node tests/voice_page.cjs` checks the voice page offline.

## Testing
Our own synthetic site visits live in `eval/cases/` (photos + transcript + expected answers decided up front).
`python eval/run_cases.py` runs them all and prints value accuracy, status accuracy and flag recall per case.
Missed flags are expected while agents are unfinished (e.g. asbestos until the roof agent exists).

The Maps agent has a separate [live validation](#maps-validation-how-good-is-it) and offline regression suite.

## Data
See [`data/README.md`](data/README.md). Reonic's data is fictional and for this hackathon only, so photos,
transcripts and the brief are **not committed** (public repo): `scripts/setup_data.py` copies them from the
OneDrive folder/zip Reonic shared (photos downscaled to 1280 px). The checklist and our own labels are committed.

## Known limitations

- Electrical vision: some non-electrical photos (existing PV roof, wall with a pipe) come back as
  `other_electrical` instead of `not_electrical`; harmless for the answers, but they get no "not relevant" banner.

_(fill in before submission: where it still fails)_

## Maps agent: pre-visit dossier (Site Visit Copilot)

Enter an address to get a pre-visit dossier with up to 19 checklist results and a site plan where data is available. Some fields are filled as preliminary estimates; others are left for review or marked missing.
`POST /maps/dossier {"address": "..."}` returns `{stage, mode, address, geo, items[], raw{}, licenses[]}`.
`items` are `ItemAnswer`s (`stage: "pre_visit"`, `agent: "maps"`). The agent never writes into the checklist, it only suggests.
In the copilot pipeline, `copilot/agents/site_geo` runs the same dossier for `VisitContext.address` and hands its answers to the orchestrator as `ItemResult`s (evidence type `geo`, `not_applicable` dropped), where crosscheck and the 0.70 gate apply as for every agent.
Most provider misses and timeouts become `missing` with a `note`. A malformed Solar bounding box is a known exception that can abort the dossier.

### Start

```bash
pip install -r requirements.txt
cp .env.example .env        # enter keys; MAPS_MOCK=1 = offline demo, MAPS_MOCK=0 = live
uvicorn main:app --reload   # browser: http://127.0.0.1:8000 (enter an address, get the pre-filled items)
python -m pytest -q
```

The page shows an aerial image with the building outline, neighbours and Solar roof faces, a compass of the roof orientations,
the neighbour distance scale, and the checklist grouped with a confidence meter per item.

Building data (once per area, ~100 MB download per 2 km tile, result ~3 MB in `data/buildings/`):

```bash
python -m maps_agent.import_lod2 "Street 1, 80331 München"
```

If the tile for an address is missing, `buildings` reports `missing` with exactly this command. The tiles of the three demo addresses are imported.
Vision needs `OPENAI_API_KEY` and `OPENAI_MODEL` (model name) in `.env`.

Windows note: `curl -d` with umlauts sends the Windows code page and the server answers 400. Send the body from a UTF-8 file
(`--data-binary @req.json`) or use PowerShell or the page.

Live examples with clean data (detached houses, Solar and LoD2 agree, tiles imported): `Cuvilliésstraße 24`, `Possartstraße 23` and `Wallnerstraße 5`, all in Munich.

Mock demo addresses (only these have fixtures for `MAPS_MOCK=1`, matched exactly after normalisation): `Marienplatz 8, 80331 München`,
`Prinzregentenstraße 60, 81675 München`, `Werner-Heisenberg-Allee 25, 80939 München`.

### Maps Validation: How Good Is It?

**Useful for pre-visit review, but not reliable enough for unattended roof autofills.** In the December 12, 2026 pilot, the agent matched address components at **11 of 12** public sites, but the Solar roof fell within the intended building's reference area at only **8 of 12**. At all four sites outside that area, the agent still autofilled a roof field.

We ran **15 live cases** through the Maps dossier and the final checklist: 12 public sites across Bavaria, Baden-Württemberg, and Berlin, plus three incomplete or invalid addresses. The sample covered a city skyscraper, a small detached former home, a village house, an isolated farmstead, and large or connected buildings. We checked against OpenStreetMap building outlines, official heritage registers, and documented rooftop PV installations. Street View was off.

| What We Checked | Result |
|---|---|
| Precise match on street, number, postcode, and state | **11/12** public sites; one coarse result |
| Solar roof near the intended building | **8/12** passed the distance check; all four misses still produced roof autofills |
| Existing rooftop PV | **3/4** documented positives autofilled correctly; the fourth stayed in review rather than repeating the Solar detector's incorrect `No` |
| Heritage protection | **5/7** documented positives autofilled correctly; one incorrect `No` and one missing result outside Bavaria |
| Incomplete or invalid address | **2/3** produced no autofill; the city-only input `Oberammergau` still autofilled solar thermal |
| End-to-end runtime | **20 s median**, **39 s p95**; all 15 cases completed |

**Three cases show the difference between a good answer, a useful abstention, and a failure:**

- **Münter-Haus, Murnau:** The Solar roof centre was 2 m from the reference, and the agent correctly filled heritage protection.
- **Freiburg City Hall:** The agent left PV for review rather than turning the detector's incorrect negative into a checklist answer.
- **BMW Tower, Munich:** The postal address matched, but the selected roof was 124 m from the tower reference. Roof pitch, PV, and solar thermal were still autofilled.

**Offline validation:** The full test suite recorded **264 passes and 4 expected failures**. The expected failures reproduce known Maps defects: a neighbouring roof can retarget the building lookup, an unrecognizable roof can support a `No PV` answer, a malformed Solar response can abort the dossier, and a roof-pitch conflict can disappear before it reaches the checklist.

This is a small, non-random pilot, not a Germany-wide accuracy estimate. Passing the distance check is not proof of roof identity. LoD2 results were limited by Bavaria-only support and missing local tiles. The live set did not establish roof-pitch accuracy, PV false-positive rates, or solar-thermal detection accuracy. **The next priority is to verify the building before any roof-dependent field is autofilled, and route uncertain matches to review.**

See the [full scorecard and reproduction steps](eval/MAPS_VALIDATION.md) and the [15 cases with reference sources](eval/maps_cases.json).

### The items

| Item | Id | Module | Kind |
|---|---|---|---|
| Property type | `95a7efc3` | buildings | ALKIS building function (AdV codelist, `maps_agent/alkis_functions.json`): garage/barn/mixed-use suggestions, non-residential left empty; `filled` for a clear detached house or block |
| More information about the building | `c492d8da` | buildings | LoD2 facts, eligible for `filled` when the footprint matches the Solar roof box |
| Distance to neighbouring buildings | `a2aa5384` | buildings | bucket from footprints, `filled` away from bucket edges |
| Can scaffolding be put up? | `bd6aa2b7` | buildings | `Yes` is `filled` for a detached building (eaves at most 12 m, two sides with 4+ m free), otherwise suggestion; never `filled` with `No` |
| Ownership | `f2e029d6` | buildings | guess for a detached single-family house, otherwise `missing` |
| More information about the outdoor area | `ba7ef50f` | buildings | footprint-based clearance estimate per side, eligible for `filled` on a detached building matched to the Solar roof box |
| Heat pump location outdoors | `aaa8f15f` | buildings | photo plan: free space per compass side |
| Scaffolding area | `b3d365c5` | buildings | photo plan: sides with room for scaffolding |
| Is the building listed | `e38f2040` | heritage | BLfD WMS, `filled` on an address match or a clean no-hit |
| Roof pitch | `faf31360` | solar | Solar API |
| Photos of the roof surfaces | `1aa2942f` | solar | photo plan from roof segments |
| Desired system size in kWp | `6c27d96c` | solar | upper bound only, the customer's wish decides |
| Existing PV system | `0c08e347` | solar + vision | Solar `DETECTED_ARRAYS` plus aerial-image check |
| How is hot water supplied | `b4da743f` | priors | prior from the census block |
| Meter cabinet replacement | `9e18fc3f` | priors | prior from the construction period |
| Tile type | `d9a11fbf` | vision + solar | suggestion from the aerial image; `Other` is `filled` for a measured flat roof (90 %+ of the area under 5°, HIGH imagery) |
| Solar thermal system | `1de0a7b5` | vision | `filled` for a sure "No", suggestion otherwise |
| Details of the existing PV system | `f730f804` | derived | `not_applicable` after a `filled` "No PV"; kWp range from the detected module area when PV is seen (only emitted then) |
| Photos of the solar thermal system | `4a8e978c` | derived | `not_applicable` after a `filled` "No"; photo request when collectors are seen (only emitted then) |

Checked and left out: the other checklist items are customer wishes, photos of the meter or heating system, or meter details that no open source holds.
OpenStreetMap was tested as an extra source (Overpass was unreliable and the house had only `building=yes`) and the Marktstammdatenregister has no coordinates or street for small PV units, so neither is used.

The response of `/maps/dossier` includes these items and their statuses. The two system follow-up items appear only when their parent item has an answer the dossier can act on.

### How a building is selected

Geocoding gives a point, often on the street. The Solar API analyses a specific roof and returns the boxes of its roof segments.
The agent runs Solar first and uses that box to select and group LoD2 polygons (LoD2 can split complexes into parts).
This aligns the geometry with the roof Solar selected, but it does not independently verify that Solar selected the building at the requested address.
The same box centres the aerial image for vision and gives a second point for the monument lookup. Garages and commercial buildings
touching the house do not count as the other half of a semi-detached house.

### Modules and test status (live on 2026-12-11)

| Module | Source | Key | Status |
|---|---|---|---|
| `geocode` | Google Geocoding | `GOOGLE_MAPS_API_KEY` | tested live, `ROOFTOP` for the 3 demo addresses |
| `solar` | Google Solar API | `GOOGLE_MAPS_API_KEY` | tested live, quality HIGH in Munich, `DETECTED_ARRAYS` works |
| `buildings` | LoD2-BY (CityGML, indexed locally) | no | tested live for the 3 demo tiles |
| `heritage` | BLfD monument WMS | no | tested live |
| `priors` | Energie-Atlas Bayern, Zensus census block (WMS, `text/xml`) | no | tested live |
| `vision` | DOP20 WMS + OpenAI vision | `OPENAI_API_KEY`, `OPENAI_MODEL` | tested live with `gpt-4o-mini` |
| `grid_operator` | vnbdigitaler | no | tested live, fact only in `raw` (not a checklist item) |
| `parcel` | ALKIS-Parzellarkarte WMS (LDBV, CC BY 4.0), lot traced from the map image | no | tested live 2026-12-12 on the 3 demo addresses (about 5 s), 3D view only |
| `facade` | Street View Static API (facade shot + roof shot, additional directions for corner houses) + OpenAI vision: 3D look, and corroboration for tile type `d9a11fbf`, existing PV `0c08e347`, solar thermal `1de0a7b5` and building info `c492d8da` | `GOOGLE_MAPS_API_KEY`, `OPENAI_API_KEY` | **on by default**, `MAPS_STREETVIEW=0` disables it; tested live 2026-12-12, including both directions at Preysingstraße 64; no facade fixture |

Not connected: Marktstammdatenregister fallback, PVGIS, ALKIS, Solaratlas.

### Rules in the code

- Numeric confidence as in the example (high 0.9, medium 0.6, low 0.3). `filled` only from 0.8, otherwise `needs_human` (`contract.item` enforces this).
- Solar API: quality HIGH/MEDIUM = `filled` (0.9), BASE (satellite) = `needs_human`. Cached 30 days in `cache/solar/`.
- Geocode not `ROOFTOP`: Solar, LoD2 and heritage item confidence is capped at 0.3. Aerial solar-thermal results can still autofill on a coarse pin, as observed in the live validation.
- Cross-check: LoD2 `Flat roof` against a Solar pitch above 10° = `conflict` (`sources_disagree`, single-part buildings only);
  Solar ground area against footprint outside 0.6 to 1.6 = `needs_human`. Thresholds are estimates.
- Property type (single-family up to 2 storeys, multi-family from 3) is only a rule of thumb at confidence 0.3. Attached building: suggestion `semi`
  (a terraced house is also possible, but there is no option for it).
- Never use satellite images from Static Maps or Map Tiles (EEA trap), only Solar Data Layers RGB or DOP20.

### Open

1. Import building tiles for more areas (command above). Any address in Bavaria works, it only needs the import.
2. Review Street View terms before production deployment; enabling analysis does not establish permission to derive data from imagery.
3. Grid operator item: the checklist has none. If one asks for it, set its id in `GRID_OPERATOR_ITEM_IDS`.

Licence notices for every source used are in the `licenses` field of the response.


### Vision model (`MAPS_VISION_MODEL`)

Benchmarked 2026-12-12 on 20 aerial roof images, labelled blind (same prompt, two looks merged like the live agent):

| Model | PV right / wrong / unsure | Solar thermal "No" filled (errors) | Cost per address |
|---|---|---|---|
| gpt-6-luna | 16 / 3 / 1 | 17 (0) | $0.0006 |
| gpt-4.1-mini | 18 / 0 / 2 | 19 (1 false "Yes") | $0.0009 |
| **gpt-6.1-terra** | **20 / 0 / 0** | 18 (0) | $0.0033 |
| gpt-6.2-sol | 18 / 0 / 2 | 14 (0) | $0.005 |

`gpt-6.1-terra` is used (`MAPS_VISION_MODEL`, falls back to `OPENAI_MODEL`). A second check on roofs where the Solar API detector reports PV: all four models see the modules on the two roofs that have them and say
"no PV" on a glass atrium the detector mistook for modules; the dossier then keeps "Existing PV" as `needs_human` instead of `filled`.
Still untested: solar thermal "Yes" (no labelled roof has collectors).

## When an item is `filled` (preliminary AI estimate)

`filled` means the result passed the current autofill rules, not that an installer confirmed it. Radio answers also need a matching option ID in `checklist_map.json`. Uncertain or conflicting results should stay open for review.

| Item | `filled` when |
|---|---|
| Roof pitch | Solar API imagery quality HIGH or MEDIUM, unless a precision or cross-check rule downgrades it |
| Existing PV | Solar API detector and the aerial-image check agree (both "no PV" or detector sees PV) |
| Is the building listed | The monument list has an entry with the same address (Yes), or no hit at the address point and the roof centre (No) |
| Property type | LoD2 building use and geometry meet the heuristic for a detached house or a block; this is not a verified dwelling or unit type |
| Neighbour distance | A footprint matches the Solar roof box and the distance between footprints is at least 0.75 m from a bucket edge (5/10/20/50 m). This is not a measurement from a proposed heat-pump position. |
| Solar thermal | "No" only, from the sharp 10 cm Solar image, two model runs agree with confidence 0.85 or more (0.8 let an unclear roof with possible collectors through) |

Also `filled`: the building facts (storeys, height, roof form, footprint) and a scaffolding "Yes" under the rules in the table above. Best case on clean detached houses: 9 of 17 filled plus 2 not applicable.

Never `filled` (by design, no open source holds it): desired system size, ownership, hot water, meter cabinet, tile type (the model's guess), and the three photo plans. They stay suggestions for the site visit.


## 3D roof model

The view in the page is built from the **exact LoD2-BY solids**: every roof, wall and ground polygon of the buildings within about 95 m, with real heights, so the roofs are straight
planes with sharp ridges and hips, not a pixel mesh. Roof faces get the Google Solar aerial image as texture (RGB layer, orthorectified, so it lines up with the LoD2 roof),
walls are plain plaster with generic windows, and the sun slider casts real shadows (solar time, no weather). Modes: Realistic, Roof faces (colour by slope direction, pitch labels,
hover tooltip and table row) and Sun yield (kWh per kWp and year of the matching Google Solar segment). Each LoD2 face is matched to a Solar segment by direction, slope and distance;
the table shows both pitches so disagreements are visible.

What LoD2 does not model is measured server-side in `maps_agent/roof3d.py` (`raw.roof3d`, live data, no mock; about 0.2 s per house) and drawn by the viewer:
- **Alignment**: the Google DSM/photo sit up to ~2 m off LoD2; the shift that best matches the measured roof heights to the LoD2 planes is applied to photo, ground and objects.
- **Raised objects** (chimney, vent, dormer) from the DSM residual over the LoD2 plane: one object per local height peak (smoothing merges neighbouring chimneys), footprint at half the peak height (the DSM is smoothed), an oriented rectangle snapped to the roof face's eave/slope axes. Rejected: bumps below 3.5x the face's own noise, thin strips (LoD2 misfits at roof joints), > 3.2 m "chimneys" and anything next to high non-building pixels outside the roof (tree crowns over the eaves).
- **Flush objects** (skylight, existing panel) from the 10 cm photo: per face, pixels clearly lighter or of another hue than the face's own covering (Lab), green excluded (canopy), rectangular blobs of window size that are also flat in the DSM. Existing panels (dark blue-black) are shown as "panel?".
- **Sizes** are width along the eave x length in the roof plane, plus height above the roof for raised objects; listed per face in the table and as labels in Roof faces / Dimensions.
- **Overhangs**: LoD2 roofs end at the wall line, real ones overhang it. The overhang is measured on every edge where the eave is visible (building mask following the extended roof plane) and one robust depth per house is used for eaves and one for verges (median; typical 0.45 / 0.3 m when trees hide all edges); no overhang where a higher wall rises behind the edge. Corners are mitred, and every edge gets a 0.2 m fascia board and a soffit.
- **Dimensions** mode: footprint edges, eave and ridge height (LoD2), eave length and rafter length per face.
- **3D model** mode: a clean model of the house on the same exact shell, drawn with procedural materials (brick, render, siding, timber, stone walls; clay, concrete, slate, metal or flat roofs; lawn, paving, soil and water ground from `landcover()` on the aerial colours; trees from the DSM canopy peaks with their crown colour, conifer or broadleaf). Roof tiles are tinted with each face's photo colour; eaves have fascia, gutters and downpipes, ridge and hip caps; windows with frames, glass and sills (and gable attic windows, one door, a garage door) sit where they fit the wall polygon; the measured objects are solids; PV layout (430 Wp, 1.13 x 1.76 m modules, 0.4 m edge setback, 0.3 m around every object, no north faces, rows packed greedily from the eave). Trees and neighbours fade where they block the line from the camera to the house; "Street side" turns the camera to the facade the photo was taken from.
  - **Street View for checklist items** (`facade.apply`, unless `MAPS_STREETVIEW=0`, and only with a precise geocode): the same two vision looks also read the roof (share visible, tile shape, PV, solar thermal) from a second shot tilted up at the roof. Street View never fills an item on its own, it only sees the street-facing side: **tile type** is suggested when empty (`needs_human`), gets more confidence when the aerial look agrees and becomes `conflict` when it disagrees (a measured flat roof is left alone); **existing PV / solar thermal**: a street "Yes" suggests Yes when empty, backs up an existing Yes, and turns an existing No into `conflict`, while a street "No" changes nothing (the hidden slope proves nothing); **building info** gets one facade line (material, levels, garage, porch, balcony, dormers; no negative claims) and a note when the visible levels differ from LoD2. Ignored below 40 % model confidence, and roof items need at least 30 % of the roof visible. On leafy streets the roof is often under 30 % visible, so the roof items stay as they were: that is intended, not a failure.
  - **Facade look** (`maps_agent/facade.py`, `raw.facade`): wall material and colour, trim, shutters, roof covering and (only when two looks agree and `layout_ok`) the window / door / garage layout are read by a vision model from ground-level photos and are shown as an **estimate** in the 3D view. Without it, windows and door are generic placeholders. Sources: the installer's own site photos (`python -m maps_agent.facade front.jpg`, no licence issue) or Street View.
  - **Window positions are cast onto the walls** (`layoutOpenings` in `web/viewer3d.js`): the model reports x as a share of the house width in the photo, so with a Street View camera (position, heading, field of view in `raw.facade.camera`) each x is turned into a ray from the camera and intersected with the LoD2 front walls (oblique views, stepped facades). A site photo has no camera and is taken as a straight-on elevation. Tested by `tests/test_viewer_layout.py`, which runs the real `layoutOpenings` under node (skipped without node) and checks that the placed window reprojects to the requested image fraction (a mutation without the perspective step fails it); on the demo addresses Possartstraße 23 still places 9 of 9 openings.
  - **Two vantage points** (`facade.fetch`): the nearest pano within 60 m and one `OFFSET_M` = 20 m along the street (a different pano, else the other direction, else only the first). Both are read and the better wins: `layout_ok` first, then confidence x (1 - obstructed); `raw.facade.vantages` lists what was compared. The other view then fills only the gaps of the winner (wall / trim / roof colours, materials, roof facts, `answer.filled` names them) when its own confidence is at least `MIN_CONF`; the layout (positions, door, garage) is camera-bound and never mixed, and a checklist-relevant fact (storeys, roof covering, tile, PV, solar thermal) that the two views read differently becomes unknown. Live test 2026-12-12 on the three demo addresses: a second pano was found each time (19 to 30 s in total with the model calls, within the 60 s limit); on Possartstraße 23 the second view was 82 % hidden by trees and the first stayed, on Wallnerstraße 5 both are too covered for windows (colours and materials only), on Cuvilliésstraße 24 the first passed. On all three the second view was too hidden to add anything (confidence 0.22 to 0.3 < `MIN_CONF`), so the merge changed nothing there; it is covered by `tests/test_facade.py` only.
  - A layout is also refused when its number of levels does not fit the measured eave height (Cuvilliésstraße 24: two rows read, eave 8.1 m), so a miscount gives generic windows, not wrong ones.
   - **Other sides / corner houses**: three directions around the building are probed for additional panoramas. Imported neighbouring footprints veto views through another building; duplicate panoramas and directions are excluded. A clear second-street view can become primary, even when the original analyses fail. Each direction keeps its own camera-bound layout; roof findings from different sides are not combined. Diagonal corner photos project onto both visible walls, selecting the nearest ray intersection. The viewer never overwrites a wall already assigned by an earlier photo. Missing, tree-covered or low-confidence directions keep generic windows, not invented measurements.
   - Known limits of the street look: no access to private or hidden rear facades; windows hidden by trees are not placed (`layout_ok` stays false above 35 % obstruction or below 60 % confidence). The first panorama must be obtainable, and a second direction requires local footprints. Low-confidence materials and generic openings remain estimates.
  - **Street View is on by default** (team decision 2026-12-12, `MAPS_STREETVIEW=0` switches it off). Google's terms restrict content derived from Maps content and image analysis and the terms text was only partly readable: that is a licence risk the team accepted, not a cleared right. The image is fetched, analysed and discarded; only the attributes and the pano id/date are kept, the legend shows "Street View © Google", and the licence line is added to the dossier. Checked live on Cuvilliésstraße 24, Possartstraße 23 and Wallnerstraße 5: heavily covered facades give `layout_ok = false` (colours and materials still used, windows generic).
Checked on the three original demo addresses against the aerial photo; tests: `tests/test_roof3d.py` (synthetic house with known chimney, skylight, tree, ground and shift), `tests/test_facade.py` (cleaning, agreement, default-on setting, second-street selection/rescue, timeout gives no value), `tests/test_viewer_layout.py` (perspective and diagonal corners). Detection is an approximation of what the aerial data shows, not a survey: small vents under ~0.5 m and objects hidden under trees are missed.

### Recommended live demo (checked 2026-12-12)

**Preysingstraße 64, 81667 München** is the first example link in the Maps page. Of 26 addresses screened, this was the clearest usable multi-direction example, not a guarantee of perfect coverage.
- In the React app (`http://127.0.0.1:5174`), open a live project and choose **Pin Address → Use demo: Preysingstraße 64 → Pin & Run Maps AI**. The project viewer opens in 3D mode when roof data is available. **Street side** and **Other street** jump to the available viewpoints.
- Full live dossier: precise geocode, HIGH Solar imagery, exact LoD2 shell, roof objects / PV layout, parcel outline and Street View facade all returned. The optional regional-priors WMS timed out once; other modules remained usable.
- Main panorama: January 2022, estimated obstruction 8%, merged confidence 0.85, all three front windows placed. Second direction: August 2018, 20% obstruction, confidence 0.61. Across both views the renderer placed 5 of 6 detected openings; one did not fit the wall and was deliberately omitted. Older imagery and differing shutter colours should be checked on site.
- Checked in headless Chrome at desktop (1440 px) and phone (390 px): model, roof faces, dimensions, sun-yield and photo modes, Street side, Trees and Lot controls; no JavaScript exceptions. Browser checks reused the freshly fetched live dossier rather than making repeat vision calls.
- Street View is already enabled in code and `.env.example`. Run with `MAPS_MOCK=0` and configured keys. For a fresh checkout, import the local geometry first: `python -m maps_agent.import_lod2 "Preysingstrasse 64, 81667 Muenchen"`.

- `maps_agent/import_lod2.py` also writes `data/lod2_3d/<tile>.json` (3D surfaces within 130 m of each imported address). Import once per area:
  `python -m maps_agent.import_lod2 "Possartstrasse 23, 81679 Muenchen"`. Without it `raw.lod2_3d` is missing with this command in the note and the page falls back to the approximate model.
- `maps_agent/lod2_3d.py` reads that file (offline) and picks the target building by overlap with the Solar roof box, else the point inside, else the nearest within 25 m.
- `maps_agent/model3d.py` (fallback and aerial image) fetches the Solar Data Layers (DSM, RGB, mask), cached 30 days, and fits planes to the measured surface when no exact LoD2 3D data exists.
  Decoder: `tifffile` (PIL misreads Google's float32 GeoTIFF). Heights are referenced to the ground right around the target building (sloping sites).
- Licence: 3D buildings LoD2-BY, LDBV, CC BY 4.0 (added to the dossier licences).

## Room and floor plan from photos (3D room)

`POST /maps/room {"images": ["data:image/jpeg;base64,..."], "kind": "room" | "plan"}` (1 to 4 images, JPEG / PNG, the page shrinks them to 1280 px) -> `{kind, answer: {rooms, confidence, unseen, scale, stats}, model, license}`.
Live test 2026-12-12 with the Stanford house photos: a kitchen photo gave 16 items in 22 s, a living room (2 photos) 18 items in 27 s, a synthetic Grundriss gave all 6 rooms with exact positions, doors and windows.
- **Room photos** (`maps_agent/room.py`): a vision model returns room size (from scale cues: doors 2 m, ceilings 2.5 m), floor and wall colours, doors / windows and every piece of furniture or fitting it sees, from a catalogue of 35 kinds
  (sofa, bed, kitchen units, fridge, stove, toilet, boiler, water tank, heat pump, meter cabinet = Zaehlerschrank, fuse box, stairs, ...). Frame: x right, z towards the viewer, metres.
  Two independent looks are merged: items both looks agree on are averaged, **items only one look saw are kept but marked `agreed: false` and drawn as ghosts**, sizes that differ by more than 30 % flag the room. One look only = everything is a ghost. Nothing is invented silently.
- **Floor plans** (`kind: "plan"`): every room as a rectangle with its doors and windows (no furniture); printed dimensions are preferred, otherwise door widths scale the plan (`scale: "estimated"`).
- **Viewer** (`window.showRoom(host, response)` in `web/viewer3d.js`, card "Room or floor plan from photos" on the Maps page): dollhouse view (walls and ceiling the camera is outside of are hidden), floor textures (plank, tile, carpet, concrete, stone), wall openings with frames, glass and doors, soft contact shadows, parametric furniture, optional labels. Everything is an estimate and labelled so.
- `POST /maps/facade-photo {"images": [..]}` reads the installer's own photo of the front of the house into the facade look of the 3D house model (button "Use photo" in the 3D card). Works without Street View and without a licence question (`source: "site_photo"`, live test: brick + siding, shingle roof, layout accepted in 14 s).
- Tests: `tests/test_room.py` (cleaning, merge with ghosts, plan overlap, empty answer / timeout give no room, upload check, routes), live on 2026-12-12 through the routes.

## Plans, outlines and street imagery online (researched 2026-12-12)

| Wanted | Result |
|---|---|
| **Building plans (Baupläne, Grundrisse) of an existing house** | **Not public.** Bauakten are held by the Bauaufsichtsbehörde (Munich: Lokalbaukommission, Zentralregistratur, more than 300,000 files, not a public archive). Access only for the owner, parties to the proceeding or someone with a legal interest (Art. 66 BayBO, Art. 29 BayVwVfG), with ID and a Grundbuch extract; 10 EUR per property in Munich, copies extra; Munich now offers digital file access (Vorgangsauskunft+) to parties. So: the owner or customer gets the plan and **uploads it** (`kind: "plan"`). ([BayernPortal](https://www.bayernportal.de/dokumente/leistung/586067925931), [Stadt München](https://stadt.muenchen.de/service/info/registratur-bauvorhaben/10317260/)) |
| Building outlines | Already used: Hausumringe and 3D buildings LoD2-BY (LDBV, CC BY 4.0). |
| **Lot (Flurstück) outline** | **Now used** (`maps_agent/parcel.py`): ALKIS-Parzellarkarte WMS `https://geoservices.bayern.de/od/wms/alkis/v1/parzellarkarte`, layer `by_alkis_parzellarkarte_farbe`, CC BY 4.0, no key. It is a raster map (no Flurstück numbers, no boundary points), so the lot is traced from the image and drawn as an outline with its area (711 / 900 / 1389 m² on the demo addresses). The vector ALKIS (WFS `ogc_alkis_ave.cgi`, Flurstücke, Gebäude) and the Flurkarte are **paid** and need a customer agreement. |
| Zoning (Bebauungsplan) | Munich publishes the plan areas as open data (WFS `gsm_wfs:vagrund_baug_umgriff_opendata`, dl-by-de 2.0, geoportal.muenchen.de) and the plan PDFs in the Kartendienst: useful for roof-form or PV rules, **not connected yet**. |
| Oblique aerial images (Schrägluftbilder) | Not open data (only orthophotos DOP20 / DOP40, DOM20, LoD2, Einzelbäume are). |
| Street-level photos | Google Street View: terms restrict content derived from it and image analysis, so it is **on by default** as a team decision (`MAPS_STREETVIEW=0` switches it off; the licence risk is accepted, not cleared). **Mapillary** (CC BY-SA 4.0, Graph API `/images?lat=&lng=&radius=` + `thumb_2048_url`, needs a registered client token, attribution required, no unblurring, commercial use allowed for product development and client services) is the licence-friendly alternative: **not connected** (needs a token, so not tested live). The installer's own photo (`/maps/facade-photo`) needs neither. ([Mapillary terms](https://www.mapillary.com/terms), [API](https://www.mapillary.com/developer/api-documentation)) |
