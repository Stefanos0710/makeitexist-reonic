# Site Visit Copilot for Reonic

Turn site photos, address data, and conversations into a checklist for solar and heat-pump projects. Consultants can check the source of an answer, resolve gaps on site, and hand a reviewed checklist to the planning team.

*Built for the Reonic track at the CSEE × OpenAI Hackathon 2026.*

[Quick start](#quick-start) · [The visit](#the-visit) · [Architecture](#architecture) · [Agent guides](#agent-guides) · [Validation](#validation)

## The visit

1. **Set the scope.** Create a Solar PV, Heat Pump, or combined visit. Open any applicable section from the Hub and confirm the property address.
2. **Capture and review.** Take photos, record a voice note, or upload a transcript. Review routed suggestions, retakes, and alerts at the top of their sections. Confirm or correct findings and leave open follow-ups on their checklist steps.
3. **Use Lena when helpful.** Lena can guide the visit or ask the customer selected follow-up questions. Returned answers await human confirmation.
4. **Submit or export.** The JSON includes evidence, flags, and open items. The server stores submissions as local snapshots.

> **Two sources, one open question.** In case 03, the homeowner mentions an instantaneous heater and the basement photo shows a storage tank. The checklist leaves the field blank and puts both sources side by side for the consultant. [Hot-water conflict case](eval/cases/case_03_hot_water_conflict/)

## Architecture

Each evidence request rechecks the whole visit. The checklist stays usable while the agents run, and the project carries consultant corrections into later runs.

<picture>
  <source media="(max-width: 600px)" srcset="docs/media/architecture-mobile.svg">
  <img src="docs/media/architecture.svg" alt="The React app sends new evidence and review actions to FastAPI. Each analysis combines the project's evidence and human edits in VisitContext. The photo sorter runs first, then Electrical, Roof, Site and Maps, and Voice run in parallel. Their answers are cross-checked and gated at 0.70. The server saves the results and refreshes the appropriate checklist sections. Consultant reviews write back to the same locally stored project.">
</picture>

[Runtime and review flow](docs/ARCHITECTURE.md) · [API reference](docs/API.md)

## Agent guides

| Agent | What it does |
| --- | --- |
| [Photo sorter](docs/agents/PHOTO_SORTER.md) | Routes photos to specialist agents or checklist slots. A heating photo can also answer the hot-water question. |
| [Electrical](docs/agents/ELECTRICAL.md) | Reads meters and cabinets. A visible serial can fill even when the hidden display needs a retake. |
| [Roof](docs/agents/ROOF.md) | Classifies tiles, flags suspected hazards, and can use different pictures to assess moss and condition. |
| [Site and Maps](docs/agents/SITE_GEO.md) | Builds the address dossier and 3D view using Google Solar, Bavarian LoD2, and other sources. |
| [Voice](docs/agents/VOICE.md) | Checks transcript quotes and prepares follow-up questions from the open fields. |

## Quick start

Use Python 3.11+ and Node.js 22. From the repo root, start the API in your Python environment.

```bash
python -m pip install -r requirements.txt
python -X utf8 -m uvicorn copilot.api.app:app --host 127.0.0.1 --port 8010
```

Start the frontend from the same directory in a second terminal.

```bash
npm --prefix frontend ci
npm --prefix frontend run dev
```

At [localhost:5174](http://127.0.0.1:5174/), choose **Create New Customer** and select the visit type. Without API keys the app defaults to offline fixtures. Try the generated meter close-up in the camera filmstrip or pin **Marienplatz 8, 80331 München**. Visits and submissions are stored in `out/projects` by default. Set `REONIC_PROJECT_STORE` to use another local directory.

For **Live** projects, copy the environment template to `.env`. OpenAI handles photo and transcript analysis, Google enables Maps and Solar, and ElevenLabs supports audio and live follow-up. [Environment template](.env.example) · [Maps setup and LoD2 import](docs/MAPS_DEMO_GUIDE.md) · [Lena voice configuration](docs/LENA_SITE_GUIDE.md#voice-configuration)

## Validation

Each panel measures a result the consultant can inspect in the checklist, its evidence, or the site dossier. The bars show the share of checks met, with the sample count labelled for each outcome.

<picture>
  <source media="(max-width: 600px)" srcset="docs/media/agent-evaluation-mobile.svg">
  <img src="docs/media/agent-evaluation.svg" alt="Five agent evaluation charts. Photo sorter attached the expected heating photo in 3 of 3 cases and matched hot water in 2 of 3. Electrical matched 23 of 23 checklist rows, including 6 of 6 generated-case meter number rows. Roof matched 2 of 2 checklist rows with photo evidence and found 3 of 3 expected flag fragments. Site and Maps placed 8 of 12 Solar roof centres within radius, filled PV correctly at 3 of 4 documented positives, and withheld all roof fills at 0 of 4 out-of-radius sites. Voice matched 10 of 10 checklist rows, supplied a quote and segment for 8 of 8 filled answers, and matched the normalized quote exactly in the cited segment for 5 of 8.">
</picture>

In the December 2026 baseline, **9 of 10** offline visits met every recorded checklist and flag expectation. That run includes four cases with generated photos. Case 09 returned a hot-water conflict where the fixture expected a filled answer. In the live Maps pilot, all four sites with an out-of-radius Solar roof centre still received a roof autofill. [Case definitions, evidence checks, and limits](docs/RESULTS.md#agent-output-evaluation)

The API regression suite covers the correction path from a glare retake to a replacement photo and a consultant-edited meter number that survives the next ingest. [Review regression](tests/test_api.py#L22)

[Run the tests](docs/TESTING.md) · [Model benchmarks](docs/RESULTS.md#llm-benchmarks) · [Mobile storyboard](docs/demo_walkthrough_deck.html) · [Data guide](data/README.md)
