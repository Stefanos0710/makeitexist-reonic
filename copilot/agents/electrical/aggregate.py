"""Per-photo observations -> visit-level facts (+ which photos back each fact).
Deterministic and unit-testable: no LLM here."""
from __future__ import annotations

from collections import defaultdict

from copilot.agents.electrical.schema import ElectricalObservation

CABINET = {"meter_cabinet_open"}


def aggregate(obs: list[ElectricalObservation]) -> tuple[dict, dict[str, list[str]]]:
    facts: dict = {}
    src: dict[str, list[str]] = defaultdict(list)

    def put(name, value, files):
        facts[name] = value
        src[name] = sorted(set(files))

    cab = [o for o in obs if o.photo_type in CABINET]
    put("cabinet_photo", bool(cab), [o.file for o in cab])

    if cab:
        wood = [o for o in cab if o.board_material == "wood"]
        modern = [o for o in cab if o.board_material == "modern_enclosure"]
        put("board_material", "wood" if wood else ("modern_enclosure" if modern else None),
            [o.file for o in (wood or modern)])

        fuses = {o.fuse_type for o in cab} - {"none_visible"}
        fuse = "mixed" if "mixed" in fuses or {"screw", "mcb"} <= fuses else (fuses.pop() if len(fuses) == 1 else None)
        put("fuse_type", fuse, [o.file for o in cab if o.fuse_type != "none_visible"])

        space = [o.free_meter_space for o in cab if o.free_meter_space is not None]
        put("free_meter_space", (False if False in space else True) if space else None,
            [o.file for o in cab if o.free_meter_space is not None])

        put("meter_count", max(o.meter_count for o in cab), [o.file for o in cab if o.meter_count])
        loc = next((o.meter_location for o in cab if o.meter_location), None)
        put("meter_location", loc, [o.file for o in cab if o.meter_location])

    meters = [o for o in obs if o.meter_types]
    types = {t for o in meters for t in o.meter_types}
    if types:
        put("has_ferraris", "ferraris" in types, [o.file for o in meters if "ferraris" in o.meter_types])
        put("meter_seen", True, [o.file for o in meters])

    num = next((o for o in obs if o.meter_number), None)
    put("meter_number", num.meter_number if num else None, [num.file] if num else [])
    for code in ("1.8.0", "2.8.0"):
        r = next((o for o in obs if o.obis_code == code and o.meter_reading_kwh), None)
        put(f"reading_{code.replace('.', '')}", r.meter_reading_kwh if r else None, [r.file] if r else [])

    hak = [o for o in obs if o.photo_type == "service_connection_box"]
    put("hak_photo", bool(hak), [o.file for o in hak])
    if hak:
        closed = [o for o in hak if o.cover_closed]
        put("hak_cover_closed", bool(closed) and not any(o.cover_closed is False for o in hak), [o.file for o in closed])
        rated = [o for o in hak if o.main_fuse_a]
        put("main_fuse_a", min(o.main_fuse_a for o in rated) if rated else None, [o.file for o in rated])

    wb = [o for o in obs if o.photo_type == "wallbox"]
    put("existing_wallbox", bool(wb), [o.file for o in wb])

    bad = [o for o in obs if o.quality_issues and o.photo_type != "not_electrical"]
    put("quality_issue_files", sorted({o.file for o in bad}), [o.file for o in bad])
    for issue in ("reflection", "too_dark", "too_bright", "finger_or_object", "blur", "too_far", "obstructed"):
        hit = [o.file for o in bad if issue in o.quality_issues]
        put(f"q_{issue}", bool(hit), hit)
    return facts, dict(src)
