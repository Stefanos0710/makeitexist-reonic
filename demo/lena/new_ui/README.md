# Lena in the NEW UI (team's guided visit, main @ 1169461): tested 12 Dec, ~19:30

## Recording
`lena_new_ui_guided_visit.gif`: the real app on the latest main:
1. Roof step: Lena says *"Roof surfaces to cover… never climb the roof"*; roof pitch from the address lookup is confirmed.
2. **Electrical & Grid**: Lena says *"Open meter cabinet… from about one metre… Don't remove covers, that's for the electrician."*
3. **Open camera** → a **too-dark** cabinet photo → **"Photo needs a retake: Too dark to judge the meter cabinet"**.
   Lena: *"Retake the photo… with the door open, the whole cabinet in the frame and enough light."*
4. **Retake camera** ("Use clear lighting and avoid glare") → clear photo → accepted. The analysis fills
   **meter number, meter location = basement, cabinet replacement = yes**, and raises the alert
   *"Energy system appears to be heavily outdated"* (old cabinet, no RCD). Lena: *"Review this alert."*

The live webcam image was hidden for the recording (privacy); the photos are the app's own sample photos.

## What was checked
| Check | Result |
|---|---|
| Lena wired into the new UI (backend router + `GuideSheet` in the guided visit) | ✅ |
| Lena's voice connects (ElevenLabs agent, "Listening…") | ✅ |
| Typed replies to Lena | ✅ (the answer is sent; the address lookup runs) |
| Lena opens the camera for the current task | ✅ |
| Photo check: blurry / too dark / covered → retake, good → done | ✅ (see table below) |
| Analysis fills checklist fields and raises alerts after a good photo | ✅ |
| German task names | ✅ (task names German; section headers come from the new UI and are English) |
| Frontend type check (`tsc -b`) | ✅ no errors |
| Team test suite | 258 passed, 8 failed (fail locally without the Reonic photo folder, same as before) |

## All 13 photo tasks through the real photo check (new main)
The new UI has **13** photo tasks (the old route had 14; the team reorganised the sections).

| # | Task | Bad photo → verdict | Good photo → verdict |
|---|---|---|---|
| 1 | Photos of the roof surfaces | blurry → **retake: "it's blurry"** | sharp → **done** |
| 2 | Photo of a roof tile | | → **done** |
| 3 | Photos of the solar thermal system | | → **done** |
| 4 | Photos of the meter cabinet | too dark → **retake: "it's too dark"** | clear → **done** |
| 5 | Photo of meter 1.8.0 | thumb over display → **retake: "something covers part of it"** | readable → **done** |
| 6 | Photo of meter 2.8.0 | | → **done** |
| 7 | Photo of the service connection box | | → **done** |
| 8 | Photo of the power of attorney | | → **done** |
| 9 | Photos of the current heating system | | → **done** |
| 10 | Location of the new heat pump's indoor unit | | → **done** |
| 11 | Wall penetration, inside | | → **done** |
| 12 | Heat pump location outdoors | | → **done** |
| 13 | Wall penetration, outside | | → **done** |

**Final: 13 / 13 done, 0 open retakes.**

## Notes for the team (new UI)
- If you type an answer before the address lookup finishes, the panel can stay on "Analyzing address…" and the
  camera button stays disabled. A page reload fixes it (the lookup result is kept).
- The webcam turns on when you open the camera (expected). Use the **Samples** tray under the camera for demo photos.
- For the live voice call, the browser has to allow the microphone. Typing to Lena always works.
