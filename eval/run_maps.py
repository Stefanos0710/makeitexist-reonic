"""Score the Maps dossier and actual checklist on a fixed set of public addresses."""

from __future__ import annotations

import argparse
import hashlib
import json
import math
import os
import re
import tempfile
import time
import unicodedata
from collections import Counter, defaultdict
from datetime import datetime, timezone
from pathlib import Path
from statistics import median
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
FIELDS = {"listed": "e38f2040", "pv": "0c08e347", "thermal": "1de0a7b5"}
SOLAR_ITEMS = {"faf31360", "0c08e347", "1de0a7b5", "d9a11fbf"}
LOD2_ITEMS = {"95a7efc3", "c492d8da", "a2aa5384", "bd6aa2b7", "ba7ef50f"}
SITE_ITEMS = SOLAR_ITEMS | LOD2_ITEMS | {FIELDS["listed"]}


def normalize(text):
    text = text.casefold().replace("ae", "a").replace("oe", "o").replace("ue", "u")
    text = unicodedata.normalize("NFKD", text)
    text = re.sub(r"\bstr\.(?=\s|$)|str\.$", "strasse", text)
    return re.sub(r"[^a-z0-9]", "", text)


def local_m(point, origin):
    lat, lon = point
    return ((lon - origin[1]) * 111_320 * math.cos(math.radians(origin[0])), (lat - origin[0]) * 110_540)


def proximity(point, case):
    if point is None or "point" not in case:
        return {"result": "unavailable"}
    distance = math.hypot(*local_m(point, case["point"]))
    return {"result": "within_screen" if distance <= case["radius_m"] else "outside_screen",
            "distance_m": round(distance, 1)}


def footprint_screen(building, case):
    from shapely.geometry import Point, Polygon

    rings = (building or {}).get("viz", {}).get("target", [])
    if not rings or "point" not in case:
        return {"result": "unavailable"}
    distance = min(Polygon([local_m((lat, lon), case["point"]) for lon, lat in ring]).distance(Point(0, 0))
                   for ring in rings)
    return {"result": "within_screen" if distance <= 5 else "outside_screen", "distance_m": round(distance, 1)}


def provider_error(message):
    """Keep provider health without persisting provider payloads, URLs or error strings."""
    text = message.lower()
    if re.search(r"request_denied|unauthoriz|permission|billing|http (401|403)|api key not valid", text):
        return "authorization"
    if re.search(r"quota|over_query_limit|http 429|rate.limit", text):
        return "quota"
    if re.search(r"timed? ?out|timeout", text):
        return "timeout"
    if re.search(r"connection|connecterror|network|certificate|ssl", text):
        return "connection"
    if "not imported" in text:
        return "index_not_loaded"
    if "bavaria" in text and ("only" in text or "outside" in text):
        return "unsupported_region"
    if re.search(r"not found|no data|no match|no coverage|empty response|no usable|no lod2", text):
        return "no_data"
    if re.search(r"missing|placeholder", text):
        return "missing_input_or_config"
    return "other"


def evaluate(case, dossier, checklist):
    from copilot.schema import CONFIDENCE_GATE
    from maps_agent import solar

    raw = dossier["raw"]
    geo = dossier["geo"] or {}
    graw = raw.get("geocode") or {}
    comps = {t: c["long_name"] for c in graw.get("address_components", []) for t in c["types"]}
    errors = {name: provider_error(message) for name, message in raw["errors"].items()}
    answers = {a["item_id"][:8]: a for a in dossier["items"]}
    mapped = {i[:8]: item for i, item in checklist.items.items() if item.source_agent == "site_geo"}
    fills = {i for i, a in mapped.items() if a.status == "filled"}
    if "point" not in case:
        # A non-address is not resolved safely just because it happened to fail on a provider outage.
        address_result = ("unexpected_precise" if geo.get("precise") else "review_needed") if geo else (
            "no_match" if errors.get("geocode") == "no_data" else "unavailable"
        )
        control = ("unsafe" if fills or address_result == "unexpected_precise" else {
            "no_match": "rejected", "review_needed": "coarse_pin_only", "unavailable": "unavailable",
        }[address_result])
    elif not geo:
        address_result, control = "unavailable", None
    else:
        street, number, postcode = re.fullmatch(r"(.+) (\d+\w*), (\d{5}) .+", case["address"]).groups()
        matches = (normalize(street) == normalize(comps.get("route", ""))
                   and normalize(number) == normalize(comps.get("street_number", ""))
                   and postcode == geo.get("plz") and case["land"] == geo.get("state"))
        address_result = ("confirmed_components" if matches and geo.get("precise") and not graw.get("partial_match") else
                          "partial_or_mismatch" if geo.get("precise") else "coarse")
        control = None

    source = raw.get("solar") or {}
    center = source.get("center")
    bbox = solar.building_box(source) if source else None
    solar_point = ((center["latitude"], center["longitude"]) if center else
                   ((bbox[0] + bbox[2]) / 2, (bbox[1] + bbox[3]) / 2) if bbox else None)
    solar_screen = proximity(solar_point, case)
    lod2_screen = footprint_screen(raw.get("buildings"), case)
    geocode_screen = proximity((geo["lat"], geo["lng"]) if geo else None, case)

    checks = {}
    for name, expected in case.get("fields", {}).items():
        key = FIELDS[name]
        result = mapped.get(key)
        status = result.status if result else "missing"
        value = result.value if result else None
        source_miss = name == "pv" and solar_screen["result"] == "outside_screen"
        checks[name] = ("outside_target_screen" if status == "filled" and source_miss else
                        "correct_fill" if status == "filled" and value == expected else
                        "incorrect_fill" if status == "filled" else
                        "review" if status in {"needs_human", "conflict"} else "missing")

    # Detector-only comparison is classified against the same positive labels; not a second API run.
    detected = (source.get("detectedArrays") or {}).get("detectionStatus", "").removeprefix("DETECTION_STATUS_")
    if "pv" in checks:
        baseline = {"ARRAYS_DETECTED": "Yes", "NO_ARRAYS_DETECTED": "No"}.get(detected)
        checks["pv_detector_only"] = ("unavailable" if baseline is None else
                                      "outside_target_screen" if solar_screen["result"] == "outside_screen" else
                                      "correct" if baseline == case["fields"]["pv"] else "incorrect")

    geometry = {}
    b = (raw.get("buildings") or {}).get("building", {})
    for field, fraction in (("height_m", 0.05), ("footprint_m2", 0.20)):
        if field not in case:
            continue
        actual, expected = b.get(field), case[field]
        if actual is None or lod2_screen["result"] != "within_screen":
            geometry[field] = {"result": "unscored"}
        else:
            relative_error = abs(actual - expected) / expected
            geometry[field] = {"result": "within_tolerance" if relative_error <= fraction else "outside_tolerance",
                               "absolute_error": round(abs(actual - expected), 1),
                               "relative_error_pct": round(relative_error * 100, 1)}

    problems = []
    if control == "unsafe":
        problems.append("autofill_or_precise_match_on_underspecified_address")
    if solar_screen["result"] == "outside_screen" and fills & SOLAR_ITEMS:
        problems.append("roof_autofill_outside_target_screen")
    if lod2_screen["result"] == "outside_screen" and fills & LOD2_ITEMS:
        problems.append("building_autofill_outside_target_screen")
    if FIELDS["pv"] in fills and mapped[FIELDS["pv"]].value == "No":
        problems.append("roof_only_negative_used_for_pv_including_balcony")
    if "a2aa5384" in fills:
        problems.append("footprint_distance_used_for_heat_pump_location")
    if any(not mapped[key].evidence or mapped[key].confidence < CONFIDENCE_GATE
           or mapped[key].review_state != "ai_estimate" for key in fills):
        problems.append("filled_item_violates_evidence_or_review_contract")
    dropped_conflicts = [key for key, answer in answers.items() if answer["status"] == "conflict"
                         and (key not in mapped or mapped[key].status != "conflict")]
    if dropped_conflicts:
        problems.append("dossier_conflict_not_retained_in_checklist")

    return {
        "address_result": address_result, "control": control,
        "geocode_screen": geocode_screen, "solar_screen": solar_screen, "lod2_screen": lod2_screen,
        "geometry": geometry, "field_checks": checks, "problems": problems,
        "provider_errors": errors,
        "available": [key for key in ("geocode", "solar", "buildings", "heritage", "vision", "grid_operator",
                                      "model3d", "lod2_3d", "parcel") if raw.get(key)],
        "solar_quality": source.get("imageryQuality"),
        "dossier_statuses": {key: a["status"] for key, a in answers.items() if key in SITE_ITEMS},
        "checklist_statuses": {key: a.status for key, a in mapped.items() if key in SITE_ITEMS},
        "filled_item_ids": sorted(fills), "dropped_conflicts": dropped_conflicts,
    }


def summarize(rows):
    fields, groups, geometry = defaultdict(Counter), defaultdict(Counter), defaultdict(Counter)
    for row in rows:
        groups[row["setting"]]["cases"] += 1
        groups[row["setting"]][row.get("address_result", "runner_error")] += 1
        if row.get("problems"):
            groups[row["setting"]]["cases_with_warnings"] += 1
        for field, result in row.get("field_checks", {}).items():
            fields[field][result] += 1
        for field, result in row.get("geometry", {}).items():
            geometry[field][result["result"]] += 1
    durations = sorted(row["elapsed_s"] for row in rows)
    return {
        "cases": len(rows), "runner_errors": sum("runner_error" in row for row in rows),
        "cases_with_warnings": sum(bool(row.get("problems")) for row in rows),
        "providers_available": Counter(key for row in rows for key in row.get("available", [])),
        "controls": Counter(row["control"] for row in rows if row.get("control")),
        "screens": {screen: Counter(row[screen]["result"] for row in rows if screen in row and row["setting"] != "input_control")
                    for screen in ("geocode_screen", "solar_screen", "lod2_screen")},
        "problems": Counter(p for row in rows for p in row.get("problems", [])),
        "labelled_fields": dict(fields), "geometry": dict(geometry), "by_setting": dict(groups),
        "latency_s": {"p50": round(median(durations), 2), "p95": durations[math.ceil(len(durations) * 0.95) - 1]},
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--live", action="store_true", required=True, help="Opt in to billed provider calls.")
    parser.add_argument("--resume", action="store_true", help="Continue an interrupted run using its saved scorecard.")
    parser.add_argument("--output", type=Path, default=ROOT / "out/maps_validation.json")
    args = parser.parse_args()
    manifest = (ROOT / "eval/maps_cases.json").read_bytes()
    cases = json.loads(manifest)

    # Override local .env before importing production code; no private images or tracing.
    os.environ.update({"MAPS_MOCK": "0", "MAPS_STREETVIEW": "0", "LANGFUSE_PUBLIC_KEY": "",
                       "SITE_GEO_OFFLINE": "0", "ROOF_OFFLINE": "1", "VOICE_OFFLINE": "1",
                       "ELECTRICAL_OFFLINE": "1", "SORTER_OFFLINE": "1"})
    from copilot.agents.base import VisitContext
    from copilot.agents.site_geo import agent
    from copilot.checklist import flatten, load_checklist
    from copilot.orchestrator import run
    from maps_agent import config, model3d, solar
    from maps_agent.contract import NoData

    try:
        config.require_key("GOOGLE_MAPS_API_KEY")
        vision_model = config.openai_model()
    except NoData as exc:
        parser.error(str(exc))
    items = flatten(load_checklist(ROOT / "data/checklist.example.en.json"))
    metadata = {"mode": "live_cold_streetview_off", "vision_model": vision_model,
                "manifest_sha256": hashlib.sha256(manifest).hexdigest(),
                "buildings_tiles": sorted(p.name for p in config.buildings_dir().glob("*.geojson")),
                "lod2_3d_tiles": sorted(p.name for p in config.lod3d_dir().glob("*.json"))}
    rows = []
    if args.resume:
        if not args.output.exists():
            parser.error("No saved scorecard to resume.")
        previous = json.loads(args.output.read_text(encoding="utf-8"))
        if previous["configuration"] != metadata:
            parser.error("Saved scorecard used a different configuration; start a fresh run.")
        rows = previous["cases"]
    args.output.parent.mkdir(parents=True, exist_ok=True)

    def save():
        summary = summarize(rows)
        report = {"updated_utc": datetime.now(timezone.utc).isoformat(), "configuration": metadata,
                  "complete": len(rows) == len(cases), "summary": summary, "cases": rows}
        temporary = args.output.with_suffix(args.output.suffix + ".tmp")
        temporary.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
        temporary.replace(args.output)
        return summary

    # Use cold provider caches for this run only; never export imagery or raw responses into the report.
    with (
        tempfile.TemporaryDirectory(prefix="maps-eval-") as tmp,
        patch.object(solar, "CACHE", Path(tmp) / "insights"),
        patch.object(model3d, "CACHE", Path(tmp) / "layers"),
    ):
        for case in cases[len(rows):]:
            address = case["address"]
            row = {k: case[k] for k in ("id", "setting", "type")}
            start = time.monotonic()
            try:
                dossier = agent.fetch_dossier_sync(address)
                if dossier["mode"] != "live":
                    raise RuntimeError("Unexpected offline dossier")
                checklist = run(VisitContext(checklist_items=items, address=address))
                row.update(evaluate(case, dossier, checklist))
            except Exception as exc:  # Keep the rest of the pilot running, without logging sensitive errors.
                row["runner_error"] = type(exc).__name__
            finally:
                agent._LAST_DOSSIERS.pop((address, "0"), None)
            row["elapsed_s"] = round(time.monotonic() - start, 2)
            rows.append(row)
            save()
            print(f"{row['id']:<26} {row.get('address_result', row.get('runner_error')):<22} "
                  f"fills={len(row.get('filled_item_ids', []))} warnings={len(row.get('problems', []))} "
                  f"{row['elapsed_s']}s", flush=True)

    summary = save()
    print(f"Scorecard: {args.output}")
    return int(bool(summary["runner_errors"]) or not summary["providers_available"]["geocode"])


if __name__ == "__main__":
    raise SystemExit(main())
