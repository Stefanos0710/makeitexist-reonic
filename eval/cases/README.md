# Visit test cases

Each case has a story and an `expected.json` with checklist values, statuses, or flag text to check. Some cases use local Reonic assets by filename, and cases 10 through 13 use committed generated photos.

| Case | Scenario |
| --- | --- |
| [02](case_02_old_house_electrical/) | Old cabinet with screw-in fuses and an unreadable meter number. |
| [03](case_03_hot_water_conflict/) | A spoken instantaneous-heater claim conflicts with a photo of a storage tank. |
| [04](case_04_gaps_and_bad_photos/) | Glare and unclear fuse evidence alongside a two-meter cabinet. |
| [07](case_07_modern_house_electrical/) | Modern cabinet, 35 A main fuse, and existing wallbox. |
| [08](case_08_roof_tiles_and_damage/) | Damaged beaver-tail tiles, solar thermal, and a bad photo. |
| [09](case_09_hot_water_no_tank/) | Instantaneous heater without a visible tank. |
| [10](case_10_syn_readable_meter_number/) | Readable meter number, modern cabinet, and 63 A fuse evidence. |
| [11](case_11_syn_outdated_cabinet_small_fuse/) | Outdated metal cabinet, Ferraris meter number, and 25 A main fuse. |
| [12](case_12_syn_two_meters_bad_photos/) | Two meters, a thumb over a display, and a dark cabinet photo. |
| [13](case_13_syn_feed_in_heat_pump_tank/) | Feed-in register, heat pump with a tank, and a wallbox. |

The loader reads `photos.txt` for repository-relative paths and supports `photos/*.jpg`, Reonic `transcript.json`, text notes under `voice_notes/`, and `address.txt`. Audio uploads are handled by the app's voice routes. Add significant expectations under `items` keyed by checklist item ID, and place expected flag text fragments in `must_flag`.

Run `python -X utf8 eval/run_cases.py` from the repo root. To run one case, pass part of its folder name, such as `case_10`. The scorecard measures values, statuses, and flags. Offline fixture and transcript cache coverage can affect individual scores. [Testing guide](../../docs/TESTING.md) · [Loader](../../copilot/orchestrator.py) · [Held-out photo set](../synthetic/README.md)
