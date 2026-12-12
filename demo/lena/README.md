# Lena: on-site voice guide (demo)

Lena is the voice agent in the mobile app. She **guides the salesperson or the homeowner through the house** so the
engineers get every photo they need, sharp and usable, on the first visit. That covers the two pain points:
**blurry or bad photos** and **missing data**.

## What's in this folder
| File | What it shows |
|---|---|
| `lena_in_app.gif` | Lena in the app: she opens the camera for a task, a **blurry** photo gets **"❌ Retake needed: it's blurry"**, the sharp retake gets ✓, and she moves on to the next task (progress bar fills) |
| `lena_call_english.wav` | A real call with Lena, in English (about 2 min). A second ElevenLabs voice plays the homeowner |
| `lena_call_german.wav` | The same in German (about 3 min) |
| `*_transcript.txt` | What was said in each call, Lena's tool calls (`open_camera`), each photo result, and an AI judge's verdict |

## How it works
1. **Open a project → "Walk with Lena".** Choose *salesperson* or *homeowner* and *English* or *Deutsch*.
2. **Lena plans the route.** 14 photo tasks in a sensible order: outside → roof → heating/basement → meter cabinet
   → paperwork. Each task shows **what** to photograph, **why** the engineer needs it, and **how** to take it.
3. **She opens the camera herself** (tool `open_camera`) for exactly that checklist slot.
4. **Every photo is checked by the team's real photo pipeline.** Blurry, too dark or something covering it means
   Lena explains what's wrong and how to fix it (hold steady, more light, no flash, closer) and asks for a
   retake. A good photo turns the task green ✓.
5. **Safety:** she never asks anyone to open the fuse box or the connection box, or to climb on the roof.
   If a room is locked, that's fine: the engineer follows up.
6. **At the end** she says how many photos are done and what's still open, then says goodbye.

**"Simulate a visit"** (next to *Start*) plays a whole visit with no microphone and no real camera. A simulated
homeowner voice answers Lena, and demo photos (our generated test photos, some deliberately blurry or dark) go
through the real photo check. Good for the pitch video.

## Run it
- Backend: `.venv\Scripts\uvicorn copilot.api.app:app --port 8000`
- App: `cd frontend` then `set API_TARGET=http://127.0.0.1:8000` then `npx vite`
- `.env` needs `ELEVENLABS_API_KEY` and `ELEVENLABS_GUIDE_AGENT_ID`

Code: `copilot/agents/voice/guide.py` (guide API), `frontend/src/components/voice/GuideSheet.tsx` (screen +
simulation), `scripts/create_guide_agent.py` (ElevenLabs agent, voice "Jessica"), `scripts/voice_test_guide.py`
(automated EN/DE voice test), `docs/LENA_SITE_GUIDE.md`.
