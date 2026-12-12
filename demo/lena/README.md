# Lena: on-site voice guide (demo + how it works)

Lena is the voice agent in the mobile app. She **guides the salesperson or the homeowner through the house** so the
engineers get every required photo, sharp and usable, on the first visit. That covers the two pain points:
**blurry or bad photos** and **missing data**. The code is on `main`; this branch only adds the demo files.

## Tested on the NEW UI → see `new_ui/README.md` (13/13 ✓, recording `new_ui/lena_new_ui_guided_visit.gif`)

## Demo files (this folder)
| File | What it shows |
|---|---|
| `lena_all14_english.gif` | Full walk in the app, **English, all 14 photo tasks → 14/14 ✓** |
| `lena_all14_german.gif` | The same full walk in **German** (German task names, German verdicts) **→ 14/14 ✓** |
| `lena_call_english.wav` | A real voice call with Lena in English (~2 min). A second ElevenLabs voice plays the homeowner |
| `lena_call_german.wav` | A real voice call in German (~3 min) |
| `lena_call_*_transcript.txt` | What was said in each call, Lena's tool calls (`open_camera`), each photo verdict, and an AI judge's score |

The GIFs have no sound. For the voices, play the `.wav` files. To screen-record it **with sound**, run
**"Simulate a visit"** in the app (see *Run it*) and record your screen.

## What you see in the GIFs
1. **"Walk with Lena"** opens: route, progress `0/14`, the current task with *why* and *how*, all tasks as chips.
2. **"Lena opened the camera · open_camera"**: Lena's tool call opens the camera for exactly one checklist slot.
3. **"Checking the photo…"**: the team's real photo pipeline (vision) checks the picture.
4. **"❌ Retake needed: it's blurry"** (or *too dark* or *something covers it*): Lena explains how to fix it
   and the camera opens again. **"✅ Good, done"** turns the task green ✓ and she moves on.
5. The progress bar fills up to **14/14**, then Lena says goodbye and the call ends.

## The 14 photo tasks (route order)
| # | Stop | Task (EN) | Aufgabe (DE) | Demo photo |
|---|---|---|---|---|
| 1 | Outside | Scaffolding area | Gerüststellfläche | **blurry → retake** → sharp ✓ |
| 2 | Outside | Heat pump location outdoors | Aufstellort Wärmepumpe (außen) | ✓ |
| 3 | Outside | Wall penetration, outside | Wanddurchbruch außen | ✓ |
| 4 | Roof | Photos of the roof surfaces | Fotos der Dachflächen | **blurry → retake** → sharp ✓ |
| 5 | Roof | Photo of a roof tile | Foto eines Dachziegels | ✓ |
| 6 | Roof | Photos of the solar thermal system | Fotos der Solarthermie | ✓ |
| 7 | Heating & basement | Photos of the current heating system | Fotos der aktuellen Heizung | ✓ |
| 8 | Heating & basement | Location of the new heat pump's indoor unit | Platz für die Inneneinheit | ✓ |
| 9 | Heating & basement | Wall penetration, inside | Wanddurchbruch innen | ✓ |
| 10 | Meter cabinet | Photos of the meter cabinet | Fotos des Zählerschranks | **too dark → retake** → ✓ |
| 11 | Meter cabinet | Photo of meter 1.8.0 | Foto Zähler 1.8.0 | **thumb covers display → retake** → ✓ |
| 12 | Meter cabinet | Photo of meter 2.8.0 | Foto Zähler 2.8.0 | ✓ |
| 13 | Meter cabinet | Photo of the service connection box | Foto des Hausanschlusskastens | ✓ (homeowner asks "should I open it?" → "No") |
| 14 | Paperwork | Photo of the power of attorney | Foto der Vollmacht | ✓ |

All demo photos are **our own generated test photos** (`eval/synthetic/photos/syn_*.jpg`), not Reonic data.
The power of attorney photo is a blank form with no names.

## How Lena works
- **Voice:** an ElevenLabs Conversational AI agent ("Lena - site guide", premade voice *Jessica*, EN + DE).
- **Brain:** her prompt says to guide one photo at a time (what / why / how), always open the camera, react to
  photo results, never ask anyone to open the fuse box or connection box or to climb the roof, answer short
  questions, and close with what's done and what's open. **Guide only:** no analysis or prices.
- **Tools (run inside the app):** `get_progress` (open / retake / done tasks) and `open_camera(item_id)`.
- **Photo results:** after each photo the app sends Lena an `[app] …` message with the verdict from the team's
  pipeline. That's how she knows to ask for a retake.
- **Roles and languages:** salesperson or homeowner (different "how" wording), English or German.

## Run it
1. Backend: `.venv\Scripts\uvicorn copilot.api.app:app --port 8000`
2. App: `cd frontend` → `set API_TARGET=http://127.0.0.1:8000` → `npx vite`
3. `.env` needs `ELEVENLABS_API_KEY` and `ELEVENLABS_GUIDE_AGENT_ID=agent_8001m9nb49knepxa1vdb16m723d5`
4. Open a project → **Walk with Lena** → choose role and language →
   **Start the walk-through** (real call: microphone and real camera) or **Simulate a visit** (no microphone
   needed: a simulated homeowner voice and demo photos, about 8 minutes for all 14).

## FAQ
- **"Lena doesn't start"**: check both `.env` lines above and that the backend runs on the port `API_TARGET` points to.
- **"It says Not Found"**: the backend was restarted, and projects live in memory. Create a new project.
- **Automated voice test:** `.venv\Scripts\python scripts/voice_test_guide.py --lang en` (or `de`, add `--play`
  to hear it). It writes a WAV and a transcript with a judge score to `D:\dev-cache\exports\`.
- **Change Lena's prompt or voice:** edit `scripts/create_guide_agent.py`, then run it with `--update`.

## Code
`copilot/agents/voice/guide.py` (guide API: tasks, hints, photo verdicts, German names) ·
`frontend/src/components/voice/GuideSheet.tsx` (screen, call, simulation) ·
`frontend/src/screens/ChecklistHomeScreen.tsx` (button + camera hand-off) ·
`scripts/create_guide_agent.py` · `scripts/voice_test_guide.py` · `docs/LENA_SITE_GUIDE.md`
