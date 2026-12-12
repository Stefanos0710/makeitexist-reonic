# Photo sorter

The sorter looks at every photo once before electrical, roof, site/geo, and voice run. It gives the specialists a routing hint, attaches general-purpose photos to Reonic checklist slots, and turns visible hot-water equipment into a checklist proposal. The visit orchestrator calls `photo_sorter.run(ctx)` before it starts the parallel agent pool. [Sorter entry point](../../copilot/agents/photo_sorter/agent.py) · [Orchestrator](../../copilot/orchestrator.py) · [Architecture](../ARCHITECTURE.md)

## One photo, two outputs

![A heating photo with a visible storage tank fills the current heating system photo slot and supports a hot-water storage tank estimate.](../media/photo-sorter-decision.svg)

The file stays available as a heating attachment and as evidence for the hot-water answer. An oil tank or expansion vessel calls for a different decision. A conflicting conversation can also reopen the question. [Storage-tank and oil-tank tests](../../tests/test_photo_sorter.py#L89) · [Generated tank case](../../eval/cases/case_13_syn_feed_in_heat_pump_tank/)

## From a photo to a route

1. `sort_all` takes `VisitContext.photos` and returns one `PhotoSort` per input in input order. Live mode runs the per-image requests in a thread pool with up to eight workers.
2. `sort_photo` calls OpenAI Responses with the structured `PhotoSort` schema and a low-detail image. The result carries `category`, `quality_issues`, a short `description`, `confidence`, and a `hot_water` observation. The code supplies the actual filename after parsing.
3. `run` replaces `ctx.photo_labels` with the known labels. Each label carries the part IDs returned by `_slot_parts`. The helper resolves an image item and optional part by title and emits the IDs for every matching checklist item. It uses the first part when the named part is unavailable.
4. A provider failure or unknown offline filename yields `other` at confidence zero. The sorter leaves that image out of `ctx.photo_labels`. Electrical and roof can still inspect unlabelled photos. A model result labelled `other` with confidence can enter `ctx.photo_labels` and affect specialist routing.

[Classifier prompt](../../copilot/agents/photo_sorter/prompt.py) · [Observation schema](../../copilot/agents/photo_sorter/schema.py) · [Specialist filters](ELECTRICAL.md) · [Roof filters](ROOF.md)

## Which agent attaches the photo

| Sorter category | Checklist destination |
| --- | --- |
| `heating_system`, `hot_water_tank`, `hot_water_heater` | Current heating system photo part. |
| `heating_nameplate` | Nameplate part of the current heating system photo item. |
| `hp_indoor_location`, `hp_outdoor_location` | Proposed indoor or outdoor heat-pump location. |
| `wall_penetration_inside`, `wall_penetration_outside`, `scaffolding_area` | The corresponding image items. |
| `meter_cabinet_open`, `meter_reading`, `service_connection_box` | The electrical agent owns the final photo result. The generic meter route points to the 1.8.0 slot, while electrical reads the register and assigns the actual slot. |
| `roof_overview`, `roof_tile`, `roof_asbestos_fibre_cement`, `solar_thermal` | The roof agent owns the final photo result. |
| `existing_pv`, `existing_wallbox`, `passage_door_stairs`, `other` | Classification alone provides no automatic photo attachment. PV and wallbox still provide specialist routing hints. |

For sorter-owned image items the value is `{part_id: [filenames]}`. Evidence references the source photo and may include the description. The current implementation groups all files per image item before setting its status, so mixed-quality batches can contain an attachment proposal and a retake for one of its files. [Slot table and attachment logic](../../copilot/agents/photo_sorter/agent.py)

### Retakes

The sorter raises a high `retake_photo` for a mapped, sorter-owned photograph with blur, glare, or bad exposure. If every file for the image item has one of those issues, the item's status is `needs_human`. The schema also records `finger_or_object`, `too_far`, and `obstructed` for downstream use. Electrical and roof apply their own quality logic to specialist photos.

There are no localized boxes in the sorter schema. A retake references the whole image. In the project API, flags for new photos are surfaced in `batch_delta.rejected_photos`. Replacing the photo removes the old file from the active visit, then runs the pipeline again. [Quality rules](../../copilot/agents/photo_sorter/agent.py) · [Project API](../../copilot/api/app.py)

## Hot-water clues

The classifier can report hot-water equipment even when the primary category is a boiler or another heating subject. `hot_water_facts` aggregates visible storage tanks and instantaneous heaters and records which photos support each fact. The prompt distinguishes domestic hot-water cylinders from oil tanks and expansion vessels.

| Visit evidence | Rule result |
| --- | --- |
| Storage tank and instantaneous heater visible | A checkbox proposal containing both. |
| Storage tank visible | `Hot water storage tank`. |
| Instantaneous heater visible and no storage tank observed | `Instantaneous water heater` and a medium `no_hot_water_tank` flag with a note suggestion for the planner. |
| Heating photos with neither identified | `needs_human` and a low `hot_water_unknown` flag. |
| No heating or hot-water evidence | The heating rule emits no answer for this item. |

This rule path consumes the classifications directly, including their filenames. Attachment quality checks and the hot-water rules run separately. An incompatible transcript proposal can produce a cross-source conflict for the consultant. The photo-only rule describes equipment seen in the available images. [Heating rules](../../copilot/rules/heating.yaml) · [Cross-check](../../copilot/crosscheck.py) · [Hot-water conflict case](../../eval/cases/case_03_hot_water_conflict/STORY.md)

## Live configuration and offline inputs

| Setting | Effect |
| --- | --- |
| `OPENAI_SORTER_MODEL` | Model override. Falls back to the shared `OPENAI_VISION_MODEL`. |
| `SORTER_OFFLINE=1` or no `OPENAI_API_KEY` | Look up the filename in generated test labels and the Reonic label CSV. |
| `out/cache/photo_sorter/<model>-<hash>/<filename>.json` | Live cache. The hash covers prompts and schema. A provider error is returned as an unlabelled fallback without being written to this cache. |

Offline tests can use labelled filenames without opening the image. The camera demo needs the actual image to display it. Committed generated images can be used immediately. Original Reonic images are imported locally. [Reonic labels](../../data/images/LABELS.csv) · [Generated labels](../../copilot/synthetic.py) · [Data guide](../../data/README.md)

## Verify and debug

```bash
python -X utf8 -m pytest tests/test_photo_sorter.py
SORTER_OFFLINE=1 ELECTRICAL_OFFLINE=1 ROOF_OFFLINE=1 VOICE_OFFLINE=1 SITE_GEO_OFFLINE=1 \
  python -X utf8 eval/run_cases.py case_09
```

The focused tests cover mixed routing, slot ownership, blurry evidence, the structured request shape, storage tanks versus oil tanks, and a cross-source conflict. For a misrouted file, inspect its label before the specialist result. For a missing attachment, check whether `SLOTS` maps the category and whether the current checklist still has the matching image item and part titles. To inspect stages interactively, run `python -m copilot.lab --no-browser` and open its printed URL. [Sorter tests](../../tests/test_photo_sorter.py) · [Generated photo evaluation](../../eval/synthetic/README.md) · [Agent Lab](../../copilot/lab/app.py)
