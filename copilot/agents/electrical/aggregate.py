"""Per-photo observations -> visit-level facts (+ which photos, and which regions on them, back each fact).
Deterministic and unit-testable: no LLM here.

sources[fact] is a list of refs: {"file": ..., "region": ..., "box": [...], "note": ...} (region/box only when the
vision step localized it). The rule engine turns these refs into photo Evidence, so every answer and flag can
point at the exact spot on the photo it came from."""
from __future__ import annotations

from copilot.agents.electrical.schema import ElectricalObservation

CABINET = {"meter_cabinet_open"}
METERS = ("meter_ferraris", "meter_digital")
DISPLAY = [("meter_display",), METERS]


def region_refs(obs: list[ElectricalObservation], tiers: list[tuple[str, ...]] = ()) -> list[dict]:
    """Refs for these photos. tiers = region label groups in order of preference: per photo, all regions of the
    first group that has any are used (e.g. [("wooden_board",), ("meter_cabinet",)] -> the board if marked,
    else the whole cabinet). No matching region -> a plain file ref (the whole photo)."""
    out: list[dict] = []
    for o in obs:
        hits = []
        for group in tiers:
            hits = [r for r in o.regions if r.label in group]
            if hits:
                break
        out += [{"file": o.file, "region": r.label, "box": r.box, "note": r.note} for r in hits] or [{"file": o.file}]
    return out


def aggregate(obs: list[ElectricalObservation]) -> tuple[dict, dict[str, list[dict]]]:
    facts: dict = {}
    src: dict[str, list[dict]] = {}

    def put(name, value, backing: list[ElectricalObservation], tiers: list[tuple[str, ...]] = ()):
        facts[name] = value
        src[name] = region_refs(sorted({o.file: o for o in backing}.values(), key=lambda o: o.file), tiers)

    cab = [o for o in obs if o.photo_type in CABINET]
    put("cabinet_photo", bool(cab), cab, [("meter_cabinet",)])

    if cab:
        wood = [o for o in cab if o.board_material == "wood"]
        modern = [o for o in cab if o.board_material == "modern_enclosure"]
        put("board_material", "wood" if wood else ("modern_enclosure" if modern else None), wood or modern,
            [("wooden_board",), ("meter_cabinet",)] if wood else [("meter_cabinet",)])

        fuses = {o.fuse_type for o in cab} - {"none_visible"}
        fuse = "mixed" if "mixed" in fuses or {"screw", "mcb"} <= fuses else (fuses.pop() if len(fuses) == 1 else None)
        old = fuse in ("screw", "mixed")   # old screw fuses are the point: back the fact with those photos only
        put("fuse_type", fuse, [o for o in cab if o.fuse_type in (("screw", "mixed") if old else ("mcb",))],
            [("screw_fuses",) if old else ("mcb_row",), ("meter_cabinet",)])

        space = [o.free_meter_space for o in cab if o.free_meter_space is not None]
        free = (False if False in space else True) if space else None
        put("free_meter_space", free, [o for o in cab if o.free_meter_space is not None and o.free_meter_space == free],
            [("free_meter_space",), ("meter_cabinet",)])

        # Beat 5 callout: wooden board or screw fuses = outdated system; the other findings are listed with it
        reasons, backing = [], []
        if facts["board_material"] == "wood":
            reasons.append("wooden board"); backing += src["board_material"]
        if old:
            reasons.append("screw-in fuses"); backing += src["fuse_type"]
        is_old = bool(reasons)
        if is_old and free is False:
            reasons.append("no free meter place"); backing += src["free_meter_space"]
        if is_old and any("ferraris" in o.meter_types for o in cab):
            reasons.append("electromechanical (Ferraris) meter")
        if is_old and any(o.has_rcd is False for o in cab) and not any(o.has_rcd for o in cab):
            reasons.append("no RCD (residual current device)")
        facts["outdated"] = is_old
        facts["outdated_reasons"] = ", ".join(reasons)
        src["outdated"] = backing

        most = max(o.meter_count for o in cab)
        put("meter_count", most, [o for o in cab if o.meter_count and o.meter_count == most], [METERS])
        loc = next((o.meter_location for o in cab if o.meter_location), None)
        put("meter_location", loc, [o for o in cab if o.meter_location])

    meters = [o for o in obs if o.meter_types]
    types = {t for o in meters for t in o.meter_types}
    if types:
        ferraris = [o for o in meters if "ferraris" in o.meter_types]
        put("has_ferraris", bool(ferraris), ferraris or meters,
            [("meter_ferraris",)] if ferraris else [("meter_digital",)])
        put("meter_seen", True, meters, [METERS])

    num = next((o for o in obs if o.meter_number), None)
    put("meter_number", num.meter_number if num else None, [num] if num else [], DISPLAY)
    for code in ("1.8.0", "2.8.0"):
        r = next((o for o in obs if o.obis_code == code and o.meter_reading_kwh), None)
        put(f"reading_{code.replace('.', '')}", r.meter_reading_kwh if r else None, [r] if r else [], DISPLAY)

    hak = [o for o in obs if o.photo_type == "service_connection_box"]
    put("hak_photo", bool(hak), hak, [("service_connection_box",), ("closed_cover",)])
    if hak:
        closed = [o for o in hak if o.cover_closed]
        put("hak_cover_closed", bool(closed) and not any(o.cover_closed is False for o in hak), closed,
            [("closed_cover",), ("service_connection_box",)])
        rated = [o for o in hak if o.main_fuse_a]
        if rated:
            put("main_fuse_a", min(o.main_fuse_a for o in rated), rated, [("rating_label",), ("main_fuses",)])
        else:  # not readable: point at where the rating should have been
            put("main_fuse_a", None, [o for o in hak if not o.cover_closed], [("main_fuses",), ("service_connection_box",)])

    wb = [o for o in obs if o.photo_type == "wallbox"]
    put("existing_wallbox", bool(wb), wb, [("wallbox",)])

    broken = [o for o in obs if o.description.startswith("Vision step failed")]
    put("vision_failed", bool(broken), broken)

    bad = [o for o in obs if o.quality_issues and o.photo_type != "not_electrical"]
    put("quality_issue_files", sorted({o.file for o in bad}), bad, [("glare", "finger_or_object", "obstruction")])
    where = {"reflection": [("glare",)], "finger_or_object": [("finger_or_object",)],
             "obstructed": [("obstruction",)], "too_far": [("meter_cabinet",)]}  # dark / bright / blur: whole photo
    for issue in ("reflection", "too_dark", "too_bright", "finger_or_object", "blur", "too_far", "obstructed"):
        hit = [o for o in bad if issue in o.quality_issues]
        put(f"q_{issue}", bool(hit), hit, where.get(issue, []))
    return facts, src
