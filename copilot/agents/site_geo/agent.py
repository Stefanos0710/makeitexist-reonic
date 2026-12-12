"""Site/geo agent (owner: Stefano, bridged into unified orchestrator).

Calls ``maps_agent.dossier.build_dossier(ctx.address)`` when an address is attached to the
visit, translates the 16 Maps/LoD2/Solar/Heritage/Bavaria ItemAnswers into ``ItemResult``
and ``Flag`` objects with ``Evidence(type="geo", ...)``.

Respects ``SITE_GEO_OFFLINE=1`` / ``MAPS_MOCK=1`` (uses ``fixtures/demo.json``) and never
raises on missing keys or un-geocoded addresses.
"""
from __future__ import annotations

import asyncio
import os
import re
from contextlib import contextmanager

from copilot.agents.base import AgentOutput, VisitContext
from copilot.schema import Evidence, Flag, ItemResult, SourceAnswer
from copilot.tracing import observe


def to_results(dossier: dict, known_ids=None) -> list[ItemResult]:
    out: list[ItemResult] = []
    for a in dossier["items"]:
        if a["status"] == "not_applicable" or (known_ids is not None and a["item_id"] not in known_ids):
            continue
        v = a["value"]
        out.append(
            ItemResult(
                item_id=a["item_id"],
                value=v.get("text") if isinstance(v, dict) else v,
                status=a["status"],
                confidence=a["confidence"] or 0.0,
                note=a["note"] or None,
                source_agent="site_geo",
                evidence=[
                    Evidence(
                        type="geo",
                        quote=f"{e['ref']}: {e['quote']}" if e.get("quote") else e["ref"],
                        source_agent="site_geo",
                    )
                    for e in a["evidence"]
                ],
            )
        )
    return out


_LAST_DOSSIERS: dict[tuple[str, str], dict] = {}


@contextmanager
def _maps_env():
    old = os.environ.get("MAPS_MOCK")
    if os.getenv("SITE_GEO_OFFLINE") == "1":
        os.environ["MAPS_MOCK"] = "1"
    elif os.getenv("SITE_GEO_OFFLINE") == "0" or (
        os.getenv("GOOGLE_MAPS_API_KEY") and not os.getenv("GOOGLE_MAPS_API_KEY", "").startswith("YOUR_")
    ):
        # Live key is configured and project is in live mode -> override stale MAPS_MOCK=1
        os.environ["MAPS_MOCK"] = "0"
    else:
        os.environ["MAPS_MOCK"] = "1"
    try:
        yield
    finally:
        if old is None:
            os.environ.pop("MAPS_MOCK", None)
        else:
            os.environ["MAPS_MOCK"] = old


def _run_async(coro):
    try:
        loop = asyncio.get_running_loop()
    except RuntimeError:
        loop = None
    if loop and loop.is_running():
        import concurrent.futures

        with concurrent.futures.ThreadPoolExecutor(max_workers=1) as pool:
            return pool.submit(asyncio.run, coro).result()
    return asyncio.run(coro)


def fetch_dossier_sync(address: str) -> dict:
    from maps_agent.dossier import build_dossier

    addr = address.strip()
    with _maps_env():
        mode_key = os.environ.get("MAPS_MOCK", "0")
        use_cache = os.getenv("COPILOT_CACHE") == "1"
        cached = _LAST_DOSSIERS.get((addr, mode_key)) if use_cache else None
        if cached is not None:
            return cached
        dossier = _run_async(build_dossier(addr))
    if use_cache and dossier.get("geocode_status") != "unavailable":
        geo = dossier.get("geo") or {}
        errors = (dossier.get("raw") or {}).get("errors", {})
        # Let a second pin retry a failed LoD2 load for this address.
        buildings_unavailable = (dossier.get("mode") == "live" and geo.get("state") == "Bayern"
                                 and geo.get("precise") and "buildings" in errors)
        if not buildings_unavailable:
            _LAST_DOSSIERS[(addr, mode_key)] = dossier
    return dossier


def _extract_value(raw_val, flat_item) -> str | list[str] | None:
    if raw_val is None:
        return None
    if isinstance(raw_val, dict):
        kind = raw_val.get("kind")
        if kind == "radio":
            text = raw_val.get("text")
            if text and flat_item and flat_item.options:
                hit = next((o for o in flat_item.options if o.lower() == text.lower()), None)
                return hit or text
            return text
        if kind == "freetext":
            return raw_val.get("text") or None
        if "text" in raw_val:
            return raw_val["text"]
        return None
    if isinstance(raw_val, str):
        return raw_val or None
    if isinstance(raw_val, list):
        return raw_val or None
    return None


@observe(name="site_geo")
def run(ctx: VisitContext) -> AgentOutput:
    if not ctx.address or not ctx.address.strip():
        return AgentOutput()

    if ctx.site_dossier is None:
        ctx.site_dossier = fetch_dossier_sync(ctx.address)
    dossier = ctx.site_dossier
    by_id = {i.id: i for i in ctx.checklist_items}
    by_prefix = {i.id[:8]: i for i in ctx.checklist_items}
    results: list[ItemResult] = []
    flags: list[Flag] = []

    has_other_photos = bool(ctx.photos)
    raw = dossier.get("raw") or {}
    building_match = (raw.get("buildings") or {}).get("match")
    precise_building = (dossier.get("geo") or {}).get("precise") and building_match in {"contains", "solar_box"}

    for ans in dossier.get("items", []):
        raw_iid = ans.get("item_id", "")
        it = by_id.get(raw_iid) or by_prefix.get(raw_iid[:8])
        if it is None:
            continue
        iid = it.id
        ev_list: list[Evidence] = []

        status = ans.get("status", "missing")
        if status == "not_applicable":
            continue
        val = _extract_value(ans.get("value"), it)
        note = ans.get("note") or ""
        conf = float(ans.get("confidence") or 0.0)

        # A matched footprint can explain what to check about the property type, even with no reliable option.
        property_type_hint = it.title == "Property type" and status == "needs_human" and precise_building and note
        if (status == "missing" and val is None) or (it.type == "Image" and val is None) or (
            conf < 0.50 and not (property_type_hint or (ctx.evidence_first and status == "conflict"))
        ):
            continue

        # Format Roof pitch cleanly for field display while preserving full roof plane details in note/Evidence
        if it.title == "Roof pitch" and isinstance(val, str):
            planes = re.findall(
                r"-\s*([A-Za-z]+)\s*\([^)]*\):\s*(\d+)°\s*pitch,\s*(\d+)\s*m²",
                val,
            )
            if planes:
                top_planes = planes[:2]
                pitches = list(dict.fromkeys(f"{p[1]}°" for p in top_planes))
                dirs = " & ".join(p[0] for p in top_planes)
                val = f"{' / '.join(pitches)} ({dirs})"
                plane_summary = ", ".join(f"{d} {deg}° ({m2} m²)" for d, deg, m2 in planes[:5])
                ev_list = [Evidence(type="geo", quote=f"Roof planes: {plane_summary}", source_agent="site_geo")]

        # Prevent false Freetext conflict on "More information about the building" (c492d8da)
        # when roof/electrical agents also annotate that free-text field; expose LoD2 metrics in dossier UI.
        if it.title == "More information about the building" and has_other_photos:
            continue

        if not ev_list:
            for e in ans.get("evidence") or []:
                quote = e.get("quote") or e.get("ref") or note
                ev_list.append(Evidence(type="geo", quote=quote, source_agent="site_geo"))
            if not ev_list and note:
                ev_list.append(Evidence(type="geo", quote=note, source_agent="site_geo"))

        # Map status cleanly onto copilot/schema.py contract
        if status == "filled" and val is not None and conf >= 0.70:
            results.append(
                ItemResult(
                    item_id=iid,
                    value=val,
                    status="filled",
                    confidence=min(1.0, max(0.70, conf)),
                    evidence=ev_list,
                    note=note,
                    source_agent="site_geo",
                )
            )
        elif val is not None or status in ("needs_human", "conflict"):
            hint = note
            if val is not None and f"{val}" not in hint:
                hint = f"Map suggestion: '{val}'. {hint}".strip()
            results.append(
                ItemResult(
                    item_id=iid,
                    value=None if conf < 0.70 or status == "conflict" else val,
                    status="needs_human",
                    confidence=min(0.69, max(0.0, conf)) if conf < 0.70 else conf,
                    evidence=ev_list,
                    note=hint,
                    source_agent="site_geo",
                    candidates=[SourceAnswer(value=val, source_agent="site_geo", tentative=True, evidence=ev_list)]
                    if status != "conflict" and isinstance(val, (str, list)) else [],
                )
            )

        # Heritage protection flag
        if it.title.startswith("Is the building listed") and val == "Yes":
            flags.append(
                Flag(
                    level="high",
                    code="listed_building",
                    text=f"Listed monument detected at {ctx.address}",
                    explanation=note or "Bavarian Monument Registry (BLfD) flagged this address as heritage protected. A monument permit is needed before solar mounting.",
                    item_ids=[iid],
                    evidence=ev_list,
                )
            )

    # Grid operator flag if ambiguous
    grid_fact = (raw.get("grid_operator") or {}).get("fact")
    if grid_fact and grid_fact.get("status") == "needs_human" and grid_fact.get("note"):
        flags.append(
            Flag(
                level="medium",
                code="grid_operator_check",
                text=f"Grid operator: {grid_fact.get('operator') or 'verify VNB'}",
                explanation=re.sub(r"\s+", " ", grid_fact["note"]).strip(),
            )
        )

    return AgentOutput(items=results, flags=flags)
