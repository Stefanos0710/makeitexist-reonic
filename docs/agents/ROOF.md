# Roof agent

The roof agent reads site photos for tile type, roof condition, and visible equipment. It fills roof photo slots, flags observations worth checking, and can compare a tile photo with a consultant's voice note. Maps provides the address-based geometry and pitch estimates. This page covers the integrated visit flow and the boundary with the separate roof tile prototype. [Agent](../../copilot/agents/roof/agent.py) · [Maps agent](SITE_GEO.md) · [Architecture](../ARCHITECTURE.md)

## Which photo supports each finding?

<picture>
  <source media="(max-width: 600px)" srcset="../media/roof-decision-mobile.svg">
  <img src="../media/roof-decision.svg" alt="Real roof photos illustrate three decisions. A tile close-up shows extensive moss, an overview shows the roof around solar panels, and a blurred copy of the close-up illustrates a retake request.">
</picture>

The photos illustrate the decisions tested with injected observations. The project API regression uses the close-up for **Heavy moss** and the wider view for **Good** roof condition. A blurred shot with 0.99 confidence still triggers a retake and leaves both estimates in place. [Per-field roof regression](../../tests/test_api.py#L156) · [Live field test](../TESTING.md#field-cases-to-collect-next)

Photo credits. Dave Croker's *Moss on the roof* is cropped and reused with simulated blur under CC BY-SA 2.0. Downtowngal's *Solar panels on roof* is cropped under CC BY-SA 4.0. The photographs show separate properties. [Moss photo](https://commons.wikimedia.org/wiki/File:Moss_on_the_roof_-_geograph.org.uk_-_1062007.jpg) · [CC BY-SA 2.0](https://creativecommons.org/licenses/by-sa/2.0/) · [Solar roof photo](https://commons.wikimedia.org/wiki/File:527_N_Gramercy_Solar_panels_on_roof.jpg) · [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/)

## Inputs and observations

1. Roof receives `VisitContext.photos`, the current checklist, sorter labels, and text voice notes. It examines photos labelled as roof tile, overview, corrugated fibre cement, solar thermal, or existing PV, together with photos the sorter left unlabelled.
2. `observe_all` makes one structured OpenAI Chat Completions call per photo in live mode. The result is a `RoofObservation` with a photo type, tile type and candidates, quality issues, and a short description. Mossiness, condition, and suspected asbestos carry separate confidence scores. PV, solar thermal, defects, obstacles, and possible heritage are separate observations.
3. `decide` turns those observations into checklist candidates and flags. The agent adds a specialist photo label for a file when no upstream label exists.

The integrated observation schema has no region boxes. The evidence points to the photo and its description. Tile options match the checklist labels `Beaver tail`, `Flat tile`, `Pantile`, `Frankfurt pan tile`, and `Other`. [Vision](../../copilot/agents/roof/vision.py) · [Schema](../../copilot/agents/roof/schema.py) · [Prompt](../../copilot/agents/roof/prompt.py)

## Decision rules and checklist output

| Result | How the agent reaches it |
| --- | --- |
| **Tile type** | Ranks usable close-up and fibre-cement observations above overview shots, then compares tile confidence. At 0.70 or above the selected candidate can prefill the row. A lower score gives `needs_human` with the possible types in the note. |
| **Tile photo** | Fills the close-up image slot with usable tile or fibre-cement photos. If no close-up is usable, the item remains missing or needs a human check, depending on the available evidence. |
| **Roof surfaces** | Routes usable overview, PV, solar thermal, and fibre-cement photos to the roof-surfaces-to-cover part. |
| **Solar thermal and PV** | A positive sighting can fill `Yes`. Solar thermal also fills its photo slot. The roof photo agent emits no negative proposal from a lack of visible equipment. |
| **Building notes** | Adds a summary from moss, condition, obstacles, and possible asbestos observations. Heavy moss, poor condition, shading, or a historic appearance can also raise flags. |
| **Possible asbestos** | A suspected-asbestos observation or a fibre-cement photo type raises a high flag. The photo is evidence for inspection, and `Other` describes the tile or covering category. |

The quality gate for tile decisions pairs a low tile-confidence score with blur, a finger or object, bad exposure, or obstruction. Such observations can raise `retake_photo`. The agent also stores other quality labels, including reflection and distance. Positive-system sightings and the building-note summary use their own selection logic.

The voice-note path takes the first note with a recognized tile term, including spellings such as `Biberschwanz` and `Frankfurter Pfanne`. It can supply a tile candidate without a photo. Agreement increases the photo confidence by 0.05 up to 0.99. Disagreement creates an empty-value `conflict` with both pieces of evidence and a high flag. This keyword matcher reads consultant voice notes. The transcript agent handles the broader set of spoken fields. [Decision layer](../../copilot/agents/roof/agent.py) · [Voice agent](VOICE.md)

## Roof cards and exterior capture

The project API builds separate `roof_insights` for the UI. It obtains roof observations for all the project's photos, excludes files referenced by retake flags, and chooses a candidate separately for mossiness and condition. Confidence is compared per field, so a close-up can support moss while a wider view supports condition. The asbestos-related condition candidate can receive priority at the shared confidence threshold. Defect and obstacle lists come from the best ranked observation.

`POST /api/projects/{pid}/roof/review` accepts `confirm`, `override`, or `dismiss` for the two subfields. The optional `expected` snapshot protects an open assessment from a stale save. An override lives in the project state and the roof API recomputes the rest of the insight on subsequent visits to the endpoint. These cards sit alongside the ordinary checklist tile item and the finding in building notes.

The API tracks exterior views as `front`, `left`, `back`, and `right`. A first clear overview can seed the front. Targeted exterior capture requires a distinct usable photo for the side. These angles support the capture guide. The 3D map viewer gets its geometry from the address dossier. [Project API](../../copilot/api/app.py) · [Roof field card](../../frontend/src/components/roof/Roof3DFieldCard.tsx) · [Site roof card](../../frontend/src/components/SiteRoof3DCard.tsx) · [Maps demo guide](../MAPS_DEMO_GUIDE.md)

## Offline mode and evaluation

`ROOF_OFFLINE=1` or a missing OpenAI key looks up observations in `data/images/roof_golden.json`. Unrecognized filenames get `not_roof`. Live mode uses `OPENAI_VISION_MODEL` and caches successful observations by filename under `out/cache/roof/`. The cache key currently omits model and prompt versions. When comparing prompt changes or trying a different model, bypass or isolate that cache.

```bash
python -X utf8 -m pytest tests/test_roof.py tests/test_api.py
ROOF_OFFLINE=1 python -X utf8 -m copilot.agents.roof data/images/img_ud0zlwud0zlwud0z.jpg
```

The CLI command above uses the filename of a golden-labelled photo. The offline run reads the observation even on a checkout without the original image bytes. Case 08 covers damaged tiles and a solar thermal sighting. The unit tests cover fibre cement, distant and unclear photos, spoken tile types, and a photo-versus-note disagreement. The API tests exercise per-field roof assessments and exterior capture. [Roof golden labels](../../data/images/roof_golden.json) · [Case 08](../../eval/cases/case_08_roof_tiles_and_damage/) · [Unit tests](../../tests/test_roof.py) · [API tests](../../tests/test_api.py)

The standalone prototype uses its own FastAPI and React apps. Its stages include an image gatekeeper and distinct tile, condition, and transcript extraction steps. Its test suite is under `roof_tiles_classifications/backend/` and `eval/roof_live_eval.py` measures that prototype. Use `--list` to inspect available cases without provider calls. [Prototype guide](../../roof_tiles_classifications/README.md) · [Live evaluation](../../eval/roof_live_eval.py)
