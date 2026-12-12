# Electrical agent

The electrical agent turns photos of meters, cabinets, and service connections into checklist answers and planning alerts. Vision reports what is visible. A separate Python aggregation step and YAML rule engine decide what the checklist can use. The project API invokes `electrical.run(ctx)` through the visit orchestrator. Guided electrical capture reuses the same observations and rules. [Agent](../../copilot/agents/electrical/agent.py) · [Guided pipeline](../../copilot/guided/pipelines.py) · [Architecture](../ARCHITECTURE.md)

## One meter, two decisions

<picture>
  <source media="(max-width: 600px)" srcset="../media/electrical-decision-mobile.svg">
  <img src="../media/electrical-decision.svg" alt="The generated meter photo in case 12 shows the serial label 62 593 274 above a thumb covering the consumption display. The serial fills Meter number. The blocked display triggers a retake.">
</picture>

Case 12 uses a generated meter photo where a thumb covers the display but leaves the serial label visible. The offline case expects the meter number to fill while the reading still needs a new photo. That's the behavior to look for when testing the live model with field photos. [Case 12 expectations](../../eval/cases/case_12_syn_two_meters_bad_photos/) · [Field test](../TESTING.md#field-cases-to-collect-next)

## Pipeline

| Stage | Work and evidence |
| --- | --- |
| Route photos | Include the sorter's cabinet, meter reading, service connection, and wallbox categories, plus unlabelled files. |
| Observe each photo | Request high-detail structured `ElectricalObservation` output. It describes the subject, cabinet and fuse features, meters, readable text and display values, quality, and approximate regions of interest. |
| Combine quality signals | Union the sorter's supported quality issues with those returned by electrical vision. |
| Aggregate the visit | Produce a dictionary of facts and a parallel dictionary of source references. Source selection prefers relevant regions and falls back to a whole-photo reference. |
| Decide and publish | Apply YAML rules, add direct fills and retake flags, and add specialist labels where the sorter supplied none. The orchestrator merges the resulting `ItemResult` candidates. |

The OpenAI request uses `responses.parse` with the Pydantic schema. The local filename replaces the response filename. A malformed region is discarded independently of the rest of its observation. Region boxes use normalized `[x_min, y_min, x_max, y_max]` coordinates. [Schema](../../copilot/agents/electrical/schema.py) · [Vision](../../copilot/agents/electrical/vision.py) · [Aggregation](../../copilot/agents/electrical/aggregate.py) · [Annotation](../../copilot/annotate.py)

## What is read and what is inferred

| Signal | How the result is produced |
| --- | --- |
| Meter number and cabinet number | Direct text fills use the first readable observation in the input order. Meter number and cabinet number are separate fields. |
| Meter location and count | Location comes from open cabinet observations. Count uses the largest observed cabinet count. Two or more meters produce a human check for merging. One meter can yield an estimate of `No`. |
| Meter photo slots | OBIS `1.8.0` is the consumption-register slot, and `2.8.0` is the feed-in slot. Direct fill uses the observed register and defaults an unspecified register to `1.8.0` when choosing a slot. A readable close-up is preferred. |
| Cabinet replacement | Wood backing or screw-in fuses can trigger the high `outdated_cabinet` callout. Lack of free space can also produce `Yes`. A modern enclosure, breakers, and evidence of free space support `No`. Incomplete evidence stays open. |
| Meter change | A Ferraris meter can fill `Yes`. The digital-meter rule proposes `No` at 0.60, which keeps it in human review. |
| Main fuse and service connection | The lowest readable service-connection fuse value drives the rule checks. A closed cover or unreadable stamp leaves the rating unknown. A readable rating below 50 A can flag a load-planning check. The planned heat-pump rule can raise the high `main_fuse_too_small` alert when its planned-load input is present. |
| Existing wallbox and photo quality | A wallbox can raise a planning note. The quality checkbox and flags retain the relevant photo evidence. |

The rule engine evaluates clauses against aggregated facts. It keeps one result per item ID and uses priority to choose among matching rules for that item. Matched rules can still emit separate flags. A rule can suggest a note for a real Reonic field. The automated assessment supplies evidence for the planning team. Grid-connection decisions and any work on electrical equipment stay with qualified personnel. [Rules](../../copilot/rules/electrical.yaml) · [Rule engine](../../copilot/rules/engine.py)

## Review cases

- A meter close-up with glare and unreadable evidence can emit a high `retake_photo` tied to the meter number and the affected register slot. If no usable OCR backs the number, the meter-number item moves to `needs_human`. The preferred evidence regions are glare or obstruction, then the display.
- A readable serial number can survive a partly obscured display. The casing label and the kWh display are distinct pieces of evidence. Inspect both the proposed value and the retake flag for the photo.
- An outdated cabinet flag includes its reasons and can append a note to the building information field. The estimate and alert go to the same visit review flow. A human can confirm the answer and acknowledge the alert.
- A model exception becomes a zero-confidence failure observation. Aggregation can surface a low pipeline-health flag and other photographs can still contribute answers.

[Retake and fill logic](../../copilot/agents/electrical/agent.py) · [Quality tests](../../tests/test_electrical.py) · [Region tests](../../tests/test_regions.py)

## Guided capture

The standalone guided app exposes `/api/guided`. Its electrical part uses a YAML step definition for the cabinet overview, meter close-ups, fuses, service connection, and follow-up questions. The session checks an image against the current step, can recognize a photo for a later step, and branches on observed facts such as meter count. It tracks attempts, accepted files, skipped steps, and explicit answers. Skips and exhausted tries can produce open checks. A disagreement between an entered answer and a photo is surfaced as a conflict.

The guided pipeline feeds confirmed step answers such as planned loads into the same rule engine and returns a summary with Finish readiness. The main React visit uses project ingest for its camera and four-side exterior capture. [Guided API](../../copilot/guided/api.py) · [Session](../../copilot/guided/session.py) · [Step definition](../../copilot/guided/parts/electrical.yaml)

## Run and evaluate

`ELECTRICAL_OFFLINE=1` or a missing OpenAI key switches observation lookup to the checked-in electrical labels and the generated test set. The filename must match a label. Live mode uses `OPENAI_VISION_MODEL` and optionally `OPENAI_VISION_EFFORT`. Results are stored in `out/cache/electrical/<model>-<prompt-hash>/` by filename. The hash includes the prompt and schema. [Electrical labels](../../data/images/electrical_golden.json) · [Synthetic set](../../eval/synthetic/README.md)

```bash
python -X utf8 -m pytest tests/test_electrical.py tests/test_regions.py tests/test_guided.py
ELECTRICAL_OFFLINE=1 python -X utf8 -m copilot.agents.electrical eval/synthetic/photos/syn_meter_digital_readable.jpg
ELECTRICAL_OFFLINE=1 python -X utf8 -m copilot.guided demo old_house
```

Use cases 02, 04, and 07 for old cabinets, unclear evidence, and modern equipment, and cases 10 through 13 for generated meter and equipment examples. `eval/electrical_eval.py` compares observed fields and region boxes with labels. `eval/compare_models.py` adds checklist metrics, latency, token usage, and cost estimates for live calls. Start debugging a wrong checklist answer by checking the decoded observation, then the aggregated fact and source, then the fired rule. [Cases](../../eval/cases/) · [Benchmark results](../RESULTS.md#electrical-vision) · [Model comparison runner](../../eval/compare_models.py) · [Agent Lab](../../copilot/lab/app.py)
