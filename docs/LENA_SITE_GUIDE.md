# Lena — on-site guide ("Walk with Lena")

Lena walks the salesperson **or** the homeowner through the house and makes sure the engineers get
usable data before anyone leaves.

## What it does
1. **Route + photo tasks** — Outside → Roof → Heating & basement → Meter cabinet → Paperwork.
   Each open photo slot has *why* (what the engineer needs it for) and *how* (different wording for
   salesperson vs. homeowner, EN/DE, with safety hints — e.g. never climb the roof).
2. **Opens the camera** for the exact checklist slot (`open_camera` tool → the app's real camera,
   targeted capture), or "Demo: bad / good photo" for presentations.
3. **Blurry / dark / covered photo → retake.** Uses the team's existing photo-quality check and
   retake flags; Lena says what was wrong and how to fix it, then asks again.
4. **Voice / typed notes** → `add_note` → the voice pipeline fills checklist items with evidence.
5. **Summary + gaps + next steps** (`summarize_notes`): what was noted, what is still missing,
   concrete next steps (only ones tied to open items).

## Pieces
| File | What |
|---|---|
| `copilot/agents/voice/guide.py` | API: `/api/projects/{pid}/guide/state`, `/guide/slot/{item_id}`, `/guide/summary`, `/guide/session`, `/api/guide/agent` |
| `scripts/create_guide_agent.py` | creates / updates the ElevenLabs agent (voice Jessica, 4 client tools, EN/DE). Writes nothing secret; agent id goes in `.env` as `ELEVENLABS_GUIDE_AGENT_ID` |
| `frontend/src/components/voice/GuideSheet.tsx` | the sheet: role + language toggle, progress, current task, all tasks as chips, live call, typed reply, summary |
| `frontend/src/screens/ChecklistHomeScreen.tsx` | "Walk with Lena" button, camera hand-off, photo result back to Lena |

## Run
```
.venv\Scripts\uvicorn copilot.api.app:app --port 8000
cd frontend && set API_TARGET=http://127.0.0.1:8000 && npx vite
```
Needs `ELEVENLABS_API_KEY` and `ELEVENLABS_GUIDE_AGENT_ID` in `.env` for the live call; the task list,
camera and retake flow work without them.
