# Maps agent: pre-visit house dossier

2026-12-11 · Stefanos Koufogazos Loukianov

## Summary

The maximal buildable Maps agent is a **pre-visit house dossier**: type an address, get roof segments (area, pitch, azimuth), a panel layout and kWp/yield estimate, existing PV detection, building age band, grid operator, current feed-in tariff and subsidy hints, plus a pre-visit shot list for the installer. All of it is reachable in Germany with one Google Solar API call plus free German open data.

Three findings change the plan:

- **Google Solar API is the core and covers Germany at HIGH quality** (0.1 m/px aerial, refreshed 2026). It costs $10 per 1,000 Building Insights calls after 10,000 free per month, so a hackathon costs nothing. Since May 2026 it also detects **existing solar arrays**, and since October 2026 returns their polygons.
- **A new Google project billed in Germany falls under the EEA terms**: Static Maps and Map Tiles API return **no satellite imagery**. The overlay must use the Maps JavaScript API satellite layer, the Solar Data Layers RGB GeoTIFF, or the free Bavarian 20 cm orthophoto WMS.
- **The feed-in tariff is about to change.** Until 31 Dec 2026 a new system up to 10 kWp gets 7.70 ct/kWh (surplus feed-in). A draft EEG reform for 2027 removes the fixed tariff for new systems; it is not law yet. The subsidy module must show the date its rules apply to.

**Must-have** (Day 1 to 2): geocode, Solar building insights, roof segments to checklist items, PVGIS yield cross-check, feed-in and KfW lookup table, cache for 3 demo addresses, cross-check vs photo agent. **Stretch** (Day 3): LoD2 3D roof, MaStR grid operator by postcode, Zensus building age band, satellite overlay with panel layout, shot list generator.

Everything below marks each claim as **verified** (page opened, linked in Sources), **inferred** (my reasoning, not checked), or **untested** (documented but not called from code here, because this sandbox cannot reach those hosts).

## APIs and datasets for Germany

Sorted by how much each source is worth to the agent. Prices are Google list prices in USD per 1,000 calls; free caps reset monthly.

| Source | What it gives the dossier | Germany coverage | Auth, quota, cost | Verdict | Status |
|---|---|---|---|---|---|
| [Google Solar API, Building Insights](https://developers.google.com/maps/documentation/solar/coverage) | Roof segments with area, pitch, azimuth; whole-roof area; max panel count; panel layouts with kWh/yr; imagery date and quality; building bounding box | HIGH quality (0.1 m/px) in Germany, refreshed 2026 ([release notes](https://developers.google.com/maps/documentation/solar/release-notes)) | API key + billing. 10,000 free, then $10 ([pricing](https://developers.google.com/maps/billing-and-pricing/pricing)); 600 QPM | **Core, must-have** | Verified (docs) |
| Solar API, detected arrays (`additionalInsights=DETECTED_ARRAYS`) | Whether the roof already has PV, with array polygons since Oct 2026 | Separate coverage map; Germany not confirmed | Same call | **Must-have flag**: existing PV changes the whole visit | Verified (docs); DE coverage unknown |
| [Google Solar API, Data Layers](https://developers.google.com/maps/documentation/solar/usage-and-billing) | GeoTIFFs: RGB aerial, roof mask, DSM, annual and monthly flux | Same as above | 1,000 free, then $75 | **Stretch**, the cleanest satellite overlay base in the EEA | Verified (docs) |
| Google Geocoding | Address to lat/lng + place_id | Full | 10,000 free, then $5. Covered by the no-cost Maps Demo Key | **Must-have** | Verified (pricing page) |
| Maps JavaScript API satellite map | Interactive satellite base for the roof overlay | Full | 10,000 free loads, then $7 | **Must-have for the overlay** | Verified (EEA FAQ lists it as the alternative) |
| [Maps Static API satellite](https://developers.google.com/maps/comms/eea/maps-static) / [Map Tiles satellite and 3D](https://developers.google.com/maps/comms/eea/map-tiles) | Satellite PNG / tiles | **Not available** to new projects billed in the EEA (since 8 Jul 2025) | n/a | **Avoid** unless a teammate has a non-EEA billing account | Verified |
| [Street View Static](https://developers.google.com/maps/comms/eea/street-view-static) | Facade photo, eave height, meter-box side | Good in cities | 10,000 free, then $7; metadata free. EEA: may not be shown with any map | **Stretch**, show in a separate panel, never on the map | Verified (terms) |
| [PVGIS 5.3 API](https://joint-research-centre.ec.europa.eu/photovoltaic-geographical-information-system-pvgis/getting-started-pvgis/api-non-interactive-service_en) (EU JRC) | Yearly/monthly kWh for a given kWp, tilt, azimuth; horizon shading | Europe, SARAH3 | No key, free, 30 calls/s per IP, GET only, no browser AJAX (call from backend) | **Must-have** independent yield check against Google | Verified (docs), untested |
| [LoD2 3D building models](https://deukos.de/blog/lod2-gebaeudemodelle-deutschland) | Official roof shape, ridge and eave heights (20 to 30 cm accuracy in Bavaria), footprint | All 16 states, free, commercial use OK. Bavaria: [CC BY 4.0](https://geodaten.bayern.de/odd/m/3/pdf/hinweise_daten_lod2_download.pdf); NRW has an [OGC API with 3D Tiles](https://www.bezreg-koeln.nrw.de/geobasis-nrw/produkte-und-dienste/3d-gebaeudemodelle) | No key. CityGML tiles 1 to 2 km | **Stretch**: second roof source for cross-checks and the 3D view (pairs with Benno) | Verified |
| [Bavaria DOP20 orthophoto WMS](https://geodatenonline.bayern.de/geodatenonline/seiten/wms_dop20cm) | 20 cm aerial photo, any bbox up to 6,000 px, capture date via GetFeatureInfo | Bavaria only (other states have similar DOP services) | No auth, CC BY 4.0 | **Must-have fallback overlay** for Munich demo addresses | Verified (docs), untested |
| [Marktstammdatenregister](https://open-mastr.readthedocs.io/en/latest/dataset/) (BNetzA) | Registered PV, batteries, heat-pump-adjacent units; grid operator per unit | Full. Units under 30 kW are public only to postcode/municipality | Bulk XML download or SOAP API; open data DL-DE-BY-2.0; Python `open-mastr` | **Stretch**: grid operator by postcode, local PV density. Cannot confirm PV at one house | Verified |
| Grid operator by postcode | Which DSO to register with | [Derivable from MaStR](https://ema-energiewelt.de/netzbetreiber): 95.3% of municipalities map to one DSO | Precompute a postcode table offline | **Stretch**, cheap once the table exists | Verified (third-party method) |
| [Zensus 2022 grid](https://ftp.fau.de/cran/web/packages/z22/refman/z22.html) | Building construction-year band and heating type per 100 m cell | Full | Free download (R package `z22` or zensus2022.de) | **Stretch**: building age prior, asbestos and old-wiring risk heuristic | Verified (dataset exists); feature names untested |
| OSM Nominatim / Overpass | Free geocoding fallback; building outlines, `roof:shape`, `building:levels` where mapped | Good footprints; roof tags sparse | No key; Nominatim max 1 req/s, no bulk use | **Fallback only** | From memory, not re-verified |
| [EEG feed-in tariff](https://ema-energiewelt.de/wissen/pv-einspeiseverguetung-sinkt-1-august-2026-stichtag) | ct/kWh by size band | National | Static table, update each 1 Feb / 1 Aug | **Must-have** as a dated lookup table | Verified (secondary source citing BNetzA) |
| [KfW 270](https://ema-energiewelt.de/wissen/kfw-270-erneuerbare-energien-kredit-foerderung-2026) | Low-interest loan for PV + battery, from 6.01% eff. (7 Dec 2026) | National | Static table | **Must-have** as a hint, not a calculation | Verified (secondary) |
| [KfW 458 heat pump grant](https://www.adac.de/rund-ums-haus/energie/spartipps/foerderung-heizung/) | 30% base up to 80%, max eligible cost EUR 28,000 since 21 Jul 2026 | National | Static table | **Must-have hint** when a heat pump is in scope | Verified (secondary) |
| [Munich FKG](https://stadt.muenchen.de/infos/foerderpause) | City grants (PV advice, heating, building envelope) | Munich | Paused since 10 Nov 2026; FKG 27 expected 4 Jan 2027, pending council vote 16 Dec 2026 | Show as "paused, check after 16 Dec" | Verified |

Not worth the time this weekend: Places API (no roof value, and EEA terms forbid showing its content on a map), Aerial View and Photorealistic 3D Tiles (blocked in EEA), commercial solar cadastres.

**Terms that shape the build** ([Solar policies](https://developers.google.com/maps/documentation/solar/policies), [EEA service terms](https://cloud.google.com/terms/maps-platform/eea/maps-service-terms)): Solar data may be cached **up to 30 days** (fine for the demo cache), and kept longer once it is part of a proposal. Solar use is limited to energy-system feasibility, design and proposals, which is exactly this use. Show "Source: Includes solar data from Google" next to it. Do not trace or digitize features from Google imagery; build geometry from the API's own segments or from LoD2.

## Architecture and output contract

The agent is one endpoint, `POST /maps/dossier {address}`, that runs deterministic fetchers in parallel, then one small LLM step that only writes notes and the shot list. Numbers never come from the LLM.

**Modules** (Python, one file each, each with a fixture-backed mock):

1. `geocode` – address to lat/lng, place_id, postcode, Bundesland. Google Geocoding; Nominatim fallback.
1. `solar` – Building Insights at `requiredQuality=HIGH`, falling back to MEDIUM; with `DETECTED_ARRAYS`. Returns raw JSON plus a normalized `Roof` object (segments, total area, max panels, imagery date and quality).
1. `yield` – PVGIS PVcalc per roof segment (tilt = segment pitch, aspect = azimuth minus 180, since PVGIS uses 0 = south), summed for the proposed layout.
1. `sizing` – picks a layout from Google's `solarPanelConfigs` (e.g. the largest layout under 10 kWp and one "max roof" layout), computes kWp, kWh/yr, specific yield.
1. `incentives` – reads `incentives_DE.yaml` (EEG bands with valid-from/valid-to, KfW 270, KfW 458, city programs by municipality code). Pure lookup, returns rules plus `valid_on` date.
1. `context` (stretch) – postcode to grid operator (precomputed MaStR table), Zensus 100 m cell to construction-year band and heating mix, LoD2 roof for the building.
1. `imagery` – overlay assets: Solar Data Layers RGB + mask, or Bavarian DOP20 bbox PNG; roof segment polygons in GeoJSON.
1. `assemble` – maps everything to checklist items (table below), sets status and confidence, adds evidence refs, and lets the LLM write the `note` text and the shot list from the structured facts.
1. `crosscheck` – called by the orchestrator when the photo agent's answers arrive (next section).

**Data flow**: address → `geocode` → (`solar`, `context`, `imagery` in parallel) → `sizing` → `yield` → `incentives` → `assemble` → list of contract items + `dossier.json` (full raw data for the UI).

**Contract mapping.** Item ids below are placeholders: replace them with the ids in Reonic's example checklist JSON on Day 1.

| item_id (placeholder) | value | source | default status | confidence rule |
|---|---|---|---|---|
| `roof.usable_area_m2` | sum of segment areas facing E through S to W, pitch 0 to 60° | Solar segments | filled | 0.85 at HIGH quality, 0.6 at MEDIUM |
| `roof.segments` | list of {area, pitch, azimuth} | Solar | filled | same |
| `roof.pitch_deg` | pitch of the largest south-ish segment | Solar, LoD2 | filled | lower if LoD2 differs by more than 7° |
| `roof.orientation` | compass label of the main segment | Solar | filled | same |
| `roof.shape` | gable, hip, flat... | LoD2 roof type | filled / missing | 0.8 from LoD2, missing otherwise |
| `building.footprint_m2` | footprint area | Solar bbox / LoD2 | filled | 0.8 |
| `building.height_m`, `storeys` | ridge height, eave height | LoD2 | filled (stretch) | 0.8 |
| `building.year_band` | e.g. "1949 to 1978" | Zensus 100 m cell majority | **needs_human** | capped at 0.5, it is a neighbourhood prior |
| `pv.existing` | yes / no / unknown | Detected arrays | filled or needs_human | photo agent must confirm |
| `pv.proposed_kwp`, `pv.yield_kwh_yr` | e.g. 9.6 kWp, 9,100 kWh | Solar configs + PVGIS | filled (estimate) | conflict if sources differ by more than 15% |
| `site.shading` | low / medium / high | Solar sunshine quantiles vs max | filled | 0.6 |
| `grid.operator` | DSO name | MaStR postcode table | filled | 0.9 if the municipality is unambiguous |
| `subsidy.*` | applicable programs with `valid_on` | incentives table | filled | 1.0 for the rule, never a promise of payout |

Every item carries `evidence: [{type: "maps", ref: "solar:buildingInsights#roofSegmentStats[2]"}]` style refs that point into `dossier.json`, so the UI can open the exact source on click. The agent never writes the checklist; it returns items, and the orchestrator merges.

## Cross-check vs the photo agent, and checklist pre-fill

The Maps agent fills items **before** the visit at moderate confidence; photo and transcript evidence from the visit either confirms them (status stays filled, confidence goes up) or contradicts them (status becomes conflict, both values kept). It never overwrites a human or on-site answer.

**Tolerances** (starting values, inferred from typical data accuracy; tune on the eval set):

| Field | Maps value | Photo / transcript value | Agree if | Else |
|---|---|---|---|---|
| Roof pitch | Solar segment pitch (LoD2 as tiebreak) | Photo agent angle estimate | within 7° | conflict, show both photos and the roof cross-section |
| Usable roof area | Solar segment area | Photo / installer measurement | within 15% | conflict; if the photo value is smaller, ask about dormers, windows, chimneys |
| Orientation | segment azimuth | compass from photo EXIF or transcript ("faces south") | within 30° | conflict |
| Roof shape | LoD2 roof type | photo agent classification | same class | conflict |
| Existing PV | detected arrays | photo / customer says | equal | conflict, high priority |
| Building age | Zensus band | customer statement | statement inside band | flag only as info: the customer wins, Zensus is a prior |
| Storeys / height | LoD2 eave height / 2.8 m | photo count | within 1 storey | conflict (affects scaffolding cost) |
| Imagery age | `imageryDate` | visit date | under 3 years | add a flag "aerial imagery from YYYY, check for changes" |

**Rules that keep it honest:**

- If Solar returns 404 or only BASE quality, the agent returns roof items as **missing** with a note, not as guesses.
- If two map sources disagree with each other (Solar vs LoD2 pitch by more than 7°), the item goes out as **needs_human** before the visit, and its question is added to the shot list.
- Confidence is capped at 0.85 for anything from aerial data; only on-site evidence can push an item higher.
- Every subsidy item states its `valid_on` date and the rule's source, and is phrased as "likely eligible, check" rather than an amount promised.

**Pre-fill flow:** the orchestrator calls the Maps agent as soon as an address exists (before the visit). The UI shows the checklist with Maps items pre-filled in a distinct "from map" colour, the open items, and the shot list. During or after the visit, the orchestrator calls `crosscheck(maps_items, photo_items)` and merges the result.

## Caching, offline fallback and demo addresses

The demo must work with Wi-Fi off. Every fetcher goes through one `cached_fetch(source, key, fn)` helper:

- **Key** = source + normalized request (e.g. `solar:48.1371,11.5754:HIGH`), stored as JSON in `cache/<source>/<hash>.json` with `fetched_at`.
- **Modes** via env var `MAPS_MODE`: `live` (call, then write cache), `cache_first` (default for the demo), `offline` (cache only; a miss returns status missing with note "offline").
- **TTL** 30 days for Google Solar content, which is the limit in Google's terms; no TTL for open data (PVGIS, LoD2, MaStR, Zensus, DOP).
- **Pre-warm script** `scripts/prewarm.py` runs all modules for the demo addresses on Day 2 evening and commits the open-data cache. Keep Google cache files out of the public repo (terms) and copy them onto the demo laptop instead.
- **Precomputed tables** shipped in the repo: `incentives_DE.yaml`, `plz_to_dso.csv` (from MaStR bulk), Zensus cells clipped to the demo area, LoD2 tiles for the demo buildings.

**Demo addresses.** Use 3 public, non-private buildings so no real person's home or data is shown: for example a parish hall with a gable roof, a school with a large flat roof, and a building with visible existing PV (to show detection). Pick them in Bavaria so DOP20 and Bavarian LoD2 both work, and check on the Solar coverage map that each returns HIGH quality. One deliberately "bad" address (no coverage, or a rural farm at MEDIUM) shows the agent flagging missing data instead of guessing. If a teammate offers their own home, get their consent and keep it out of the repo.

## Implementation plan, Friday evening to Sunday

The gate is Saturday 14:00: by then `POST /maps/dossier` must return contract items for 3 cached addresses and be wired into the orchestrator. Stretch work starts only after that.

| When | Must-have | Stretch (only if on track) | Done when |
|---|---|---|---|
| Fri evening | Google Cloud project + key with Solar, Geocoding, Maps JS enabled; daily quota caps set. Read Reonic's checklist JSON and map item ids. Write `cached_fetch`, `geocode`, `solar` with a saved raw response as fixture | Download MaStR bulk and start the postcode-to-DSO table (runs long) | One real Building Insights JSON saved for a demo address; contract item stubs agreed with the orchestrator owner |
| Sat morning | `sizing`, `yield` (PVGIS), `incentives_DE.yaml`, `assemble` with status and confidence rules; mock endpoint for teammates | Zensus year-band lookup | Endpoint returns valid contract items for 3 addresses from cache |
| **Sat 14:00 gate** | Integrated with orchestrator; evidence refs open in the UI |  | Orchestrator shows Maps items pre-filled |
| Sat afternoon | `crosscheck` with tolerance table + unit tests; overlay: Maps JS satellite with roof segment polygons coloured by sunshine, panel layout rectangles | LoD2 parse for demo buildings (pitch, shape, eave height) as second source; DOP20 fallback image | Cross-check produces a conflict on the trap test case |
| Sat evening | Shot-list generator (LLM over structured facts); pre-warm cache; offline mode test with Wi-Fi off | Detected-arrays badge; Street View panel; 3D roof with Benno | Full demo runs offline end to end |
| Sun morning | Freeze. Eval numbers for the pitch (Aditya). Rehearse the 60-second Maps part |  | Demo recorded as backup video |

**Owner interfaces:**

- **Benno (roof photos, 3D roof)**: agree on one `Roof` schema (segments with pitch, azimuth, area, polygon). The Maps agent supplies the prior; his agent supplies the on-site estimate; `crosscheck` compares them.
- **Donghyun (electrical rules)**: pass `grid.operator` and `pv.proposed_kwp`, which his rules need (e.g. registration thresholds).
- **Harismitha (voice)**: transcript facts like "house built in 1972" or "roof faces south" feed `crosscheck`.
- **Aditya (eval, tracing)**: each fetcher is a Langfuse span with source, cache hit, latency and cost.

## Tests and eval

Judges score testing, so the Maps agent ships three layers of tests, all runnable offline from fixtures:

1. **Unit tests** (pytest): azimuth to PVGIS aspect conversion (south 180° becomes 0), compass labels, usable-area filter, kWp from panel count, EEG band lookup by date (31 Jul vs 1 Aug 2026; 31 Dec 2026 vs 1 Jan 2027), confidence caps.
1. **Contract tests**: every item validates against the shared JSON schema; every item has at least one evidence ref that resolves inside `dossier.json`; no item is `filled` without a value.
1. **Trap scenarios** for the eval scoreboard, each a fixture pair (maps + photo/transcript):
    - Photo pitch 45° vs Solar 30° → conflict.
    - Customer says "no solar yet" but detected arrays found → conflict, high priority.
    - Solar 404 → roof items missing, not invented.
    - Imagery from 2019 → stale-imagery flag.
    - Address in Munich during the FKG pause → subsidy item says paused.
    - Google and PVGIS yields 20% apart → yield item needs_human.

Reported metrics: share of items correctly filled, share of traps caught, invented values (target 0), and median latency cold vs cached. Inferred target: under 3 s cached, under 10 s live.

## Demo moments

The Maps part of the demo takes about 60 seconds and lands four moments:

1. **"Before anyone drives out"**: type the address, and within seconds the satellite view shows each roof face coloured by sunshine with a panel layout on top, plus "9.6 kWp, about 9,100 kWh a year" (example numbers; use the real ones from the cache).
1. **Instant economics preview**: feed-in rate valid today, KfW 270 hint, heat-pump grant hint if relevant, and a visible note "rules change 1 Jan 2027 (draft EEG), check before signing". Honest dates impress more than big numbers.
1. **Pre-visit shot list**: "Photograph the north-east roof face: aerial data shows a dormer. Check the meter cabinet: grid operator is SWM Infrastruktur (from the postcode table). Ask the year of construction: neighbourhood suggests 1949 to 1978, asbestos-era roof tiles possible."
1. **The catch**: after the visit, the photo agent says pitch 45°, Maps says 30°. The item turns red as a conflict with both evidence sources one click away, instead of silently picking one. This is the "flag, don't invent" moment and links straight to the eval scoreboard.

## Risks, open questions, sources

**Risks and fallbacks**

- **EEA billing blocks satellite tiles and static satellite images.** Fallback: Maps JS satellite, Solar Data Layers RGB, or Bavarian DOP20. Test on Friday which one renders.
- **Google billing setup takes time** (card, verification). Fallback: one teammate's existing project, or run Solar fully from fixtures captured once.
- **PVGIS blocks browser calls** (no CORS). Always call it from the backend.
- **Detected-arrays coverage in Germany is not confirmed.** Treat a negative result as "unknown", not "no PV".
- **Subsidy rules move fast**: EEG reform for 2027 is a draft, Munich FKG is paused, KfW 458 cuts step every 6 months. Every rule in the YAML carries `valid_from`, `valid_to` and a source URL.
- **Zensus is a neighbourhood statistic**, not the house. Never fill year of construction from it; use it only for the shot-list question and a risk hint.

**Open questions for the team**

- Which item ids in Reonic's checklist JSON does the Maps agent own?
- Whose Google billing account do we use, and is it EEA-billed?
- Which 3 public demo addresses? (check HIGH coverage first)
- Does Benno's roof schema match the `Roof` object here?

**Sources** (opened 11 Dec 2026)

- Google: [Solar coverage](https://developers.google.com/maps/documentation/solar/coverage), [Solar release notes](https://developers.google.com/maps/documentation/solar/release-notes), [Solar usage and billing](https://developers.google.com/maps/documentation/solar/usage-and-billing), [Solar policies](https://developers.google.com/maps/documentation/solar/policies), [pricing list](https://developers.google.com/maps/billing-and-pricing/pricing), [EEA FAQ](https://developers.google.com/maps/comms/eea/faq), [EEA Solar](https://developers.google.com/maps/comms/eea/solar), [EEA Maps Static](https://developers.google.com/maps/comms/eea/maps-static), [EEA Map Tiles](https://developers.google.com/maps/comms/eea/map-tiles), [EEA Street View Static](https://developers.google.com/maps/comms/eea/street-view-static), [EEA Geocoding](https://developers.google.com/maps/comms/eea/geocoding), [EEA Service Specific Terms](https://cloud.google.com/terms/maps-platform/eea/maps-service-terms)
- Open data: [PVGIS API](https://joint-research-centre.ec.europa.eu/photovoltaic-geographical-information-system-pvgis/getting-started-pvgis/api-non-interactive-service_en), [Bavaria LoD2 notes](https://geodaten.bayern.de/odd/m/3/pdf/hinweise_daten_lod2_download.pdf), [LoD2 in all 16 states](https://deukos.de/blog/lod2-gebaeudemodelle-deutschland), [NRW 3D building models](https://www.bezreg-koeln.nrw.de/geobasis-nrw/produkte-und-dienste/3d-gebaeudemodelle), [Bavaria DOP20 WMS](https://geodatenonline.bayern.de/geodatenonline/seiten/wms_dop20cm), [open-mastr dataset](https://open-mastr.readthedocs.io/en/latest/dataset/), [grid operator from MaStR](https://ema-energiewelt.de/netzbetreiber), [Zensus grid package z22](https://ftp.fau.de/cran/web/packages/z22/refman/z22.html)
- Incentives: [EEG rates from 1 Aug 2026](https://ema-energiewelt.de/wissen/pv-einspeiseverguetung-sinkt-1-august-2026-stichtag), [EEG 2027 draft](https://www.infranken.de/ratgeber/karriere-geld/aus-fuer-einspeiseverguetung-pv-anlagen-direktvermarktung-stromfoerderung-eeg-art-6384795), [KfW 270](https://ema-energiewelt.de/wissen/kfw-270-erneuerbare-energien-kredit-foerderung-2026), [KfW heating grant since 21 Jul 2026](https://www.adac.de/rund-ums-haus/energie/spartipps/foerderung-heizung/), [Munich FKG pause](https://stadt.muenchen.de/infos/foerderpause)

Incentive figures come from secondary sources quoting BNetzA and KfW; check the primary pages before showing them to a customer.
