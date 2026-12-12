# Evaluation results

The December 2026 evaluation covers checklist output, source evidence, and flags from the integrated visit. The model benchmarks use identical inputs for each model within a task. [Reproduction guide](TESTING.md) · [Test catalogue](../eval/cases/README.md)

[Agent outputs](#agent-output-evaluation) · [Offline checklist regression](#offline-checklist-regression) · [Live Maps pilot](#live-maps-pilot) · [LLM benchmarks](#llm-benchmarks)

## Agent output evaluation

The README charts use the saved December 2026 offline `ChecklistOutput` artifacts and the live Maps pilot. For each checklist match, both the value and status must agree with the recorded expectation. Checkbox lists are compared without regard to order. Rows are counted by item ID, so mirrored PV and heat-pump rows can share the same observation. Outcomes within a panel can use overlapping cases. [Chart](../README.md#validation) · [Case runner](../eval/run_cases.py) · [Checklist scorer](../eval/score.py)

| Agent | Sample | Outcome and check |
| --- | --- | --- |
| [Photo sorter](agents/PHOTO_SORTER.md) | Offline cases 03, 09, 13 | **3 / 3** expected heating photos attached. A supplementary check uses the tank-and-boiler, wall-hung boiler, and indoor heat pump photos identified in the case inputs and stories. Each expected file must appear in the filled **Current heating system** slot with a photo reference. Additional attachments were left unscored. The hot-water value and status matched in **2 / 3** cases. |
| [Electrical](agents/ELECTRICAL.md) | Offline cases 02, 04, 07, 10–12 | **23 / 23** expected electrical rows matched, including missing or unreadable entries and meter-photo slots. Within this set, **6 / 6** meter-number rows from generated cases 10–12 matched their exact serial strings and filled status. The six rows include mirrored checklist entries. |
| [Roof](agents/ROOF.md) | Offline cases 02 and 08 | **2 / 2** expected tile and solar-thermal answers matched in case 08 and carried photo evidence. **3 / 3** expected roof flag fragments appeared in photo-backed flags. Those fragments were `asbestos` in case 02 and `poor` and `quality` in case 08. |
| [Site and Maps](agents/SITE_GEO.md) | Live pilot on 12 public properties | **8 / 12** Solar roof centres fell within the site's reference radius. **3 / 4** documented PV positives received the correct checklist fill. **0 / 4** sites with an out-of-radius Solar centre withheld every roof autofill. The last endpoint checks whether uncertain roof selection reached the checklist. |
| [Voice](agents/VOICE.md) | Offline case 03 | **10 / 10** voice-scoped rows matched, including eight filled answers and two missing date-of-birth rows. **8 / 8** fills had a nonempty quote and valid transcript segment index. **5 / 8** quotes appeared as contiguous text in the cited segment after lowercasing and normalizing punctuation and whitespace. Runtime verification also accepts cross-segment quotes and some near matches. |

Case 03's hot-water answer is counted in the photo sorter panel as a shared pipeline result. It returned an empty value with `conflict` status and photo and transcript evidence. Case 09 had both evidence types and the expected new-tank warning, but it also returned a conflict where the fixture expected an instantaneous-heater fill. The API review regression checks a separate scenario where replacing a glared photo clears the retake and a consultant's meter-number correction survives another ingest. [Case 03](../eval/cases/case_03_hot_water_conflict/) · [Case 09](../eval/cases/case_09_hot_water_no_tank/) · [Review regression](../tests/test_api.py#L22) · [Quote verifier](../copilot/agents/voice/agent.py#L66)

Offline extraction uses golden inputs or cached facts where available. These charts report the observed outcomes on small, scoped samples. Live agent accuracy across a new visit set, time saved per visit, and avoided return visits remain unmeasured in this baseline. [Generated photo protocol](../eval/synthetic/README.md) · [Field case protocols](TESTING.md#field-cases-to-collect-next)

## LLM benchmarks

### Electrical vision

The December 11 development run compared four models on the same 23 photos, including 16 electrical photos. The scorer compares applicable fields with hand labels. The critical subset includes board material, fuse type, free meter space, main fuse rating, meter reading, closed cover, and photo type. Estimated cost uses token counts and the prices recorded by the benchmark. [Archived benchmark table](https://github.com/Stefanos0710/makeitexist-reonic/blob/790b1f648fe535beddef4e0f82946b8cb35aa937/README.md#electrical-agent-donghyun) · [Metric definitions](../eval/vision_metrics.py) · [Runner](../eval/compare_models.py)

<picture>
  <source media="(max-width: 600px)" srcset="media/llm-electrical-mobile.svg">
  <img src="media/llm-electrical.svg" alt="Scatter plot on the same 23 photos. Critical-field agreement and estimated dollars per 100 photos are Luna 88 percent and 0.05, Terra 88 percent and 0.45, Sol 90 percent and 0.90, and Astra 93 percent and 3.44.">
</picture>

*Figure 1. Each point is a model on the same development set. Cost is shown on a logarithmic axis. The gold point marks `gpt-6.2-sol`, the default electrical vision model.*

| Model | Critical fields | Evidence box hits | Checklist values / statuses | Median API time | Est. USD / 100 photos |
| --- | ---: | ---: | ---: | ---: | ---: |
| `gpt-6-luna` | 88% | 86% | 92% / 92% | 5.1 s | $0.05 |
| `gpt-6.1-terra` | 88% | 84% | 92% / 92% | 5.8 s | $0.45 |
| `gpt-6.2-sol` | 90% | 86% | 100% / 100% | 6.1 s | $0.90 |
| `gpt-6.2-astra` | 93% | 88% | 100% / 100% | 7.5 s | $3.44 |

A box hit requires overlap of at least 0.30 intersection over union with the best same-label prediction for a reference box. The checklist scores replay each model's observations through the electrical rules and average over case scores. Sol and Astra both reached 100% for checked values and statuses in this run. Sol's estimated cost was $0.90 versus $3.44 per 100 photos. These figures come from the archived aggregate development results. Raw observation and timing logs for that run are unavailable in the checkout. [Electrical guide](agents/ELECTRICAL.md) · [Current model default](../copilot/tracing.py)

### Rooftop PV from aerial imagery

The December 12 development run evaluated four models on the same 20 labelled roof images. Each model had two reads per image. The aerial path keeps an agreed field at the lower confidence and leaves a disagreement open. Here an abstention is an image without a definite PV classification. [Benchmark notes](MAPS_DEMO_GUIDE.md#aerial-model-comparison) · [Aerial agreement logic](../maps_agent/vision.py)

<picture>
  <source media="(max-width: 600px)" srcset="media/llm-aerial-mobile.svg">
  <img src="media/llm-aerial.svg" alt="Stacked counts for 20 aerial images per model. Luna was correct on 16, incorrect on 3, and abstained on 1. GPT-4.1 mini and Sol were correct on 18 and abstained on 2. Terra was correct on all 20.">
</picture>

*Figure 2. Correct classifications, incorrect classifications, and abstentions have the same denominator of 20 images for each model.*

| Model | Correct | Incorrect | Abstained | Coverage | Est. cost / address |
| --- | ---: | ---: | ---: | ---: | ---: |
| `gpt-6-luna` | 16 | 3 | 1 | 19 / 20 | $0.0006 |
| `gpt-4.1-mini` | 18 | 0 | 2 | 18 / 20 | $0.0009 |
| `gpt-6.1-terra` | 20 | 0 | 0 | 20 / 20 | $0.0033 |
| `gpt-6.2-sol` | 18 | 0 | 2 | 18 / 20 | $0.0050 |

Coverage counts correct and incorrect answers together. On this sample, Terra made a correct classification on all 20 images at an estimated $0.0033 per address. The dataset contains no labelled solar-thermal positives, so a thermal sensitivity estimate needs another sample. The public-site pilot below evaluates the full address-to-dossier flow, including roof selection. [Maps agent](agents/SITE_GEO.md) · [Next field cases](TESTING.md#field-cases-to-collect-next)

## Offline checklist regression

**Design.** The integrated pipeline processed ten visit cases with prewritten expectations. Offline extraction can use golden observations or cached transcript facts. Cases 10–13 use generated photos with checked labels. A case matches fully when each listed value and status matches and each expected flag text fragment is present. [Case runner](../eval/run_cases.py) · [Scorer](../eval/score.py) · [Generated photo set](../eval/synthetic/README.md)

| Endpoint | Unit | Matched / evaluated |
| --- | --- | ---: |
| All recorded expectations matched | Visit case | **9 / 10** |
| Expected value matched | Checklist item | 37 / 38 |
| Expected status matched | Checklist item | 37 / 38 |
| Expected flag text found | Flag text fragment | 23 / 23 |

Case 09 accounts for both item-level mismatches. Its expected result is a filled instantaneous-heater answer. The saved pipeline output returned a conflict with photo and transcript evidence and retained the expected tank warning. The fixture can be checked against the actual hot-water supply before changing the expected answer. Flag-text recall leaves extra flags unscored. Multiple checklist items can share the same evidence. [Case 09](../eval/cases/case_09_hot_water_no_tank/) · [Recorded baseline](../eval/MAPS_VALIDATION.md#offline-results)

## Live Maps pilot

**Design.** The fixed sample contains 12 public properties and three incomplete or invalid address controls. The same dossier supplies the provider observations and the resulting checklist. Address matching requires a precise geocode, matching street, house number, postcode, and state, and no provider partial match. The roof screen compares the distance from the Solar roof centre to an independent reference point with the radius specified for that site. [Case manifest](../eval/maps_cases.json) · [Analysis code](../eval/run_maps.py)

### Address match and roof selection

| Address result | Roof within radius | Roof outside radius | Total |
| --- | ---: | ---: | ---: |
| Precise components matched | 8 | 3 | 11 |
| Coarse geocode | 0 | 1 | 1 |
| **Total** | **8** | **4** | **12** |

Three of the eleven precise address matches selected a roof outside its reference radius. All four sites outside the radius received at least one roof autofill. [Recorded pilot](../eval/MAPS_VALIDATION.md#live-results)

<picture>
  <source media="(max-width: 600px)" srcset="media/maps-roof-screen-mobile.svg">
  <img src="media/maps-roof-screen.svg" alt="Dot plot of the normalized Solar roof-centre distance for 12 public sites. Eight sites fall at or below 1 and four exceed 1.">
</picture>

*Figure 3. Each mark is one public site. Distance is divided by that site's reference radius, so the dashed line at 1 marks the pass criterion for every case. Circles are within the radius and squares are outside.*

<details>
<summary>Site-level measurements</summary>

| Site | Distance (m) | Screen radius (m) | Distance / radius |
| --- | ---: | ---: | ---: |
| Reichstag | 0.9 | 55 | 0.016 |
| BMW Welt | 2.6 | 75 | 0.035 |
| Schafhof | 1.1 | 28 | 0.039 |
| Zusmarshausen Town Hall | 2.2 | 22 | 0.100 |
| Pilatushaus | 2.8 | 17 | 0.165 |
| Münter-Haus | 2.0 | 10 | 0.200 |
| Lenbachhaus | 10.7 | 35 | 0.306 |
| Freiburg City Hall | 19.4 | 45 | 0.431 |
| BMW Museum | 54.0 | 30 | 1.800 |
| Jexhof | 37.9 | 12 | 3.158 |
| BMW Tower | 124.3 | 22 | 5.650 |
| Allianz Arena | 757.5 | 132 | 5.739 |

Ratios use the distances written by the pilot runner. The roof centre comes from the Solar response, with the roof-box centre used as a fallback. [Reference radii](../eval/maps_cases.json) · [Distance computation](../eval/run_maps.py)

</details>

### Other measured endpoints

| Endpoint | Evaluated sample | Observed outcomes |
| --- | --- | --- |
| Existing rooftop PV | 4 documented positive sites | 3 correct autofills and 1 review. On the same sites, the Solar detector alone had 3 correct positives and 1 incorrect negative. |
| Heritage status | 7 documented positive sites | 5 correct autofills, 1 incorrect negative, and 1 missing answer. |
| Incomplete or invalid address | 3 controls | 2 coarse pins without autofill and 1 city-only input with an autofill. |
| Request duration | 15 sequential requests | Median 20.05 s. Nearest-rank 95th percentile 39.14 s, also the sample maximum. |

The location screen uses a map reference and radius as a proxy for roof identity. Two neighbouring roofs can fall inside the same radius. The sites were selected purposively, and the PV and heritage labels above are positives. These counts describe this sample. Estimating false-positive rates or generalization to occupied houses would require a separate sample with independently verified negatives. [Sample and coverage limits](../eval/MAPS_VALIDATION.md#what-this-does-not-prove)

## Evidence by agent

| Agent | Existing evaluation | Measure in the next field run |
| --- | --- | --- |
| [Photo sorter](agents/PHOTO_SORTER.md) | Category, slot, and hot-water regression fixtures. The generated dataset has an opt-in live scorer. | Correct category and slot per photo, plus missed and unnecessary retakes. |
| [Electrical](agents/ELECTRICAL.md) | Labelled vision benchmark and generated checklist cases, including a visible serial with an obstructed display. | Exact serial and register match. Count unreadable displays with a proposed reading separately. |
| [Roof](agents/ROOF.md) | Integrated API regression with injected observations. Live stress tests exercise the standalone roof prototype. | Field-level agreement with labelled photos in the integrated app, plus retake outcomes. |
| [Site and Maps](agents/SITE_GEO.md) | Live public-site pilot and mocked provider regressions. | Independently verified roof identity, then roof-field outcomes by site type and whether the result went to review. |
| [Voice](agents/VOICE.md) | Quote and decision regressions, transcript evaluation, and simulated or scripted-audio follow-up. | Correct output value, source quote and segment, and import completion on a phone. |

[Field case protocols](TESTING.md#field-cases-to-collect-next) · [Specialist evaluation commands](TESTING.md#provider-and-model-evaluations)
