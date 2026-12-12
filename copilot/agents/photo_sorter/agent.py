"""Photo sorter + quality check (owner: Donghyun). Step 1 of the pipeline, before the domain agents:

  every photo -> category + quality issues (one vision call per photo, cached; offline: data/images/LABELS.csv)
              -> ctx.photo_labels (+ the checklist Image slots it belongs to)

Domain agents (electrical, roof) read ctx.photo_labels to pick their photos and fill their own slots. The sorter
itself fills only the photo slots no domain agent owns (heating, heat pump locations, wall penetrations,
scaffolding) and asks for a retake when such a photo is unusable (spec beat 4: blur / glare / too dark).
It also answers "How is hot water supplied?" from what the photos show (rules/heating.yaml).
"""
from __future__ import annotations

import base64
import csv
import json
import os
import sys
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from copilot.agents.base import AgentOutput, VisitContext
from copilot.agents.photo_sorter.prompt import SYSTEM, USER
from copilot.agents.photo_sorter.schema import PhotoSort
from copilot.demo_photos import beaver_tail_sort
from copilot.rules.engine import evaluate
from copilot.schema import Evidence, Flag, ItemResult, PhotoLabel
from copilot.tracing import VISION_MODEL, observe

CATEGORIES = list(PhotoSort.model_fields["category"].annotation.__args__)
LABELS = Path("data/images/LABELS.csv")
CACHE = Path("out/cache/photo_sorter")
MODEL = os.getenv("OPENAI_SORTER_MODEL") or VISION_MODEL

# category -> (Image item title, part title or None = first part)
SLOTS = {
    "roof_overview": ("Photos of the roof surfaces", "Roof surfaces to cover"),
    "roof_tile": ("Photo of a roof tile", None),
    "roof_asbestos_fibre_cement": ("Photo of a roof tile", None),
    "meter_cabinet_open": ("Photos of the meter cabinet", None),
    "meter_reading": ("Photo of meter 1.8.0 (readable meter number and reading)", None),
    "service_connection_box": ("Photo of the service connection box", None),
    "solar_thermal": ("Photos of the solar thermal system", None),
    "heating_system": ("Photos of the current heating system", "Current heating system"),
    "hot_water_tank": ("Photos of the current heating system", "Current heating system"),
    "hot_water_heater": ("Photos of the current heating system", "Current heating system"),
    "heating_nameplate": ("Photos of the current heating system", "Nameplate of the current heating system"),
    "hp_indoor_location": ("Location of the new heat pump's indoor unit", None),
    "hp_outdoor_location": ("Heat pump location outdoors", None),
    "wall_penetration_inside": ("Wall penetration, inside", None),
    "wall_penetration_outside": ("Wall penetration, outside", None),
    "scaffolding_area": ("Scaffolding area", None),
}
# slots a domain agent fills itself (two agents filling the same slot differently would be a false conflict)
OWNED_BY_AGENTS = {"roof_overview", "roof_tile", "roof_asbestos_fibre_cement", "meter_cabinet_open", "meter_reading",
                   "service_connection_box", "solar_thermal"}
UNUSABLE = {"blur": "Too blurry", "reflection": "Too much glare", "too_dark": "Too dark", "too_bright": "Too bright"}


def _data_url(path: Path) -> str:
    return "data:image/jpeg;base64," + base64.b64encode(path.read_bytes()).decode()


def offline() -> bool:
    return os.getenv("SORTER_OFFLINE") == "1" or not os.getenv("OPENAI_API_KEY")


def load_labels() -> dict[str, PhotoSort]:
    """Hand labels for all 48 photos (offline mode + eval), plus our generated test photos (copilot/synthetic.py)."""
    from copilot.synthetic import sorter_labels
    out = sorter_labels()
    if not LABELS.exists():
        return out
    for r in csv.DictReader(LABELS.open()):
        issues = [i for i in (r.get("quality_issues") or "").split(";") if i]
        out[r["file"]] = PhotoSort(file=r["file"], category=r["category"], quality_issues=issues,
                                   description=r.get("description", ""), confidence=0.9,
                                   hot_water=r.get("hot_water") or "none")
    return out


@observe(name="photo_sorter.vision", as_type="generation")
def sort_photo(path: Path, model: str | None = None) -> PhotoSort:
    from copilot.tracing import openai

    resp = openai.OpenAI().responses.parse(
        model=model or MODEL,
        instructions=SYSTEM,
        input=[{"role": "user", "content": [
            {"type": "input_text", "text": USER.format(file=path.name)},
            {"type": "input_image", "image_url": _data_url(path), "detail": "low"},   # category needs no detail
        ]}],
        text_format=PhotoSort,
    )
    s = resp.output_parsed
    if s is None:
        raise ValueError(f"no parsed output (status={getattr(resp, 'status', '?')})")
    s.file = path.name
    return s


def sort_all(photos: list[Path], use_cache: bool | None = None) -> list[PhotoSort]:
    """Run vision sorting over photos, reusing disk cache only when COPILOT_CACHE=1 or use_cache=True."""
    if use_cache is None:
        use_cache = os.getenv("COPILOT_CACHE") == "1"
    if offline():
        labels = load_labels()
        return [
            beaver_tail_sort(p) or labels.get(p.name) or PhotoSort(file=p.name, category="other", confidence=0.0)
            for p in photos
        ]
    import hashlib
    version = hashlib.sha1((SYSTEM + USER + json.dumps(PhotoSort.model_json_schema(), sort_keys=True)).encode()).hexdigest()[:8]
    cache = CACHE / f"{MODEL.replace('/', '_')}-{version}"
    if use_cache:
        cache.mkdir(parents=True, exist_ok=True)

    def one(p: Path) -> PhotoSort:
        demo = beaver_tail_sort(p)
        if demo is not None:
            return demo
        c = cache / f"{p.name}.json"
        if use_cache and c.exists():
            return PhotoSort(**json.loads(c.read_text()))
        try:
            s = sort_photo(p)
        except Exception as e:  # noqa: BLE001  unsorted photo: every agent still looks at it
            print(f"[photo_sorter] failed on {p.name}: {e}", file=sys.stderr)
            return PhotoSort(file=p.name, category="other", confidence=0.0, description=f"sorting failed: {type(e).__name__}")
        if use_cache:
            c.write_text(s.model_dump_json(indent=2))
        return s

    with ThreadPoolExecutor(max_workers=8) as ex:
        return list(ex.map(one, photos))


def _slot_parts(items, category: str) -> list[tuple[str, str]]:
    """-> [(item_id, part_id)] for every checklist item this category's photos belong to."""
    if category not in SLOTS:
        return []
    title, part_title = SLOTS[category]
    out = []
    for it in items:
        if it.title == title and it.parts:
            part = next((p for p in it.parts if p.get("title") == part_title), it.parts[0])
            out.append((it.id, part["id"]))
    return out


HEATING = {"heating_system", "heating_nameplate", "hot_water_tank", "hot_water_heater"}


def hot_water_facts(sorted_: list[PhotoSort]) -> tuple[dict, dict[str, list[str]]]:
    """Per-photo hot_water -> facts for rules/heating.yaml (+ which photos back each fact)."""
    tank = [s.file for s in sorted_ if s.hot_water == "storage_tank" or s.category == "hot_water_tank"]
    heater = [s.file for s in sorted_ if s.hot_water == "instantaneous_heater" or s.category == "hot_water_heater"]
    heating = [s.file for s in sorted_ if s.category in HEATING]
    facts = {"hot_water_tank_seen": bool(tank), "instantaneous_heater_seen": bool(heater),
             "heating_photos": bool(heating or tank or heater)}
    return facts, {"hot_water_tank_seen": tank, "instantaneous_heater_seen": heater, "heating_photos": heating}


@observe(name="photo_sorter")
def run(ctx: VisitContext) -> AgentOutput:
    sorted_ = sort_all([Path(p) for p in ctx.photos])
    labels = []
    for s in sorted_:
        if s.confidence == 0.0 and s.category == "other":
            continue   # unknown / failed: leave it unlabelled so every agent still looks at it
        labels.append(PhotoLabel(file=s.file, category=s.category, description=s.description,
                                 slot_ids=[pid for _, pid in _slot_parts(ctx.checklist_items, s.category)],
                                 quality_issues=list(s.quality_issues), confidence=s.confidence))
    ctx.photo_labels[:] = labels

    # fill the photo slots nobody else owns: {item_id: {part_id: [files]}}
    slots: dict[str, dict[str, list[str]]] = defaultdict(lambda: defaultdict(list))
    ev: dict[str, list[Evidence]] = defaultdict(list)
    for s in sorted_:
        if s.category in OWNED_BY_AGENTS:
            continue
        for iid, pid in _slot_parts(ctx.checklist_items, s.category):
            slots[iid][pid].append(s.file)
            ev[iid].append(Evidence(type="photo", file=s.file, quote=s.description or None, source_agent="photo_sorter"))
    unusable = {s.file for s in sorted_ if any(i in UNUSABLE for i in s.quality_issues)}
    items = []
    for iid, parts in slots.items():
        files = [f for v in parts.values() for f in v]
        if all(f in unusable for f in files):   # AGENTS.md: unusable photo -> retake flag + item needs_human
            items.append(ItemResult(item_id=iid, value={k: sorted(v) for k, v in parts.items()}, status="needs_human",
                                    confidence=0.85, evidence=ev[iid], source_agent="photo_sorter",
                                    note="Photo unusable (see the retake request): please retake it."))
        else:
            items.append(ItemResult(item_id=iid, value={k: sorted(v) for k, v in parts.items()}, status="filled",
                                    confidence=0.85, evidence=ev[iid], source_agent="photo_sorter"))

    flags = []
    for s in sorted_:
        bad = [i for i in UNUSABLE if i in s.quality_issues]
        if bad and s.category not in OWNED_BY_AGENTS and s.category in SLOTS:
            title = SLOTS[s.category][0]
            flags.append(Flag(level="high", code="retake_photo",
                              explanation="The technician plans the installation from this photo. Retake it sharp, "
                                          "with enough light and the whole subject in the frame.",
                              text=f"{UNUSABLE[bad[0]]}: please retake the photo for '{title}'.",
                              item_ids=[iid for iid, _ in _slot_parts(ctx.checklist_items, s.category)],
                              evidence=[Evidence(type="photo", file=s.file, quote=s.description or None,
                                                 source_agent="photo_sorter")]))

    # "How is hot water supplied?" from the photos (rules/heating.yaml)
    facts, sources = hot_water_facts(sorted_)
    hw = evaluate("heating", facts, ctx, sources)
    return AgentOutput(items=items + hw.items, flags=flags + hw.flags)
