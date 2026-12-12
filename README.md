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

## Maps agent: pre-visit dossier (Site Visit Copilot)

Enter an address, get up to 19 pre-filled checklist items plus a site plan.
`POST /maps/dossier {"address": "..."}` returns `{stage, mode, address, geo, items[], raw{}, licenses[]}`.
`items` are `ItemAnswer`s (`stage: "pre_visit"`, `agent: "maps"`). The agent never writes into the checklist, it only suggests.
In the copilot pipeline, `copilot/agents/site_geo` runs the same dossier for `VisitContext.address` and hands its answers to the orchestrator as `ItemResult`s (evidence type `geo`, `not_applicable` dropped), where crosscheck and the 0.70 gate apply as for every agent.
No hit, error or timeout (8 s per module) becomes `missing` with a `note`, never an invented value.

### Start

```bash
pip install -r requirements.txt
cp .env.example .env        # enter keys; MAPS_MOCK=1 = offline demo, MAPS_MOCK=0 = live
uvicorn main:app --reload   # browser: http://127.0.0.1:8000 (enter an address, get the pre-filled items)
python -m pytest -q
```

The page shows an aerial image with the building outline, neighbours and Solar roof faces, a compass of the roof orientations,
the neighbour distance scale, and the checklist grouped with a confidence meter per item.

Building data (once per area, ~100 MB download per 2 km tile, result ~3 MB in `data/buildings/`):

```bash
python -m maps_agent.import_lod2 "Street 1, 80331 München"
```

If the tile for an address is missing, `buildings` reports `missing` with exactly this command. The tiles of the three demo addresses are imported.
Vision needs `OPENAI_API_KEY` and `OPENAI_MODEL` (model name) in `.env`.

Windows note: `curl -d` with umlauts sends the Windows code page and the server answers 400. Send the body from a UTF-8 file
(`--data-binary @req.json`) or use PowerShell or the page.

Live examples with clean data (detached houses, Solar and LoD2 agree, tiles imported): `Cuvilliésstraße 24`, `Possartstraße 23` and `Wallnerstraße 5`, all in Munich.

Mock demo addresses (only these have fixtures for `MAPS_MOCK=1`, matched exactly after normalisation): `Marienplatz 8, 80331 München`,
`Prinzregentenstraße 60, 81675 München`, `Werner-Heisenberg-Allee 25, 80939 München`.

### The items

| Item | Id | Module | Kind |
|---|---|---|---|
| Property type | `95a7efc3` | buildings | ALKIS building function (AdV codelist, `maps_agent/alkis_functions.json`): garage/barn/mixed-use suggestions, non-residential left empty; `filled` for a clear detached house or block |
| More information about the building | `c492d8da` | buildings | measured LoD2 facts, `filled` when the Solar roof confirms the building |
| Distance to neighbouring buildings | `a2aa5384` | buildings | bucket from footprints, `filled` away from bucket edges |
| Can scaffolding be put up? | `bd6aa2b7` | buildings | `Yes` is `filled` for a detached building (eaves at most 12 m, two sides with 4+ m free), otherwise suggestion; never `filled` with `No` |
| Ownership | `f2e029d6` | buildings | guess for a detached single-family house, otherwise `missing` |
| More information about the outdoor area | `ba7ef50f` | buildings | measured free space per side and neighbour distance, `filled` for a detached building confirmed by the Solar roof |
| Heat pump location outdoors | `aaa8f15f` | buildings | photo plan: free space per compass side |
| Scaffolding area | `b3d365c5` | buildings | photo plan: sides with room for scaffolding |
| Is the building listed | `e38f2040` | heritage | BLfD WMS, `filled` on an address match or a clean no-hit |
| Roof pitch | `faf31360` | solar | Solar API |
| Photos of the roof surfaces | `1aa2942f` | solar | photo plan from roof segments |
| Desired system size in kWp | `6c27d96c` | solar | upper bound only, the customer's wish decides |
| Existing PV system | `0c08e347` | solar + vision | Solar `DETECTED_ARRAYS` plus aerial-image check |
| How is hot water supplied | `b4da743f` | priors | prior from the census block |
| Meter cabinet replacement | `9e18fc3f` | priors | prior from the construction period |
| Tile type | `d9a11fbf` | vision + solar | suggestion from the aerial image; `Other` is `filled` for a measured flat roof (90 %+ of the area under 5°, HIGH imagery) |
| Solar thermal system | `1de0a7b5` | vision | `filled` for a sure "No", suggestion otherwise |
| Details of the existing PV system | `f730f804` | derived | `not_applicable` after a `filled` "No PV"; kWp range from the detected module area when PV is seen (only emitted then) |
| Photos of the solar thermal system | `4a8e978c` | derived | `not_applicable` after a `filled` "No"; photo request when collectors are seen (only emitted then) |

Checked and left out: the other checklist items are customer wishes, photos of the meter or heating system, or meter details that no open source holds.
OpenStreetMap was tested as an extra source (Overpass was unreliable and the house had only `building=yes`) and the Marktstammdatenregister has no coordinates or street for small PV units, so neither is used.

The response of `/maps/dossier` contains these items in this order (plus `title`); the two derived items appear only when their parent item is answered. By design almost everything is `needs_human`
or `missing`: `filled` only for what is measured (roof pitch at HIGH imagery quality).

### How the right building is found

Geocoding gives a point, often on the street. The Solar API analyses a specific roof and returns the boxes of its roof segments.
The agent runs Solar first and uses that box as the building identity: all LoD2 polygons under it are merged into one building
(LoD2 splits complexes into parts), so footprint area, roof pitch, storeys and neighbour distance refer to the same building the Solar API analysed.
The same box centres the aerial image for vision and gives a second point for the monument lookup. Garages and commercial buildings
touching the house do not count as the other half of a semi-detached house.

### Modules and test status (live on 2026-12-11)

| Module | Source | Key | Status |
|---|---|---|---|
| `geocode` | Google Geocoding | `GOOGLE_MAPS_API_KEY` | tested live, `ROOFTOP` for the 3 demo addresses |
| `solar` | Google Solar API | `GOOGLE_MAPS_API_KEY` | tested live, quality HIGH in Munich, `DETECTED_ARRAYS` works |
| `buildings` | LoD2-BY (CityGML, indexed locally) | no | tested live for the 3 demo tiles |
| `heritage` | BLfD monument WMS | no | tested live |
| `priors` | Energie-Atlas Bayern, Zensus census block (WMS, `text/xml`) | no | tested live |
| `vision` | DOP20 WMS + OpenAI vision | `OPENAI_API_KEY`, `OPENAI_MODEL` | tested live with `gpt-4o-mini` |
| `grid_operator` | vnbdigitaler | no | tested live, fact only in `raw` (not a checklist item) |

Not connected: Marktstammdatenregister fallback, PVGIS, ALKIS, Solaratlas, Street View.

### Rules in the code

- Numeric confidence as in the example (high 0.9, medium 0.6, low 0.3). `filled` only from 0.8, otherwise `needs_human` (`contract.item` enforces this).
- Solar API: quality HIGH/MEDIUM = `filled` (0.9), BASE (satellite) = `needs_human`. Cached 30 days in `cache/solar/`.
- Geocode not `ROOFTOP`: everything location-bound becomes `needs_human`, confidence at most 0.3.
- Cross-check: LoD2 `Flat roof` against a Solar pitch above 10° = `conflict` (`sources_disagree`, single-part buildings only);
  Solar ground area against footprint outside 0.6 to 1.6 = `needs_human`. Thresholds are estimates.
- Property type (single-family up to 2 storeys, multi-family from 3) is only a rule of thumb at confidence 0.3. Attached building: suggestion `semi`
  (a terraced house is also possible, but there is no option for it).
- Never use satellite images from Static Maps or Map Tiles (EEA trap), only Solar Data Layers RGB or DOP20.

### Open

1. Import building tiles for more areas (command above). Any address in Bavaria works, it only needs the import.
2. Check Street View terms of use if vision should use Street View later.
3. Grid operator item: the checklist has none. If one asks for it, set its id in `GRID_OPERATOR_ITEM_IDS`.

Licence notices for every source used are in the `licenses` field of the response.


### Vision model (`MAPS_VISION_MODEL`)

Benchmarked 2026-12-12 on 20 aerial roof images, labelled blind (same prompt, two looks merged like the live agent):

| Model | PV right / wrong / unsure | Solar thermal "No" filled (errors) | Cost per address |
|---|---|---|---|
| gpt-6-luna | 16 / 3 / 1 | 17 (0) | $0.0006 |
| gpt-4.1-mini | 18 / 0 / 2 | 19 (1 false "Yes") | $0.0009 |
| **gpt-6.1-terra** | **20 / 0 / 0** | 18 (0) | $0.0033 |
| gpt-6.2-sol | 18 / 0 / 2 | 14 (0) | $0.005 |

`gpt-6.1-terra` is used (`MAPS_VISION_MODEL`, falls back to `OPENAI_MODEL`). A second check on roofs where the Solar API detector reports PV: all four models see the modules on the two roofs that have them and say
"no PV" on a glass atrium the detector mistook for modules; the dossier then keeps "Existing PV" as `needs_human` instead of `filled`.
Still untested: solar thermal "Yes" (no labelled roof has collectors).

## When an item is `filled` (no human review)

An item is `filled` only when evidence settles it and its option id exists in `checklist_map.json`; everything else stays a suggestion (`needs_human`) or `missing`.

| Item | `filled` when |
|---|---|
| Roof pitch | Solar API imagery quality HIGH |
| Existing PV | Solar API detector and the aerial-image check agree (both "no PV" or detector sees PV) |
| Is the building listed | The monument list has an entry with the same address (Yes), or no hit at the address point and the roof centre (No) |
| Property type | LoD2 says residential, building identity confirmed by the Solar roof, and it is clearly a detached house (at most 2 storeys, at most 300 m²) or a block (4+ storeys and at least 9 m to the eaves, since LoD2 counts mansard levels as storeys) |
| Neighbour distance | Building identity confirmed and the measured distance is at least 0.75 m away from a bucket edge (5/10/20/50 m) |
| Solar thermal | "No" only, from the sharp 10 cm Solar image, two model runs agree with confidence 0.85 or more (0.8 let an unclear roof with possible collectors through) |

Also `filled`: the building facts (storeys, height, roof form, footprint) and a scaffolding "Yes" under the rules in the table above. Best case on clean detached houses: 9 of 17 filled plus 2 not applicable.

Never `filled` (by design, no open source holds it): desired system size, ownership, hot water, meter cabinet, tile type (the model's guess), and the three photo plans. They stay suggestions for the site visit.


## 3D roof model

The view in the page is built from the **exact LoD2-BY solids**: every roof, wall and ground polygon of the buildings within about 95 m, with real heights, so the roofs are straight
planes with sharp ridges and hips, not a pixel mesh. Roof faces get the Google Solar aerial image as texture (RGB layer, orthorectified, so it lines up with the LoD2 roof),
walls are plain plaster with generic windows, and the sun slider casts real shadows (solar time, no weather). Modes: Realistic, Roof faces (colour by slope direction, pitch labels,
hover tooltip and table row) and Sun yield (kWh per kWp and year of the matching Google Solar segment). Each LoD2 face is matched to a Solar segment by direction, slope and distance;
the table shows both pitches so disagreements are visible.

What LoD2 does not model is measured server-side in `maps_agent/roof3d.py` (`raw.roof3d`, live data, no mock; about 0.2 s per house) and drawn by the viewer:
- **Alignment**: the Google DSM/photo sit up to ~2 m off LoD2; the shift that best matches the measured roof heights to the LoD2 planes is applied to photo, ground and objects.
- **Raised objects** (chimney, vent, dormer) from the DSM residual over the LoD2 plane: one object per local height peak (smoothing merges neighbouring chimneys), footprint at half the peak height (the DSM is smoothed), an oriented rectangle snapped to the roof face's eave/slope axes. Rejected: bumps below 3.5x the face's own noise, thin strips (LoD2 misfits at roof joints), > 3.2 m "chimneys" and anything next to high non-building pixels outside the roof (tree crowns over the eaves).
- **Flush objects** (skylight, existing panel) from the 10 cm photo: per face, pixels clearly lighter or of another hue than the face's own covering (Lab), green excluded (canopy), rectangular blobs of window size that are also flat in the DSM. Existing panels (dark blue-black) are shown as "panel?".
- **Sizes** are width along the eave x length in the roof plane, plus height above the roof for raised objects; listed per face in the table and as labels in Roof faces / Dimensions.
- **Overhangs**: LoD2 roofs end at the wall line, real ones overhang it. The overhang is measured on every edge where the eave is visible (building mask following the extended roof plane) and one robust depth per house is used for eaves and one for verges (median; typical 0.45 / 0.3 m when trees hide all edges); no overhang where a higher wall rises behind the edge. Corners are mitred, and every edge gets a 0.2 m fascia board and a soffit.
- **Dimensions** mode: footprint edges, eave and ridge height (LoD2), eave length and rafter length per face.
- **3D model** mode: a clean model of the house on the same exact shell: roof tiles tinted with each face's photo colour, eaves with fascia and gutters, ridge and hip caps, windows per storey (and gable attic windows, one door) placed where they fit the wall polygon, the measured objects as solids, trees from the DSM canopy peaks (height, crown radius), and a PV layout (430 Wp, 1.13 x 1.76 m modules, 0.4 m edge setback, 0.3 m around every object, no north faces, rows packed greedily from the eave). Windows and door are placed, not surveyed.
Checked on the three demo addresses against the aerial photo; test: `tests/test_roof3d.py` (synthetic house with known chimney, skylight, tree and shift). Detection is an approximation of what the aerial data shows, not a survey: small vents under ~0.5 m and objects hidden under trees are missed.

- `maps_agent/import_lod2.py` also writes `data/lod2_3d/<tile>.json` (3D surfaces within 130 m of each imported address). Import once per area:
  `python -m maps_agent.import_lod2 "Possartstrasse 23, 81679 Muenchen"`. Without it `raw.lod2_3d` is missing with this command in the note and the page falls back to the approximate model.
- `maps_agent/lod2_3d.py` reads that file (offline) and picks the target building by overlap with the Solar roof box, else the point inside, else the nearest within 25 m.
- `maps_agent/model3d.py` (fallback and aerial image) fetches the Solar Data Layers (DSM, RGB, mask), cached 30 days, and fits planes to the measured surface when no exact LoD2 3D data exists.
  Decoder: `tifffile` (PIL misreads Google's float32 GeoTIFF). Heights are referenced to the ground right around the target building (sloping sites).
- Licence: 3D buildings LoD2-BY, LDBV, CC BY 4.0 (added to the dossier licences).
