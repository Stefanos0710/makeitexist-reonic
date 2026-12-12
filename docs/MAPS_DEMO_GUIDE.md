# Maps and 3D demo notes

The [Maps viewer](../web/index.html) shows the address dossier, aerial imagery, building footprints, and 3D roof data where providers have coverage. Run it separately with `python -m uvicorn main:app --port 8000`, or open `/maps-viewer` on the unified API. The React visit uses the same dossier behind **Pin Address** and **Site & Maps**.

## Fixtures and live setup

For standalone offline use, set `MAPS_MOCK=1` and choose a fixture address exactly as listed in [fixtures/demo.json](../fixtures/demo.json). The unified app uses these fixtures when the project is Offline.

For live use, enable Geocoding and Solar in Google Cloud and configure `GOOGLE_MAPS_API_KEY`. Aerial and facade analysis also use `OPENAI_API_KEY` and the configured vision model. In the standalone viewer set `MAPS_MOCK=0`. Import LoD2 geometry for the area when you want the Bavarian building and roof surfaces.

```bash
python -X utf8 -m maps_agent.import_lod2 "Preysingstrasse 64, 81667 Muenchen"
```

The importer writes footprint and surface indexes under `data/buildings/` and `data/lod2_3d/`. Without the local LoD2 data, the viewer can fall back to the surface model from Solar Data Layers where available. Use UTF-8 for addresses sent to `POST /maps/dossier`.

## Live examples

These are observations from December 12, 2026. The [public-site validation](../eval/MAPS_VALIDATION.md) used a separate sample with Street View disabled.

| Munich address | What the demo showed |
| --- | --- |
| **Preysingstraße 64, 81667** | The recommended starting point. Precise geocode, HIGH Solar imagery, LoD2 shell, roof objects and panel layout, parcel outline, and two Street View directions. The renderer placed 5 of 6 detected openings. The main panorama was from January 2022 and the second from August 2018. The regional-priors WMS timed out once. |
| **Ackerstraße 14, 81541** | Terraced house. Both street vantage points were readable. Estimated obstruction 6%, confidence 0.76, and 6 of 6 openings placed. |
| **Wallnerstraße 12, 80939** | Corner house. A third read broke a tie on the primary facade. The other street view at heading 268° and confidence 0.67 supplied a second side. The renderer placed 10 of 12 openings across the two directions. |
| **Pienzenauerstraße 22, 81679** | Three-storey house with a hipped roof. Estimated obstruction 6%, confidence 0.68, and 6 of 6 openings placed. The illustrative layout showed 9 modules (3.9 kWp). |
| **Wallnerstraße 13, 80939** | The traced lot measured 1,097 m². The layout showed 14 modules and the facade renderer placed 2 of 3 openings. |

The first screening covered 147 houses in imported LoD2 areas. Of those, 51 had a second direction with a clear line of sight in the footprint data, and 2 yielded a readable side layout. Trees and boundary walls account for many unusable views. The later hipped-roof screening considered 45 houses, with 16 readable facades.

The earlier sample included Cuvilliésstraße 24, Possartstraße 23, and Wallnerstraße 5. The viewer placed 9 of 9 openings at Possartstraße 23. At Wallnerstraße 5, vegetation left enough detail for colours and materials only. The geometry check can also fall back to generic openings if the observed storeys disagree with the eave height.

## How the model is assembled

- **Roof shell and site.** Solar Building Insights supplies the selected roof box. LoD2 supplies the wall and roof polygons and heights. Solar Data Layers supply the aerial texture, building mask, and height grid. The viewer switches between the rendered house, roof faces, dimensions, sun yield, and aerial views. The parcel outline is traced from a Bavarian ALKIS raster layer. [LoD2 adapter](../maps_agent/lod2_3d.py) · [Surface model](../maps_agent/model3d.py) · [Parcel](../maps_agent/parcel.py)
- **Detail and PV layout.** The model aligns the height grid to the LoD2 planes, then uses residual heights and aerial colours to look for raised and flush objects. The layout packs illustrative panels around detected obstructions. Small objects and objects hidden by trees can be missed. Use site measurements for installation. [Roof geometry](../maps_agent/roof3d.py) · [Viewer](../web/viewer3d.js)
- **Facade.** The model compares street panoramas and keeps each accepted layout tied to its camera. If two reads disagree on a clear facade, a third read can supply the second agreeing vote. Other directions are probed about 25 m from the building, with a panorama within 20 m, at least 60° away from used directions and a clear line through the footprint data. Only directions with `layout_ok` feed `raw.facade.sides`. `layoutOpenings` projects openings onto the visible walls and leaves previously assigned walls in place. [Facade](../maps_agent/facade.py) · [Facade tests](../tests/test_facade.py) · [Viewer layout tests](../tests/test_viewer_layout.py)
- **Provider terms.** Street View is enabled by default. Set `MAPS_STREETVIEW=0` to turn it off. The code fetches the imagery for analysis and keeps the derived attributes and panorama reference. The team recorded unresolved terms for deriving data from Street View imagery. Provider attributions are returned in `licenses`. [Solar policies](https://developers.google.com/maps/documentation/solar/policies) · [Street View policies](https://developers.google.com/maps/documentation/streetview/policies)

## Use your own photos

| Route | Input and result |
| --- | --- |
| `POST /maps/facade-photo` | JSON with base64 image data URLs in `images`. Estimates facade materials and visible openings from a site photo. |
| `POST /maps/room` | JSON with `images` and `kind: "room"` or `"plan"`. Estimates room geometry and visible objects or reads a floor plan. The viewer draws furnishings seen by only one model pass as translucent objects. |

The standalone viewer includes both tools. Room dimensions inferred from doors or ceilings are estimates. For original building plans, the owner can request the plans and upload a copy. [Room API](../maps_agent/room_api.py) · [Room tests](../tests/test_room.py) · [Munich building records](https://stadt.muenchen.de/service/info/registratur-bauvorhaben/10317260/)

## Aerial model comparison

The December 12, 2026 development benchmark used 20 labelled aerial roof images with two reads per image. `MAPS_VISION_MODEL` selects the model and falls back to `OPENAI_MODEL` when unset.

| Model | PV right / wrong / unsure | Thermal `No` fills | Cost per address |
| --- | --- | ---: | ---: |
| `gpt-6-luna` | 16 / 3 / 1 | 17 | $0.0006 |
| `gpt-4.1-mini` | 18 / 0 / 2 | 19 | $0.0009 |
| `gpt-6.1-terra` | 20 / 0 / 0 | 18 | $0.0033 |
| `gpt-6.2-sol` | 18 / 0 / 2 | 14 | $0.005 |

The sample had zero labelled positive solar-thermal cases. The comparison saw one false thermal `Yes` from `gpt-4.1-mini`. A separately checked glass atrium fooled the Solar detector and the combined dossier sent it to review. [Model comparison figure](RESULTS.md#rooftop-pv-from-aerial-imagery) · [15-case validation report](../eval/MAPS_VALIDATION.md)
