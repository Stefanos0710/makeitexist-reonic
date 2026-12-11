# Site Visit Copilot · Reonic track · CSEE x OpenAI Hackathon 2026

Photos + conversation from a home visit → a filled Reonic checklist, with **evidence for every answer** and
**flags** for what is missing, contradictory or easy to overlook (old meter cabinet, asbestos roof, …).

> **Decided Mobile-First UX Baseline (Read First):** [`AGENTS.md`](AGENTS.md) · [`.agents/skills/reonic-ux-workflow/SKILL.md`](.agents/skills/reonic-ux-workflow/SKILL.md) · [`docs/DEMO_WORKFLOW_SPEC.md`](docs/DEMO_WORKFLOW_SPEC.md) · Interactive 58-frame mobile storyboard: [`docs/demo_walkthrough_deck.html`](docs/demo_walkthrough_deck.html)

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
  annotate.py            draws evidence boxes on photos (red flag / green answer / dimmed = not relevant)
  agents/
    base.py              VisitContext (input) and AgentOutput (items + flags)
    photo_sorter/        Donghyun: photo -> category, checklist slot, quality   (implemented)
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
  electrical_eval.py     vision step vs golden labels (fields + box IoU)
  compare_models.py      same photos on several OpenAI models: accuracy, boxes, checklist score, latency, cost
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

Team rules from [`docs/DEMO_WORKFLOW_SPEC.md`](docs/DEMO_WORKFLOW_SPEC.md) that the contract carries:
- **Confidence gate 0.70** (`CONFIDENCE_GATE`): below it don't pre-select. `value=None`, `needs_human`, top-2
  candidates in the note. The YAML rule engine applies it automatically (`engine.gate`).
- `ItemResult.review_state` (`ai_estimate` | `confirmed_by_user` | `corrected_by_user`, default `None`) and
  `acknowledged_evidence_refs`: agents leave them empty. `copilot/review.confidence_gate` marks filled AI answers
  `ai_estimate` (yellow) and gates non-rule items too; the API sets the human states (green) on review.
  `copilot/review.finish_readiness` is the shared Finish gate.
- `Flag.code` (stable id for the UI, e.g. `outdated_cabinet`, `retake_photo`), `Flag.explanation` (the "?" details),
  `Flag.append_note = {item_id, text}` (1-tap "Add to further notes"). `level: high` = critical, must be acknowledged
  before Finish.
- `Evidence.region` / `Evidence.box` (optional): where on the photo. `copilot/annotate.py` draws it.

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
photo ──► vision (OpenAI Responses API, structured output: ElectricalObservation + region boxes, cached)
                                                                              copilot/agents/electrical/vision.py
      ──► aggregate (visit facts + which photo AND which region backs each fact, pure Python)
                                                                              copilot/agents/electrical/aggregate.py
      ──► YAML rules (decisions + flags, editable by domain experts)          copilot/rules/electrical.yaml
      ──► direct fills (meter number, location, photo slots, quality check)  copilot/agents/electrical/agent.py
      ──► annotate (boxes on the photo: red = flag, orange = human decides,   copilot/annotate.py
          green = backs an answer, grey = seen; the rest is dimmed = not relevant)
```

```bash
ELECTRICAL_OFFLINE=1 python -m copilot.agents.electrical data/images/img_hsizg1hsizg1hsiz.jpg data/images/img_z587n9z587n9z587.jpg
python -m copilot.agents.electrical --annotate <photos...>   # real vision model + annotated photos in out/annotated/
python eval/electrical_eval.py                       # vision vs. hand labels (fields + box IoU)
python eval/compare_models.py                        # several models: accuracy, boxes, checklist score, latency, $
```

Offline mode uses hand-labelled observations (incl. hand-drawn boxes), so the rule layer is testable without an
API key (`tests/test_electrical.py`, `tests/test_regions.py`).

**Regions (where on the photo).** The vision step also returns `regions`: one box per relevant component or problem
(`screw_fuses`, `wooden_board`, `meter_display`, `rating_label`, `closed_cover`, `glare`, `finger_or_object`, ...).
Every answer and flag carries photo `Evidence` with `region` + `box`, so the UI / annotate can show exactly which
part of which photo a flag comes from. The sales rep sees what to retake, the engineer what to check. Boxes come
from the model and are approximate (pointing at the thing, not pixel-exact segmentation); `compare_models.py`
measures how well each model points (IoU with the golden boxes). Problems that concern the whole photo (too dark,
blur) have no box and are listed as "whole photo".

**Spec alignment (`docs/DEMO_WORKFLOW_SPEC.md`).**
- Beat 4: a meter photo made unreadable by glare / blur / darkness gets a high `retake_photo` flag (AGENTS.md baseline) ("Too much glare to
  read the meter number: please retake this photo.") pointing at the glare box, and `Meter number` becomes
  `needs_human` (not `missing`, the photo exists). The photo sorter does the same for photo slots no agent owns.
- Beat 5: wooden board or screw-in fuses -> ONE high callout `outdated_cabinet`: "Energy system appears to be heavily
  outdated and incompatible", the reasons in `explanation`, every reason's box as evidence, and an `append_note`
  for *More information about the building* (the example checklist has no electrical notes field).
- Gate: "Meter change needed? = No" for a digital meter (60 %) and "Meter cabinet replacement = Not sure" (40 %)
  are no longer pre-selected; they become `needs_human` with candidates.
- `Meter cabinet number` (required) is read if a label is readable, else `missing` with what to photograph.

**Photo sorter** (`copilot/agents/photo_sorter/`, step 1). One cheap vision call per photo (`detail: low`) ->
category + quality issues -> `ctx.photo_labels` with the checklist slots. Domain agents skip photos the sorter put in
another domain. The sorter fills only the photo slots no agent owns (heating system + nameplate, heat pump
locations, wall penetrations, scaffolding). Offline (`SORTER_OFFLINE=1` or no key) it reads
`data/images/LABELS.csv`. Model: `OPENAI_SORTER_MODEL`, default = `OPENAI_VISION_MODEL`.

**Hot water (heat pump block).** The sorter also reports per photo whether a hot water tank or an instantaneous
heater is visible (`hot_water`; oil tanks and expansion vessels don't count). `copilot/rules/heating.yaml` turns
that into "How is hot water supplied?": tank -> Hot water storage tank; only an instantaneous heater -> that answer
plus a medium flag "a heat pump usually needs a new hot water tank" (`code: no_hot_water_tank`, 1-tap note for
"More information about the hot water"); heating photos without either -> `needs_human` ("ask: tank, combi boiler
or instantaneous heater?"). If the voice agent hears something else in the transcript, crosscheck shows a conflict
(spec beat 6, tested in `tests/test_photo_sorter.py`). Eval: `case_09_hot_water_no_tank`.

**Model.** Default `gpt-6.2-sol` (gpt-5 is deprecated and returns 404). Picked with `eval/compare_models.py`,
first live run 2026-12-11 on 23 photos (16 electrical), ~$1.11 in total:

| model | fields | critical fields | guessed numbers | boxes hit (IoU >= 0.3) | checklist values / status | median latency | $ / 100 photos |
|---|---|---|---|---|---|---|---|
| gpt-6-luna | 93% | 88% | 0 | 86% | 92% / 92% | 5.1 s | 0.05 |
| gpt-6.1-terra | 93% | 88% | 0 | 84% | 92% / 92% | 5.8 s | 0.45 |
| **gpt-6.2-sol** | 94% | 90% | 0 | 86% | **100% / 100%** | 6.1 s | 0.90 |
| gpt-6.2-astra | 95% | 93% | 0 | 88% | 100% / 100% | 7.5 s | 3.44 |

sol gets every checklist answer of our test visits right at a quarter of astra's price. terra never commits on
"free meter space" (answers null), which turns a modern cabinet into "Not sure". gpt-6-luna is ~18x cheaper and
fine for plain photo sorting. Flag recall is 92% for all models because the asbestos flag (roof agent) is not built
yet. Results are cached in `out/cache/` per model and prompt version (a prompt change triggers a fresh run).

**Any agent can use this:** set `region` / `box` (0-1 fractions, `[x_min, y_min, x_max, y_max]`) on your photo
`Evidence` and `copilot.annotate.annotate(photos, items, flags)` draws it.

## Guided capture mode (step by step)

Two input modes share one pipeline. **All at once**: upload everything, the agents fill the checklist.
**Guided**: the consultant picks a part (electrical first) and the app turns the checklist into a photo guide,
one step at a time. Each photo is checked right away (right subject? quality? does it show what we need?), then
the part's normal pipeline (vision -> aggregate -> YAML rules) re-runs, so later steps branch on what was seen.
No new judging logic: the summary equals the all-at-once result on the same photos (tested).

- Steps are data: `copilot/guided/parts/electrical.yaml` (prompt, hint, expected photo type, retake/warn quality
  issues, needs, branching `when`, `done_if`, max tries, linked checklist items, short questions).
  Electrical flow: whole cabinet -> meter close-up -> [2nd meter if 2 meters] -> fuses (auto-done if visible)
  -> [wall around cabinet if screw fuses] -> service connection box, cover closed -> [fuse label if rating unknown]
  -> meter count / location / planned wallbox + heat pump.
- Never invents: "Can't find it" -> needs_human + flag; step out of tries -> closed with gaps + flag; an answer
  that contradicts a photo -> item `conflict`, both candidates as evidence, high flag. Photos can be added until
  Confirm (`reopen` a skipped step).
- New part (roof, heating): add `parts/<part>.yaml` and register its pipeline in `copilot/guided/pipelines.py`.
- API for the UI: `uvicorn copilot.guided.api:app --reload` (`/api/guided/...`, list in `copilot/guided/api.py`). Follows `docs/DEMO_WORKFLOW_SPEC.md`: every action returns `batch_delta` (same shape as `/ingest`), items carry `review_state` (yellow `ai_estimate` / green `confirmed_by_user`), the 0.70 confidence gate applies (`copilot/review.py`), and the summary has `finish_readiness`.
- Terminal harness: `ELECTRICAL_OFFLINE=1 python -m copilot.guided demo old_house|modern_house|gaps` or
  `python -m copilot.guided interactive`.

## Site visit app (mobile flow, storyboard beats)

Project Store API per `.agents/skills/reonic-ux-workflow/references/ui_and_api_contract.md` plus the mobile flow
built from Benno's design system (`frontend/src/visit/`):

```bash
uvicorn copilot.api.app:app --port 8000          # API (offline without a key, live with OPENAI_API_KEY)
cd frontend && npm install && npm run dev         # http://127.0.0.1:5174/#/visit  (?mode=offline to force labels)
```

Camera FAB -> take a photo (phone camera / file) or tap a demo photo -> the app returns to the checklist at once,
the result lands in the bottom toast stack (`batch_delta`) -> tap it: retake sheet (beat 4), meter review with
editable meter number (beat 4b), outdated-cabinet callout with "?" + "Add to further notes" + "Confirm & close"
(beat 5), conflict choices (beat 6). Finish runs the finish gate and badges the blocking sections. Human answers
are stored as `confirmed_by_user` / `corrected_by_user` and survive later batches.

## Agent Lab (watch the agents run)

`python -m copilot.lab` opens http://127.0.0.1:8765, a local test page (dev tool, not the product UI). Pick a test
case or photos from `data/images` (or upload your own), choose Offline (hand labels, free) or Live (`.env` key,
cached), press Run. It shows every step: sorter category / quality / hot water per photo, the electrical vision
output with its boxes, the aggregated facts, which YAML rules fired, the final items (yellow / amber / red /
green) and the flags with "?" explanation and "Add to notes". Edit `copilot/rules/*.yaml` and re-run to see the effect.

## Testing
Our own synthetic site visits live in `eval/cases/` (photos + transcript + expected answers decided up front).
`python eval/run_cases.py` runs them all and prints value accuracy, status accuracy and flag recall per case.
Missed flags are expected while agents are unfinished (e.g. asbestos until the roof agent exists).

## Data
See [`data/README.md`](data/README.md). Reonic's data is fictional and for this hackathon only, so photos,
transcripts and the brief are **not committed** (public repo): `scripts/setup_data.py` copies them from the
OneDrive folder/zip Reonic shared (photos downscaled to 1280 px). The checklist and our own labels are committed.

## Known limitations

- Electrical vision: some non-electrical photos (existing PV roof, wall with a pipe) come back as
  `other_electrical` instead of `not_electrical`; harmless for the answers, but they get no "not relevant" banner.

_(fill in before submission: where it still fails)_
