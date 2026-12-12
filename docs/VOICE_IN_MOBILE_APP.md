# Voice agent, Mia and the house view inside the mobile app (branch feat/voice-mobile-ui)

Built on top of `main` (no merge): the voice agent package and the house pages were copied from `feat/voice-agent`.

## Run (Windows, repo root)

```
.venv\Scripts\pip install -r requirements.txt
python scripts/setup_data.py <Reonic data folder>          # transcripts (never committed)
.venv\Scripts\uvicorn copilot.agents.voice.api:app --port 8001
cd frontend && npm install && npx vite --port 5174         # proxies /api/voice + /app/static to :8001
```
Open http://127.0.0.1:5174 → Family Weber. Optional house media: `python scripts/fetch_house_media.py` (stock clips +
sample photos, git-ignored); the narrated video is built on first open (ElevenLabs, cached).

## What's integrated

| Where in the app | What | Code |
|---|---|---|
| Visit header · "Upload Transcript + 20 Photos" | Real voice agent on the transcript: every voice item with its quote + timestamp, conflicts as the VS cards, one review toast (falls back to the scripted demo if the API is down) | `ChecklistHomeScreen.tsx` `triggerHomeBatchUpload`, `api/voiceApi.ts`, `copilot/agents/voice/api.py` `/api/voice/analyze` |
| Section 05 · Mia card | "Talk to Mia" opens the live ElevenLabs call (EN/DE) with this visit's open questions; "Pull in Mia's call" / returning via "Add to checklist" (`?mia=<id>`) puts the caller's answers on the checklist items | `components/voice/MiaCard.tsx`, `/api/voice/mia`, `/api/voice/pull` |
| After Section 03 · "The House" card | Narrated house video (ElevenLabs voice-over), before/after drag, 3D model from the conversation, full-screen button | `components/voice/HouseViewCard.tsx`, `/api/voice/house`, `app/static/house/*` |

Statuses never overstate: filled → AI Estimate (yellow), needs_human → needs review, conflict → VS card, missing stays
missing. Design system only (Button, SectionCard, CalloutBanner, Phosphor bold icons, Reonic tokens).
Small fix in `ChecklistRow.tsx`: `min-w-0` so long answers truncate instead of pushing the Confirm button off-screen.

Demo visit mapping: the app's demo visit uses Reonic's `transcript-1` (`VOICE_VISIT_DEFAULT` in `api/voiceApi.ts`).
