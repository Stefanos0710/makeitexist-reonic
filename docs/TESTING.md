# Tests and evaluations

The repo has unit and API tests for behavior, visit scenarios for end-to-end answers, and specialist evaluations for live provider quality. Offline results tell you how the checklist and review logic behave with known observations. Live evaluations measure the model or provider on actual inputs.

[Evaluation results](RESULTS.md) · [Case catalogue](../eval/cases/README.md) · [Maps validation](../eval/MAPS_VALIDATION.md) · [Architecture](ARCHITECTURE.md)

## Offline baseline

Install the root Python requirements and frontend dependencies first. Run these commands from the repo root with trace credentials unset.

```powershell
$env:SORTER_OFFLINE = '1'
$env:ELECTRICAL_OFFLINE = '1'
$env:ROOF_OFFLINE = '1'
$env:SITE_GEO_OFFLINE = '1'
$env:VOICE_OFFLINE = '1'
python -X utf8 -m pytest
python -X utf8 eval/run_cases.py
npm --prefix frontend run build
```

The root pytest discovery path is `tests/`. The roof prototype has its own backend requirements and pytest suite. Run that suite from `roof_tiles_classifications/backend/`. The Node voice-page lifecycle test can run independently with `node tests/voice_page.cjs`. [Root pytest config](../pytest.ini) · [Roof prototype](../roof_tiles_classifications/README.md)

| Focus | Tests and failure signals |
| --- | --- |
| Shared checklist, merge, and review | `test_checklist.py` and `test_pipeline.py` cover visible items, confidence, conflict, user decisions, and later evidence. |
| Project API | `test_api.py` covers uploads, rejected files, targeted capture, stale reviews, four-side capture, conditional Finish checks, and address and voice integration. |
| Photo and electrical | `test_photo_sorter.py`, `test_electrical.py`, `test_regions.py`, and `test_guided.py` cover labels, rules, region evidence, and branching capture. |
| Roof and voice | `test_roof.py`, `test_voice.py`, and `test_mia_checklist.py` exercise tile and transcript decisions and the question bank. |
| Maps and 3D | `test_maps_validation.py`, `test_dossier.py`, `test_modules.py`, and the facade, parcel, room, viewer, and geometry tests exercise partial inputs and provider behavior. The Maps regression matrix contains strict expected failures with reasons in code. |
| Developer tools | `test_lab.py` checks that the lab exposes the offline results for each stage. |

[Root test suite](../tests/) · [Common test fixtures](../tests/conftest.py) · [Maps regression matrix](../tests/test_maps_validation.py)

## End-to-end case scorecard

Each case describes source files and expected values, statuses, and flags. `python -X utf8 eval/run_cases.py case_10` runs just the cases whose folder name contains `case_10`. The scorer compares checkbox lists without regard to order. It checks flags by matching expected text fragments against flag text and explanations. It writes each visit result to `out/<case>.json` and the scorecard to `out/scores.json`. The runner can complete with mismatches, so inspect the scores.

The generated electrical and sorter fixtures work from a fresh checkout. Golden-labelled photo observations are selected by filename. Tests that open or display original image files, or evaluations that send them to a provider, need the local assets. Offline voice extraction requires an exact cache match, so a fresh environment can score a transcript case differently from a warm demo. [Case loader](../copilot/orchestrator.py) · [Runner](../eval/run_cases.py) · [Scorer](../eval/score.py) · [Data guide](../data/README.md)

## Provider and model evaluations

| Evaluation | What to inspect |
| --- | --- |
| [Electrical vision](../eval/electrical_eval.py) | Field accuracy and box overlap against the electrical golden labels. Compare a new model or effort setting through [model comparison](../eval/compare_models.py), which also reports checklist metrics, latency, tokens, and estimated cost. |
| [Generated photo score](../eval/synthetic/score.py) | Live sorter and electrical results against the held-out test photos. Its output includes `out/synthetic_scores.json`. [Dataset notes](../eval/synthetic/README.md) |
| [Roof prototype](../eval/roof_live_eval.py) | Live tile, condition, and quality cases for the standalone prototype. Use `--list` to inspect case IDs before making provider calls. |
| [Voice extraction](../eval/voice_eval.py) | Checks transcript answers against labelled reference values. `--langfuse` runs the traced dataset evaluation. |
| [Voice follow-up](../eval/voice_persona_suite.py) | Scores conversation behavior across simulated customers. `--recheck` evaluates saved calls, and the separate [audio smoke test](../scripts/live_audio_smoke.py) exercises the actual audio protocol. |
| [Maps public-site validation](../eval/run_maps.py) | Compares dossier and checklist results with reference sites and address controls. `--live` opts into provider calls and writes `out/maps_validation.json` by default. [Recorded results](../eval/MAPS_VALIDATION.md) |

Record which dataset, provider configuration, and cache state produced a result. A change to extraction should be checked against the underlying facts and the final checklist. A change to review should also preserve the path from the live item to the pending queue and Finish. [Architecture and merge details](ARCHITECTURE.md)

## Field cases to collect next

Start with **one complete phone-based visit** and **one pair of adjoining addresses**. The first can cover several agents in a single run. The second isolates the highest-impact failure in the Maps pilot.

| Field case | What to collect and test |
| --- | --- |
| **Full visit and hot-water handoff** | With permission, photograph a boiler and the hot-water equipment, then add a note describing how the house gets hot water. Label the equipment and actual supply independently. Include an unclear photo or a spoken revision. Check the photo slot and proposed answer, the newest review item, whether resolving it clears the queue, and what reaches Finish and export. This also helps resolve case 09, where the recorded scorecard returned a conflict and the expected file expected a filled instantaneous-heater answer. [Case 09](../eval/cases/case_09_hot_water_no_tank/) · [Baseline](../eval/MAPS_VALIDATION.md#offline-results) |
| **Adjoining roofs and system scope** | Choose two row houses or adjoining buildings with independently identified roof outlines. Compare the geocoded property and selected Solar roof for each address. Include a building with documented rooftop thermal collectors or balcony-only PV if available. Record the selected roof before and after review and which fields autofilled. The public-site pilot had no verified balcony-only cases and limited data for thermal positives and measured clearance. [Maps validation](../eval/MAPS_VALIDATION.md) |
| **Meter serial versus reading** | Take a sharp photo of a real meter and a second where the digit display is hidden or reflective while the serial label remains legible. Label the exact serial, register, and reading from verified evidence. Watch for a usable serial paired with a retake, then replace the photo and record the new result. The current split example uses generated test imagery. [Electrical case 12](../eval/cases/case_12_syn_two_meters_bad_photos/) |
| **Roof assessment in the main app** | Use a safe ground-level close-up, a wider view, and a blurred example of the same roof. Record which image actually supports tile type, moss, and condition. Submit them one at a time in a live project. Check that stronger usable evidence updates the right field and the blurred image enters review. The current per-field project test injects observations. The separate roof prototype evaluation runs a different pipeline. [Integrated roof test](../tests/test_api.py#L156) · [Prototype evaluation](../eval/roof_live_eval.py) |
| **Live voice on a phone** | Record a brief deliberately ambiguous answer, then correct it during a live follow-up. On the phone, check microphone permission, the imported conversation, and what the checklist cites after the correction. Reopen the visit and try importing the same conversation ID once more. Record whether items or notes duplicate. The voice-page test mocks the browser and SDK, and the scripted audio smoke test exercises the protocol. [Voice lifecycle test](../tests/voice_page.cjs) · [Scripted audio test](../scripts/live_audio_smoke.py) |

For each case, record the expected answer and source before running the app. Save the proposed value and review state, the cited evidence, and the state after the consultant's action. A short redacted screen recording or screenshots are enough for a case study. Keep original photos, addresses tied to private visits, and raw conversations local. [Data guide](../data/README.md)
