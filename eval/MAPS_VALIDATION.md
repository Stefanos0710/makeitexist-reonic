# Maps agent validation

**Baseline, December 12, 2026 (`e874b48`): useful for pre-visit review, not reliable enough to trust roof autofills without first verifying the building.** All 15 live runs returned, but four of the 12 public sites had roof autofills for Solar results outside the independently chosen target screen. One of three address controls produced a building-specific autofill with no house number or street.

## Live results

| Check | Observed result |
|---|---|
| Is the address specific and consistent with the input? | 11/12 public sites returned a precise result whose street, number, postcode and state matched. The arena returned a coarse result. Matching components is not building verification. |
| Is the Solar roof near the intended building? | 8/12 fell within the target screen. The other four all had at least one roof field autofilled: BMW Tower, BMW Museum, Jexhof farmhouse, Allianz Arena. |
| Does the LoD2 footprint reach the intended target? | 3/4 available results passed the footprint screen; Jexhof did not. Eight of 12 public sites had no footprint result. Missing local tiles and the Bavaria-only provider limit this comparison. |
| Does it recognize existing rooftop PV? | 3/4 documented positives filled `Yes`; the fourth (Freiburg City Hall) stayed in review. On the same four cases the Solar detector alone returned three positives and one incorrect negative. No verified live negatives, so no precision or specificity estimate. |
| Does it recognize listed buildings? | 5/7 documented positives filled `Yes`; Jexhof filled an incorrect `No`; Reichstag stayed missing outside the supported region. Within Bavaria: 5/6 correct positives. Registry comparison checks the lookup and matching logic, not an independent legal assessment. |
| How close are the building measurements? | Two of three scorable LoD2 footprints were within 20% of the OpenStreetMap area. Pilatushaus differed by 24.5%; different building scope may contribute. The tower's height and three other area labels were unscored due to missing or unmatched geometry. |
| Does it avoid guessing on bad input? | Two coarse pins produced no autofill. City-only `Oberammergau` autofilled solar thermal. None of the three controls was rejected; the test did not exercise UI prompts or the address API. |
| Are autofills grounded and marked preliminary? | No final Maps fill lacked an evidence entry, fell below the confidence gate or omitted `ai_estimate`. Evidence presence does not establish that the evidence applies to the right building. |
| How slow is it? | 20.05 s median, 39.14 s p95 (nearest-rank maximum with 15 observations), 5 min 28 s summed across sequential cases. No billing or production latency claims. |

The runner flagged four checklist-level PV negatives for a question that includes balcony solar, and three heat-pump clearance fills based on footprint-to-footprint distance instead of a proposed heat-pump position. These are scope violations, not independently verified factual negatives or measured installation errors.

## Cases for the demo

| Case | What happened |
|---|---|
| Small detached building: Murnau's Münter-Haus | Correct heritage fill; the Solar centre was 2.0 m from the reference; the LoD2 footprint area differed by 8.9%. The rooftop-only PV negative still should not be treated as a balcony-PV answer. |
| Safe review: Freiburg City Hall | Operator-side project documentation confirms PV. The Solar detector alone said `No`, but the combined agent did not autofill the negative. |
| Wrong target: BMW Tower | Precise matching address components, but the Solar centre was 124.3 m from the independently mapped tower; roof pitch, PV and thermal still filled. |
| Wrong target: rural Jexhof | The Solar centre was 37.9 m from the farmhouse reference and the selected LoD2 footprint missed it by 27.6 m. The checklist also marked the listed farmhouse `No`. |
| Coarse pin: Allianz Arena | Solar returned a centre 757.5 m from the arena reference; the checklist still autofilled solar thermal. |

## Offline results

The Maps regression matrix exercises production dossier assembly and checklist conversion with simulated provider data. It covers detached, attached, tall and commercial buildings, nearby farm buildings, missing tiles or imagery, PV/thermal reconciliation, malformed responses, timeouts and bad addresses. It also verifies that a human correction of a Maps roof pitch survives a rerun and that genuinely new photo evidence can reopen the conflict.

Four strict expected failures preserve the baseline bugs for follow-up: a Solar box can retarget LoD2 to the same neighbouring roof; an unrecognizable roof can corroborate `No PV`; a malformed Solar bounding box can abort the dossier; and a low-confidence Solar/LoD2 conflict can disappear in the checklist adapter. A fix must turn the corresponding test into a regular pass.

Full offline pytest: **264 passed, 4 expected failures**. Existing pipeline scorecard: nine of ten cases matched every expectation; `case_09_hot_water_no_tank` did not match the expected hot-water value/status and is unrelated to Maps. No production behaviour was changed by this baseline.

## Reproduce

```powershell
$env:LANGFUSE_PUBLIC_KEY = ''
python -m pytest -q tests/test_maps_validation.py tests/test_dossier.py -rxX

# Optional: bring in the Bavaria LoD2 indexes for this sample before the live run.
$env:BUILDINGS_DIR = 'out/maps_benchmark_lod2/footprints'
$env:LOD3D_DIR = 'out/maps_benchmark_lod2/surfaces'
$sites = Get-Content -Raw -Encoding UTF8 eval/maps_cases.json | ConvertFrom-Json
$points = @($sites | Where-Object { $_.land -eq 'Bayern' } | ForEach-Object { $_.point -join ',' })
python -m maps_agent.import_lod2 @points

# Requires configured Google Maps and OpenAI API keys; this makes billable calls.
python -m eval.run_maps --live
# If interrupted, use the same indexes and model with:
python -m eval.run_maps --live --resume
```

The live run used the configured `gpt-6.1-terra` model, Street View and tracing off, temporary Solar caches, and eight locally imported Bavarian LoD2 tiles. Some tile downloads timed out before the run. The runner scores the dossier and final pipeline on the same result, checkpoints `out/maps_validation.json` after each case, and does not include raw provider payloads, coordinates returned by providers, imagery, or keys in the report. Review [Solar terms and policies](https://developers.google.com/maps/documentation/solar/policies) before broader use.

## What this does not prove

[The fixed case manifest](maps_cases.json) links public addresses, OpenStreetMap reference outlines and documented positives. OSM points and area estimates are approximate and may share upstream survey data with LoD2. The per-site distance screen can expose large misses; passing it does not prove the right roof, particularly on adjacent buildings or a large site. Google Solar [findClosest](https://developers.google.com/maps/documentation/solar/reference/rest/v1/buildingInsights/findClosest) selects the closest known building centroid, not the building designated by a postal address. Neither source agreement nor exact address components replaces a building identity check.

This was a small, non-random public-site pilot: 10 Bavarian sites and two elsewhere. The live set does not validate ordinary occupied houses, row-house suffixes, verified balcony-only PV, rooftop PV negatives, or measured solar-thermal positives. It also does not establish roof pitch, parcel, or real heat-pump clearance accuracy. Next, add consented installer sites sampled across [BBSR settlement classes](https://www.bbsr.bund.de/BBSR/DE/forschung/raumbeobachtung/Raumabgrenzungen/deutschland/kreise/siedlungsstrukturelle-kreistypen/kreistypen.html), with blinded roof/parcel identity, dated site measurements, and thermal and balcony-PV positives. Keep uncertain sites in review until the selected building is verified.
