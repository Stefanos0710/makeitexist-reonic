# Demo guide — voice agent Mia, house video, website (Harismitha, branch `feat/voice-agent`)

Snapshot: tag `demo-2026-12-12` on branch `feat/voice-agent` (not merged into `main` yet).

## Run it (Windows, from the repo folder)

```
git fetch origin && git checkout feat/voice-agent
python -m venv .venv
.venv\Scripts\pip install -r requirements.txt
copy .env.example .env        # then paste your own keys into .env (OpenAI, ElevenLabs, Langfuse)
python scripts/setup_data.py <folder with the Reonic hackathon data>   # transcripts + photos (never committed)
.venv\Scripts\streamlit run app/mobile_app.py --server.port 8502
```

Optional, for the house video (stock clips + Reonic sample photos are not in git):
`.venv\Scripts\python scripts/fetch_house_media.py`, then `.venv\Scripts\python scripts/build_house_sequences.py`
(builds the three house videos with Jessica's voice-over; about a minute the first time).

## What to show (open these after the app runs)

| What | Link |
|---|---|
| App start screen | http://localhost:8502 |
| Checklist (filled from the conversation, quotes + timeline) | http://localhost:8502/?visit=transcript-1&jump=checklist |
| Mia — call screen, "Talk to Mia", demo call | http://localhost:8502/?visit=transcript-1&jump=call |
| The house — video with voice-over, before/after, 3D | http://localhost:8502/?visit=transcript-1&jump=house |
| House video full screen | http://localhost:8502/app/static/house/index.html?data=/app/static/visits/transcript-1/house.json&fs=1 |
| Pitch website | http://localhost:8502/app/static/site/index.html |

Change `transcript-1` to `transcript-2` or `transcript-3` for the other visits.

## What it does

- **Voice extraction** (`copilot/agents/voice/`): reads the visit conversation and fills the customer checklist items,
  every answer with the exact quote; conflicts are flagged, nothing is guessed. 15/16 right on Reonic's transcripts.
- **Mia** (ElevenLabs agent, `scripts/create_assistant_agent.py`): calls before you leave and asks what's still open,
  English or German. 10/10 simulated customers pass (`eval/voice_persona_suite.py`), 6/6 real-audio test.
- **House video** (`app/house_story.py`, `app/house_voice.py`): stock footage + sample photos + this visit's specs,
  narrated by ElevenLabs voice "Jessica"; tap the small pictures to compare.
- **Website** (`app/static/site/index.html`): one-page pitch site; every number on it comes from an eval script.

## Known limits (honest list)

- Mia currently asks only about the open items of the voice-agent scope (a handful of questions) — being extended.
- "Pull in my conversation" takes the most recent call (one visit at a time).
- Stock clips, Reonic photos, transcripts and generated voice files are git-ignored: run the two scripts above.
- `main` still has the voice-agent stub; this branch merges cleanly (2 trivial conflicts) — merge after team review.
