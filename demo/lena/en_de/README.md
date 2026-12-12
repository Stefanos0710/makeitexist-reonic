# Lena: English then German

Open `lena_demo_en.gif`, then `lena_demo_de.gif`. Play `lena_en.mp3` / `customer_en.mp3` or the corresponding German tracks for the live source voices. GIFs are silent; the audio files preserve recorder timestamps and have initial silence. They are separate evidence tracks, not physical speaker loopback.

`CHECKLIST.md` contains the per-language pass/fail review, exact spoken text, answers, photos, verdicts and timing. `transcript_*.md` / `.json` preserve captured speech. `evidence_*.json` contains sanitized screen and upload evidence. `final_*.png` shows the final state.

Both recordings use fresh fictional projects, generated repository fixtures and real live ElevenLabs Lena + Roger speech. The app simulation uploads six photos using offline fixture labels for fast reproducibility, including one blurry roof shot followed by a usable replacement. This does not claim that the full visit or all photo tasks were completed. The on-screen completion message says remaining tasks stay open.

The capture uses a mobile Chromium viewport, fake media devices, hidden video elements and capture-only CSS to expand Lena's existing panel. No private Reonic photos, private transcripts, webcam frames, microphone input or credentials are included.

Reproduction: run the backend on :8000 and Vite on :5176 with API_TARGET=http://127.0.0.1:8000. Open a new project, Lena, choose EN, then Simulate a visit. Repeat on another new project with DE. Code and regression checks are on the fix branch; the stricter German preset was applied with scripts/create_guide_agent.py --update.

The supplied capture/render scripts retain local D: paths; adjust their constants for another machine. Dependencies: Python Playwright, Chromium and FFmpeg. Remote speech requires the locally configured environment, which is not included.
