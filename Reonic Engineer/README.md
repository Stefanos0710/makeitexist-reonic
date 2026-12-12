# Site Visit Copilot

Planner dashboard, evidence panel and consultant workspace for the Reonic hackathon task (roof and meter cabinet).

```bash
npm install
npm run dev      # http://localhost:5173
```

## What works
- **Planner**: readiness banner, key facts with source and confidence, risks with photo, open items with "Ask consultant", key quotes, photo strip with empty placeholders, accept / needs info / export JSON / evidence report.
- **Evidence panel**: reasons, rule-based confidence, flags, transcript quotes with "open in transcript" context, photos with quality verdict, side-by-side conflicts, change history.
- **Consultant**: "Before you leave" list, filled checklist (signatures left empty), drag-and-drop photo board, submit with blocker warning, inbox of planner questions.
- **Loop**: planner asks, consultant answers, the field updates, readiness is recomputed, planner sees an "Updated" badge. Overrides are logged.
- Confidence and readiness are computed in `src/engine.js`. A "filled" field without evidence is downgraded to "missing".

## What is seeded, not live
The extracted answers in `src/data/visits.js` were written from the build prompt's ground truth and checked against the transcripts. No model runs in this build. Photo-to-visit mapping in `src/data/photos.js` is a by-eye guess; unsure photos are `unknown`.

## Not built yet
Langfuse tracing, scores, datasets and experiments; OCR and vision steps; unit tests for the cross-check rules; voice notes.

## Photo to 3D (optional)
`scripts/generate-3d.mjs` sends one site photo to Meshy's image-to-3D API and saves `public/models/<visit>.glb`. The planner view loads it automatically and falls back to the built-in model when none exists.

```bash
export MESHY_API_KEY=your_key      # do not commit it
node scripts/generate-3d.mjs v2 p11
```
The photo is uploaded to Meshy. Sides the photo does not show are guessed by the AI. The API calls were written from Meshy's public docs and have not been run yet.

## Langfuse
Copy `.env.example` to `.env` and fill in `OPENAI_API_KEY` and the three `LANGFUSE_*` values.
```bash
npm run pipeline v1     # one traced run, writes public/results/v1.json
npm run dataset         # creates the ground-truth dataset in Langfuse
```
Each run is one trace (session id = visit id, tags `roof`, `meter`, `pipeline:v1-separate-steps`) with spans `ingest`, `transcript_extract` (model generations with token usage), `cross_check`, `checklist_fill`, `score`. Scores written: `evidence_exists`, `invented_value_rate`, `field_exact_match`, `missing_count`, `deferred_count`, `readiness`, `blocker_count`. Dates, IBANs and meter numbers are masked before export (`server/tracing.mjs`).

Not run yet: no keys were available when this was written. Not built: vision steps, version-comparison experiments, LLM judges, online evaluation.

## Agent vs planner review (Langfuse)
- `npm run pipeline v1` runs the text agent. Each answer carries reasoning, a confidence and the id of the model call that produced it. A second model call judges whether each quote supports its value.
- `npm run photos v1` runs the photo agent over the photos of a visit.
- `PROMPT_VARIANT=b npm run pipeline v1` runs the strict prompt. Results land in `public/results/experiments.json` and the traces are tagged `prompt:a` / `prompt:b`.
- Planner decisions (Review tab or the evidence panel) go to `POST /api/verdict`, saved in `server-data/verdicts.json` and sent to Langfuse as `planner_verdict` and `planner_agrees` scores on the agent's step. Disagreements also become items in the dataset `planner-corrections`. The Langfuse keys stay on the server.
- Consultant app: `/consultant`. Planner website: `/`.

## Installer report and "Ask why"
- **Report** tab: preview of the installer document, built by fixed rules from the visit file (no AI text). "Publish report" saves a numbered version to `server-data/reports/`; the installer page is `/report/v1` (print or save as PDF). Localhost only.
- **Ask why** button: click it, click anything, ask by typing or voice. Claude Haiku (`claude-haiku-5-5`) answers from that visit's record. Set `ANTHROPIC_API_KEY` in `.env` (read on each question, no restart). Calls are traced in Langfuse as `ask-why`. Voice uses the browser's speech service (works best in Chrome).
