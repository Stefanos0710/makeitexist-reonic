# makeitexist-reonic

## Maps agent: pre-visit dossier (Site Visit Copilot)

Enter an address, get 16 pre-filled checklist items plus a site plan.
`POST /maps/dossier {"address": "..."}` returns `{stage, mode, address, geo, items[], raw{}, licenses[]}`.
`items` are `ItemAnswer`s (`stage: "pre_visit"`, `agent: "maps"`). The agent never writes into the checklist, it only suggests.
No hit, error or timeout (8 s per module) becomes `missing` with a `note`, never an invented value.

### Start

```bash
pip install -r requirements.txt
cp .env.example .env        # enter keys; MAPS_MOCK=1 = offline demo, MAPS_MOCK=0 = live
uvicorn main:app --reload   # browser: http://127.0.0.1:8000 (enter an address, get the 16 items)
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

### The 16 items

| Item | Id | Module | Kind |
|---|---|---|---|
| Property type | `95a7efc3` | buildings | `filled` for a clear detached house or block, otherwise suggestion |
| More information about the building | `c492d8da` | buildings | measured LoD2 facts, `filled` when the Solar roof confirms the building |
| Distance to neighbouring buildings | `a2aa5384` | buildings | bucket from footprints, `filled` away from bucket edges |
| Can scaffolding be put up? | `bd6aa2b7` | buildings | `Yes` is `filled` for a detached building (eaves at most 12 m, two sides with 4+ m free), otherwise suggestion; never `filled` with `No` |
| Ownership | `f2e029d6` | buildings | guess for a detached single-family house, otherwise `missing` |
| Heat pump location outdoors | `aaa8f15f` | buildings | photo plan: free space per compass side |
| Scaffolding area | `b3d365c5` | buildings | photo plan: sides with room for scaffolding |
| Is the building listed | `e38f2040` | heritage | BLfD WMS, `filled` on an address match or a clean no-hit |
| Roof pitch | `faf31360` | solar | Solar API |
| Photos of the roof surfaces | `1aa2942f` | solar | photo plan from roof segments |
| Desired system size in kWp | `6c27d96c` | solar | upper bound only, the customer's wish decides |
| Existing PV system | `0c08e347` | solar + vision | Solar `DETECTED_ARRAYS` plus aerial-image check |
| How is hot water supplied | `b4da743f` | priors | prior from the census block |
| Meter cabinet replacement | `9e18fc3f` | priors | prior from the construction period |
| Tile type | `d9a11fbf` | vision | suggestion from the aerial image |
| Solar thermal system | `1de0a7b5` | vision | `filled` for a sure "No", suggestion otherwise |

Checked and left out: the other checklist items are customer wishes, photos of the meter or heating system, or meter details that no open source holds.
OpenStreetMap was tested as an extra source (Overpass was unreliable and the house had only `building=yes`) and the Marktstammdatenregister has no coordinates or street for small PV units, so neither is used.

The response of `/maps/dossier` contains exactly these 16 items in this order (plus `title`). By design almost everything is `needs_human`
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


## When an item is `filled` (no human review)

An item is `filled` only when evidence settles it and its option id exists in `checklist_map.json`; everything else stays a suggestion (`needs_human`) or `missing`.

| Item | `filled` when |
|---|---|
| Roof pitch | Solar API imagery quality HIGH |
| Existing PV | Solar API detector and the aerial-image check agree (both "no PV" or detector sees PV) |
| Is the building listed | The monument list has an entry with the same address (Yes), or no hit at the address point and the roof centre (No) |
| Property type | LoD2 says residential, building identity confirmed by the Solar roof, and it is clearly a detached house (at most 2 storeys, at most 300 m²) or a block (4+ storeys) |
| Neighbour distance | Building identity confirmed and the measured distance is at least 0.75 m away from a bucket edge (5/10/20/50 m) |
| Solar thermal | "No" only, from the sharp 10 cm Solar image, two model runs agree with confidence 0.8 or more |

Also `filled`: the building facts (storeys, height, roof form, footprint) and a scaffolding "Yes" under the rules in the table above. Best case on clean detached houses: 8 of 16.

Never `filled` (by design, no open source holds it): desired system size, ownership, hot water, meter cabinet, tile type (the model's guess), and the three photo plans. They stay suggestions for the site visit.


## 3D roof model

The view in the page is built from the **exact LoD2-BY solids**: every roof, wall and ground polygon of the buildings within about 95 m, with real heights, so the roofs are straight
planes with sharp ridges and hips, not a pixel mesh. Roof faces get the Google Solar aerial image as texture (RGB layer, orthorectified, so it lines up with the LoD2 roof),
walls are plain plaster with generic windows, and the sun slider casts real shadows (solar time, no weather). Modes: Realistic, Roof faces (colour by slope direction, pitch labels,
hover tooltip and table row) and Sun yield (kWh per kWp and year of the matching Google Solar segment). Each LoD2 face is matched to a Solar segment by direction, slope and distance;
the table shows both pitches so disagreements are visible. No trees are modelled. LoD2 has no eaves overhang, dormers, chimneys, roof terraces or balconies, so those are added from the measured Solar surface: where it is clearly higher than the LoD2 roof (blocks of at least 1.2 m², flattened to one straight top height) or where the building mask sticks out past the LoD2 roof (balcony slabs and eaves, only within 1.6 m of the building). Obstacles on a roof face (chimneys, rooftop units, dormers) are drawn as straight boxes (an oriented rectangle fitted to the measured footprint; flat top, or a sloped top for dormer-sized blocks of at least 3 m² whose measured top fits a plane within 0.2 m), and only if their outline is compact (jagged shapes are misfits where roof parts meet). They are outlined and coloured orange, a roof opening red, with labels in the Roof faces mode and per face counts, areas and a rough free area (face area minus block footprints) in the table. The Google image and the LoD2 model are not perfectly aligned (up to about 1.3 m), so the viewer first estimates the shift that best matches the LoD2 roofs to the measured building mask (searched within 2 m) and moves the photo, the ground and the measured details into the LoD2 frame. A roof opening is only kept if it is large, compact, has a flat floor and has roof on every side (dips on dark roofs and at the eaves are measurement noise); raised areas over 12 m² are treated as a LoD2 mismatch, not as an obstacle. Recesses (roof terraces, loggias, roof openings: measured surface 0.7 to 5 m below the LoD2 roof) are cut out of the roof in the shader and get a floor at the measured depth plus walls up to the roof plane. Eaves overhangs (0.4 m strips continuing each sloped roof plane past its low edges) are generated from the LoD2 outline, not measured. Only within 17 m of the target house; neighbours stay plain LoD2 solids. They are approximations of what the aerial elevation shows, not a survey.

- `maps_agent/import_lod2.py` also writes `data/lod2_3d/<tile>.json` (3D surfaces within 130 m of each imported address). Import once per area:
  `python -m maps_agent.import_lod2 "Possartstrasse 23, 81679 Muenchen"`. Without it `raw.lod2_3d` is missing with this command in the note and the page falls back to the approximate model.
- `maps_agent/lod2_3d.py` reads that file (offline) and picks the target building by overlap with the Solar roof box, else the point inside, else the nearest within 25 m.
- `maps_agent/model3d.py` (fallback and aerial image) fetches the Solar Data Layers (DSM, RGB, mask), cached 30 days, and fits planes to the measured surface when no exact LoD2 3D data exists.
  Decoder: `tifffile` (PIL misreads Google's float32 GeoTIFF). Heights are referenced to the ground right around the target building (sloping sites).
- Licence: 3D buildings LoD2-BY, LDBV, CC BY 4.0 (added to the dossier licences).
