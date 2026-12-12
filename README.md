# Site Visit Copilot · Reonic track · CSEE x OpenAI Hackathon 2026

Photos + conversation from a home visit → a filled Reonic checklist, with **evidence for every answer** and
**flags** for what is missing, contradictory or easy to overlook (old meter cabinet, asbestos roof, …).

## Pipeline (separate steps, not one giant prompt)

```
photos ──► photo_sorter (vision: category, slot, quality) ─┐
                                                           ├─► electrical  (vision facts → YAML rules)
transcript / voice note ──► voice (STT + fact extraction)  ├─► roof        (tile type, pitch, asbestos, obstacles)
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
  agents/
    base.py              VisitContext (input) and AgentOutput (items + flags)
    photo_sorter/        Donghyun + Benno: photo -> category, checklist slot, quality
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
photo ──► vision (OpenAI, structured output: ElectricalObservation, cached)   copilot/agents/electrical/vision.py
      ──► aggregate (visit facts + which photo backs each fact, pure Python)  copilot/agents/electrical/aggregate.py
      ──► YAML rules (decisions + flags, editable by domain experts)          copilot/rules/electrical.yaml
      ──► direct fills (meter number, location, photo slots, quality check)  copilot/agents/electrical/agent.py
```

```bash
ELECTRICAL_OFFLINE=1 python -m copilot.agents.electrical data/images/img_hsizg1hsizg1hsiz.jpg data/images/img_z587n9z587n9z587.jpg
python -m copilot.agents.electrical <photos...>      # with OPENAI_API_KEY: real vision model
python eval/electrical_eval.py                       # vision vs. hand labels (data/images/electrical_golden.json)
```

Offline mode uses hand-labelled observations, so the rule layer is testable without an API key
(`tests/test_electrical.py`: old house, modern house, two meters + glare, unclear cabinet, no photos).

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

## Data
See [`data/README.md`](data/README.md). Reonic's data is fictional and for this hackathon only, so photos,
transcripts and the brief are **not committed** (public repo): `scripts/setup_data.py` copies them from the
OneDrive folder/zip Reonic shared (photos downscaled to 1280 px). The checklist and our own labels are committed.

## Known limitations
_(fill in before submission: where it still fails)_
