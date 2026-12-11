# Site Visit Copilot · Reonic track · CSEE x OpenAI Hackathon 2026

Photos + conversation from a home visit → a filled Reonic checklist, with **evidence for every answer** and
**flags** for what is missing, contradictory or easy to overlook (old meter cabinet, asbestos roof, …).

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
  agents/
    base.py              VisitContext (input) and AgentOutput (items + flags)
    photo_sorter/        Donghyun + Benno: photo -> category, checklist slot, quality
    electrical/          Donghyun: meter cabinet, meters, service connection box   (implemented)
    roof/                Benno (3D part: Harismitha): tile type, pitch, asbestos
    site_geo/            Stefano: Maps / Solar API, neighbours, property type
    voice/               Harismitha: STT + transcript facts with segment quotes
  rules/
    engine.py            YAML rule engine (facts -> answers + flags, with evidence)
    electrical.yaml      electrical rules; add <agent>.yaml for your own rules
app/streamlit_app.py     demo UI (TODO)
data/                    checklist, transcripts, photos (+ our labels)
eval/
  cases/<case>/          our synthetic site visits: photos.txt, transcript.json, expected.json, STORY.md
  run_cases.py           runs every case end to end and prints the score table
  score.py               value / status accuracy + flag recall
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
photo ──► vision (OpenAI, structured output: ElectricalObservation, cached)   copilot/agents/electrical/vision.py
      ──► aggregate (visit facts + which photo backs each fact, pure Python)  copilot/agents/electrical/aggregate.py
      ──► YAML rules (decisions + flags, editable by domain experts)          copilot/rules/electrical.yaml
      ──► direct fills (meter number, location, photo slots, quality check)  copilot/agents/electrical/agent.py
```

```bash
ELECTRICAL_OFFLINE=1 python -m copilot.agents.electrical data/images/img_hsizg1hsizg1hsiz.jpg data/images/img_z587n9z587n9z587.jpg
python -m copilot.agents.electrical <photos...>      # with OPENAI_API_KEY: real vision model
python eval/electrical_eval.py                       # vision vs. hand labels (data/images/electrical_golden.json)
```

Offline mode uses hand-labelled observations, so the rule layer is testable without an API key
(`tests/test_electrical.py`: old house, modern house, two meters + glare, unclear cabinet, no photos).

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
- API for the UI: `uvicorn copilot.guided.api:app --reload` (endpoint list in `copilot/guided/api.py`, docs at `/docs`).
- Terminal harness: `ELECTRICAL_OFFLINE=1 python -m copilot.guided demo old_house|modern_house|gaps` or
  `python -m copilot.guided interactive`.

## Testing
Our own synthetic site visits live in `eval/cases/` (photos + transcript + expected answers decided up front).
`python eval/run_cases.py` runs them all and prints value accuracy, status accuracy and flag recall per case.
Missed flags are expected while agents are unfinished (e.g. asbestos until the roof agent exists).

## Data
See [`data/README.md`](data/README.md). Reonic's data is fictional and for this hackathon only, so photos,
transcripts and the brief are **not committed** (public repo): `scripts/setup_data.py` copies them from the
OneDrive folder/zip Reonic shared (photos downscaled to 1280 px). The checklist and our own labels are committed.

## Known limitations
_(fill in before submission: where it still fails)_
