# Site Visit Copilot for Reonic

Turn site photos, address data, and conversations into a checklist for solar and heat-pump projects. Consultants can check the source of an answer, resolve gaps on site, and hand a reviewed checklist to the planning team.

*Built for the Reonic track at the CSEE × OpenAI Hackathon 2026.*

[Pitch video](https://youtu.be/iUT2sh2-ZTk) · [Langfuse dashboard](https://cloud.langfuse.com/project/cmxjgcy8i00z7ad0jv9nrwpz5/dashboards/cmxkjniqg0364ad0e2ed4zy3q) · [Langfuse video](https://youtu.be/XeqOQaigCrs)

[Quick start](#quick-start) · [Features](#features) · [The visit](#the-visit) · [Architecture](#architecture) · [Agent guides](#agent-guides) · [Validation](#validation)

## Features

<p align="center">
<picture>
  <source media="(max-width: 600px) and (prefers-color-scheme: dark)" srcset="docs/media/readme/hero-mobile-dark.png">
  <source media="(max-width: 600px) and (prefers-color-scheme: light)" srcset="docs/media/readme/hero-mobile-light.png">
  <source media="(prefers-color-scheme: dark)" srcset="docs/media/readme/hero-dark.png">
  <img src="docs/media/readme/hero-light.png" alt="Overlapping iPhone screens show the 3D roof, an electrical warning and Lena’s photo guidance. The wider view also shows photo evidence and engineer handoff.">
</picture>
</p>

**Turn photos, address data and conversations into a reviewed Reonic checklist.**

<p align="center">
<picture>
  <source media="(max-width: 600px) and (prefers-color-scheme: dark)" srcset="docs/media/readme/steps-mobile-dark.png">
  <source media="(max-width: 600px) and (prefers-color-scheme: light)" srcset="docs/media/readme/steps-mobile-light.png">
  <source media="(prefers-color-scheme: dark)" srcset="docs/media/readme/steps-dark.png">
  <img src="docs/media/readme/steps-light.png" alt="Four steps. 1 Pin the address: dossier and 3D roof model before you arrive. 2 Capture and talk: photos, voice notes and transcripts, with Lena guiding. 3 Review: confirm, correct or defer, and conflicts wait for you. 4 Hand off: finish gate, then a Reonic JSON with evidence.">
</picture>
</p>

<table>
<tr>
<td align="center" valign="top" width="33%"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/media/readme/tiles/lena-dark.png"><img src="docs/media/readme/tiles/lena-light.png" width="44" vspace="9" alt=""></picture><br><b>Lena</b><br><sub>Get photo guidance and follow up with customers in English or German.</sub></td>
<td align="center" valign="top" width="33%"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/media/readme/tiles/evidence-dark.png"><img src="docs/media/readme/tiles/evidence-light.png" width="44" vspace="9" alt=""></picture><br><b>Source evidence</b><br><sub>Trace a finding to its photo, transcript or map source.</sub></td>
<td align="center" valign="top" width="33%"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/media/readme/tiles/problems-dark.png"><img src="docs/media/readme/tiles/problems-light.png" width="44" vspace="9" alt=""></picture><br><b>On-site alerts</b><br><sub>Review cabinet warnings, retake requests and conflicting answers.</sub></td>
</tr>
<tr>
<td align="center" valign="top" width="33%"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/media/readme/tiles/roof3d-dark.png"><img src="docs/media/readme/tiles/roof3d-light.png" width="44" vspace="9" alt=""></picture><br><b>3D roof preview</b><br><sub>See the house in 3D before you arrive.</sub></td>
<td align="center" valign="top" width="33%"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/media/readme/tiles/address-dark.png"><img src="docs/media/readme/tiles/address-light.png" width="44" vspace="9" alt=""></picture><br><b>Address dossier</b><br><sub>Solar, LoD2, grid operator and monument checks.</sub></td>
<td align="center" valign="top" width="33%"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/media/readme/tiles/roof-dark.png"><img src="docs/media/readme/tiles/roof-light.png" width="44" vspace="9" alt=""></picture><br><b>Roof analysis</b><br><sub>Tile type, moss, condition and suspected hazards.</sub></td>
</tr>
<tr>
<td align="center" valign="top" width="33%"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/media/readme/tiles/electrical-dark.png"><img src="docs/media/readme/tiles/electrical-light.png" width="44" vspace="9" alt=""></picture><br><b>Electrical reading</b><br><sub>Extracts meter readings and cabinet details.</sub></td>
<td align="center" valign="top" width="33%"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/media/readme/tiles/voice-dark.png"><img src="docs/media/readme/tiles/voice-light.png" width="44" vspace="9" alt=""></picture><br><b>Voice and transcripts</b><br><sub>Notes become answers, each with its quote.</sub></td>
<td align="center" valign="top" width="33%"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/media/readme/tiles/handoff-dark.png"><img src="docs/media/readme/tiles/handoff-light.png" width="44" vspace="9" alt=""></picture><br><a href="feature/app.md#review-and-hand-off"><b>Engineer handoff</b></a><br><sub>Reonic JSON with evidence and flags.</sub></td>
</tr>
<tr>
<td align="center" valign="top" width="33%"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/media/readme/tiles/finish-dark.png"><img src="docs/media/readme/tiles/finish-light.png" width="44" vspace="9" alt=""></picture><br><b>Finish gate</b><br><sub>Shows open items before handoff.</sub></td>
<td align="center" valign="top" width="33%"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/media/readme/tiles/phone-dark.png"><img src="docs/media/readme/tiles/phone-light.png" width="44" vspace="9" alt=""></picture><br><b>Phone pairing</b><br><sub>iPhone frame on desktop, QR to a real phone.</sub></td>
<td align="center" valign="top" width="33%"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/media/readme/tiles/offline-dark.png"><img src="docs/media/readme/tiles/offline-light.png" width="44" vspace="9" alt=""></picture><br><b>Offline demo mode</b><br><sub>Runs on fixtures, no API keys needed.</sub></td>
</tr>
</table>

[Every screen and feature, in detail →](feature/app.md)

## The visit

1. **Set the scope.** Create a Solar PV, Heat Pump, or combined visit. Open any applicable section from the Hub and confirm the property address.
2. **Capture and review.** Take photos, record a voice note, or upload a transcript. Review routed suggestions, retakes, and alerts at the top of their sections. Confirm or correct findings and leave open follow-ups on their checklist steps.
3. **Use Lena when helpful.** Lena can guide the visit or ask the customer selected follow-up questions. Returned answers await human confirmation.
4. **Submit or export.** The JSON includes evidence, flags, and open items. The server stores submissions as local snapshots.

> **Two sources, one open question.** In case 03, the homeowner mentions an instantaneous heater and the basement photo shows a storage tank. The checklist leaves the field blank and puts both sources side by side for the consultant. [Hot-water conflict case](eval/cases/case_03_hot_water_conflict/)

### Engineer handoff

<p align="center">
  <a href="feature/app.md#review-and-hand-off"><img src="docs/media/readme/engineer-handoff-macbook.png" width="920" alt="MacBook mockup of the engineer handoff dashboard, showing verified and AI-estimated answers, source evidence, open issues, and a Reonic JSON preview."></a>
</p>

*Desktop mockup using an offline demo visit.*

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

Install Python 3.11+ and Node.js 22 or later. Run these commands from the repository root.

Create a Python virtual environment with `python -m venv .venv`. Activate it with `source .venv/bin/activate`
on macOS or Linux, or `.\.venv\Scripts\Activate.ps1` in PowerShell.
Then install the dependencies and start the API.

```bash
python -m pip install -r requirements.txt
python -X utf8 -m uvicorn copilot.api.app:app --host 127.0.0.1 --port 8010
```

Start the frontend from the same directory in a second terminal.

```bash
npm --prefix frontend ci
npm --prefix frontend run dev -- --host 127.0.0.1 --port 5174 --strictPort
```

At [localhost:5174](http://127.0.0.1:5174/), choose **Create New Customer** and select the visit type. Without API keys the app defaults to offline fixtures. Try the generated meter close-up in the camera filmstrip or pin **Marienplatz 8, 80331 München**. Visits and submissions are stored in `out/projects` by default. Set `REONIC_PROJECT_STORE` to use another local directory.

If the frontend loads but cannot reach the API, check [the API status](http://127.0.0.1:8010/api/system-status) and confirm both terminals are still running. If either port is in use, stop the other local server on that port before retrying.

For live services, copy `.env.example` to `.env` in the repository root. Fill in the credentials for the services you use and restart the API. OpenAI enables live photo and transcript analysis. Google enables Maps and Solar. Set `ELEVENLABS_GUIDE_AGENT_ID` for the live on-site guide. The offline demo works without a `.env` file. [Environment template](.env.example) · [Maps setup and LoD2 import](docs/MAPS_DEMO_GUIDE.md) · [Lena voice configuration](docs/LENA_SITE_GUIDE.md#voice-configuration)

## Validation

Each panel measures a result the consultant can inspect in the checklist, its evidence, or the site dossier. The bars show the share of checks met, with the sample count labelled for each outcome.

<picture>
  <source media="(max-width: 600px)" srcset="docs/media/agent-evaluation-mobile.svg">
  <img src="docs/media/agent-evaluation.svg" alt="Five agent evaluation charts. Photo sorter attached the expected heating photo in 3 of 3 cases and matched hot water in 2 of 3. Electrical matched 23 of 23 checklist rows, including 6 of 6 generated-case meter number rows. Roof matched 2 of 2 checklist rows with photo evidence and found 3 of 3 expected flag fragments. Site and Maps placed 8 of 12 Solar roof centres within radius, filled PV correctly at 3 of 4 documented positives, and withheld all roof fills at 0 of 4 out-of-radius sites. Voice matched 10 of 10 checklist rows, supplied a quote and segment for 8 of 8 filled answers, and matched the normalized quote exactly in the cited segment for 5 of 8.">
</picture>

In the December 2026 baseline, **9 of 10** offline visits met every recorded checklist and flag expectation. That run includes four cases with generated photos. Case 09 returned a hot-water conflict where the fixture expected a filled answer. In the live Maps pilot, all four sites with an out-of-radius Solar roof centre still received a roof autofill. [Case definitions, evidence checks, and limits](docs/RESULTS.md#agent-output-evaluation)

The API regression suite covers the correction path from a glare retake to a replacement photo and a consultant-edited meter number that survives the next ingest. [Review regression](tests/test_api.py#L22)

[Run the tests](docs/TESTING.md) · [Model benchmarks](docs/RESULTS.md#llm-benchmarks) · [Mobile storyboard](docs/demo_walkthrough_deck.html) · [Data guide](data/README.md)
