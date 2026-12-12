# Site and Maps agent

Site/geo builds a pre-visit dossier from an address and adapts eligible findings into the shared Reonic checklist. The dossier can also drive a 3D viewer with roof planes, surroundings, and other geometry. An address result is an estimate to check against the property. [Checklist adapter](../../copilot/agents/site_geo/agent.py) · [Dossier assembly](../../maps_agent/dossier.py) · [Architecture](../ARCHITECTURE.md)

## From address pin to property dossier

<picture>
  <source media="(max-width: 600px)" srcset="../media/maps-evidence-mobile.svg">
  <img src="../media/maps-evidence.svg" alt="A schematic map shows an address pin over a selected building. Google Geocoding, Solar, and local LoD2 where available contribute to the property dossier. It can supply a 3D view of roof faces and nearby geometry, plus checklist estimates with provider evidence such as roof pitch.">
</picture>

In the live pilot, **11 of 12** properties had precise matching address components and **8 of 12** selected Solar roof centres fell within the reference radius. The BMW Tower's address matched, but its selected roof centre was **124.3 m** away against a **22 m** radius. Roof fields still autofilled. [Paired outcomes and site-level plot](../RESULTS.md#address-match-and-roof-selection) · [Field test](../TESTING.md#field-cases-to-collect-next)

## Entry points and outputs

| Entry point | Output |
| --- | --- |
| `POST /api/projects/{pid}/address` | Pins a usable geocode to the project and recomputes the checklist. The UI receives the updated state, dossier summary, and review delta. An address without a formatted geocode returns HTTP 422. |
| `GET /api/projects/{pid}/dossier` | Full Maps dossier for the project. |
| `GET /api/projects/{pid}/view3d` | Embedded viewer backed by the project's available Maps geometry. |
| `POST /maps/dossier` | Standalone dossier contract. The main API exposes a compatibility route for the Maps viewer. |
| `POST /maps/facade-photo`, `POST /maps/room` | Image-based facade and room/plan tools used by the standalone Maps viewer. |

`build_dossier(address)` returns `stage`, `mode`, `address`, `geo`, `items`, `raw`, and `licenses`. The raw section includes provider data, partial failures in `errors`, and any geometry that was built. The checklist consumes adapted results. The viewer consumes the spatial outputs and source notices. [Project routes](../../copilot/api/app.py) · [Standalone app](../../main.py) · [Room and facade endpoints](../../maps_agent/room_api.py) · [Viewer](../../web/viewer3d.js)

## Provider flow

1. Geocode the address in Germany into coordinates, address parts, and a precision flag. An exact `ROOFTOP` match marks a precise geocode. When geocoding fails there are no coordinate-based queries.
2. Request Solar Building Insights. Save the selected roof's bounding box, when available, as the spatial hint for the rest of the dossier. This box describes Google's selected building.
3. Fan out the footprint, grid, heritage, regional, and aerial modules. Live builds can also obtain the Solar Data Layers model and local LoD2 solids in parallel. Facade analysis runs when enabled.
4. Reconcile pitch, building footprint, existing PV, and facade observations. Derive follow-up checks and append evidence and licence notices. When available, the surface model can drive the parcel query, and pairing it with LoD2 solids allows extra roof geometry to be estimated.

| Provider or module | Data and use |
| --- | --- |
| [Google Geocoding](../../maps_agent/geocode.py) | Coordinates and address components. The raw result is kept for troubleshooting. |
| [Google Solar Building Insights](../../maps_agent/solar.py) | Segment slope, direction and area, imagery date and quality, and indications of rooftop PV. Panel count and panel capacity provide an upper bound for system size. |
| [Bavarian LoD2 footprints](../../maps_agent/buildings.py) | Building use, footprint, height, and neighbour distances. A precise live address in Bavaria downloads missing public tiles on the first lookup and reuses the local index afterward. The selector prefers the supplied Solar box when it can match it. |
| [BLfD monument WMS](../../maps_agent/heritage.py) | Checks the address point and, where available, the roof centre. An address-matched monument record can support a `Yes` estimate. Ensemble and ambiguous matches can stay in review. |
| [Grid operator](../../maps_agent/grid_operator.py) and [regional priors](../../maps_agent/priors.py) | Postcode grid information and area-level hints from Bavarian data. Grid information remains in the raw dossier unless item IDs are configured. Regional hot-water and cabinet hints have low confidence. |
| [Aerial vision](../../maps_agent/vision.py) | Two analyses of a Solar RGB crop, with Bavarian DOP20 as a fallback. A field keeps a model answer when the reads agree and takes the lower confidence. The visible-roof check, image resolution, and signal confidence affect the dossier items. |
| [Street View facade](../../maps_agent/facade.py) | Photos for facade and roof observations. Clear views can contribute materials and a camera-bound layout. A third read can break a window-layout tie. Street imagery can corroborate or challenge roof findings on a precise geocode. |

## Reconciliation and checklist integration

- **Pitch and building identity.** Medium or high Solar image quality can support a pitch estimate. LoD2 flat-roof form versus a steep Solar segment can create a conflict. A large difference between Solar ground area and the LoD2 footprint can downgrade a pitch fill. A coarse geocode lowers confidence on the location-bound modules. Closely spaced roofs can still defeat these checks.
- **Existing systems.** The dossier combines the Solar PV detector and aerial analysis. A detector positive can fill if the aerial result supports it or supplies no confident negative. A negative needs both the detector and a confident aerial negative. An aerial or Street View hit can send a disagreement to review. The inputs cover visible rooftops and have dated imagery. Ask about balcony PV and later installations.
- **Follow-ups.** A filled `No` can mark the corresponding PV detail or solar-thermal photo as `not_applicable` in the dossier. A positive can generate a request for details or photos. A sufficiently flat roof under high-quality Solar imagery can support `Other` as the covering. Customer preferences such as desired system size remain questions for the visit.

The Maps `ItemAnswer` type uses `stage: "pre_visit"`, evidence references like Solar segment fields, and option IDs from `checklist_map.json`. A filled dossier item requires a value and confidence of at least **0.80**. The unified adapter resolves full IDs or their eight-character prefixes, converts Radio/Freetext objects to checklist text, and emits `geo` evidence. It skips `not_applicable`, empty missing results, and results below 0.50. A matched footprint can still supply a property-type review note below that threshold. Actionable low-confidence suggestions leave the value empty. Geometry still appears in the full dossier. [Dossier rules](../../maps_agent/dossier.py) · [Maps contract](../../maps_agent/contract.py) · [Schema](../../schema/visit-result.schema.json) · [Checklist mapping](../../checklist_map.json)

## Geometry, caches, and configuration

`lod2_3d` loads imported roof, wall, and ground surfaces. `model3d` reads Solar height, mask, and RGB layers for an approximate surface model and imagery. Where both are present, `roof3d` can estimate alignment, roof objects, and an illustrative PV layout. The parcel module traces a boundary from the Bavarian map layer. For demo viewpoints and known limitations, use the [Maps and 3D demo guide](../MAPS_DEMO_GUIDE.md).

| Setting or location | Behavior |
| --- | --- |
| `SITE_GEO_OFFLINE=1` | Forces exact normalized-address fixtures in the unified adapter. A live project with a configured Google key uses live Maps. |
| `MAPS_MOCK=1` | Standalone Maps fixture mode. The standalone app reads this setting directly. |
| `GOOGLE_MAPS_API_KEY` | Geocoding, Solar, and Street View access as enabled in Google Cloud. |
| `OPENAI_API_KEY`, `MAPS_VISION_MODEL` | Aerial and facade analysis. The model setting falls back to `OPENAI_MODEL`. |
| `MAPS_STREETVIEW=0` | Turns off the Street View facade path. |
| `MODULE_TIMEOUT_S` | Common provider timeout override. Without it, the defaults vary by module. |
| `BUILDINGS_DIR`, `LOD3D_DIR` | Override the local footprint and surface indexes. Defaults are `data/buildings/` and `data/lod2_3d/`. |
| `cache/solar/`, `cache/solar_layers/` | On-disk caches with a 30-day read TTL. The unified adapter also keeps a process-local dossier cache indexed by trimmed address and mode. |

[Settings](../../maps_agent/config.py) · [Fixture addresses](../../fixtures/demo.json) · [LoD2 importer](../../maps_agent/import_lod2.py)

## Verification and known gaps

```bash
python -X utf8 -m pytest -q tests/test_maps_validation.py tests/test_dossier.py tests/test_modules.py
python -X utf8 -m pytest -q tests/test_facade.py tests/test_roof3d.py tests/test_parcel.py tests/test_viewer_layout.py tests/test_room.py
```

The regression matrix records four expected failures. Solar can make the footprint selector choose a nearby wrong building. An unreadable aerial crop can corroborate a PV negative. A malformed Solar box can abort assembly outside the provider wrapper. The checklist adapter can drop a low-confidence dossier conflict. The local December 2026 validation checked twelve public sites and three address controls. Eight of the twelve selected roofs passed the proximity screen. The full report documents case sources and how to repeat the opt-in live run. [Regression matrix](../../tests/test_maps_validation.py) · [Live validation report](../../eval/MAPS_VALIDATION.md)

For diagnosis, inspect `geo.precise`, the selected roof and footprint, imagery date and quality, and `raw.errors`. Then compare the standalone dossier item with the adapted checklist item. Check the selected building and measurements on site before relying on roof or clearance estimates.
