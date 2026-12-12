# Voice agent Lena and the house view inside the mobile app (branch feat/voice-mobile-ui)

Built on top of `main` (no merge): the voice agent package and the house pages were copied from `feat/voice-agent`.

## Run (Windows, repo root)

```
.venv\Scripts\pip install -r requirements.txt
python scripts/setup_data.py <Reonic data folder>          # transcripts (never committed)
.venv\Scripts\uvicorn copilot.agents.voice.api:app --port 8001
cd frontend && npm install && npx vite --port 5174         # proxies /api/voice + /app/static to :8001
```
Open http://127.0.0.1:5174 → Family Weber. `.env` needs `ELEVENLABS_API_KEY` + `ELEVENLABS_AGENT_ID` (Lena — create her with `python scripts/create_assistant_agent.py`). Optional house media: `python scripts/fetch_house_media.py` (stock clips +
sample photos, git-ignored); the narrated video is built on first open (ElevenLabs, cached).

## What's integrated

| Where in the app | What | Code |
|---|---|---|
| Visit header · "Upload Transcript + 20 Photos" | Real voice agent on the transcript: every voice item with its quote + timestamp, conflicts as the VS cards, one review toast (falls back to the scripted demo if the API is down) | `ChecklistHomeScreen.tsx` `triggerHomeBatchUpload`, `api/voiceApi.ts`, `copilot/agents/voice/api.py` `/api/voice/analyze` |
| Mic button above the camera + Section 05 card | Voice agent **Lena** (ElevenLabs, EN/DE): the call runs **inside the app** in a bottom sheet (orb, live captions, mute, end; minimise keeps it running). When it ends, the answers land on the checklist items with the caller's words as evidence (`/api/voice/pull`, retries while ElevenLabs finishes processing; a call is imported once; human-confirmed answers are never overwritten) | `design-system` `VoiceFab` + `ToastDock` voice slot, `components/voice/VoiceCallSheet.tsx`, `VoiceAgentCard.tsx`, `/api/voice/session`, `/api/voice/pull` |
| Section 05 card · "Record voice note" | Tap to record, tap to stop: ElevenLabs Scribe transcribes it, the voice agent reads it, only answers grounded in the note come back (evidence "Voice note") as one review toast; the heard text is shown in the card | `components/voice/VoiceNoteButton.tsx`, `/api/voice/note` |
| Section 05 card · "Type a note" + typed replies in the call | Noisy place: type instead of speaking. A typed note takes the same path as a voice note (evidence "Typed note"); during a call with Lena you can type an answer (sent into the conversation, pulled in like speech) | `components/voice/TypedNoteBox.tsx`, `VoiceCallSheet.tsx` (`sendUserMessage`), `/api/voice/text` |
| After Section 03 · "The House" card | Narrated house video (ElevenLabs voice-over), before/after drag, 3D model from the conversation, full-screen button | `components/voice/HouseViewCard.tsx`, `/api/voice/house`, `app/static/house/*` |

Statuses never overstate: filled → AI Estimate (yellow), needs_human → needs review, conflict → VS card, missing stays
missing. Design system only (Button, SectionCard, CalloutBanner, Phosphor bold icons, Reonic tokens).
Small fix in `ChecklistRow.tsx`: `min-w-0` so long answers truncate instead of pushing the Confirm button off-screen.

Demo visit mapping: the app's demo visit uses Reonic's `transcript-1` (`VOICE_VISIT_DEFAULT` in `api/voiceApi.ts`).
