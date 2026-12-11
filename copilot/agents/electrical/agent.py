"""Electrical agent (owner: Donghyun).

Pipeline (separate steps, each testable):
  1. vision.observe_all   photo -> ElectricalObservation   (LLM, cached; offline = golden labels)
  2. aggregate.aggregate  observations -> visit facts + which photos back each fact   (pure Python)
  3. rules.evaluate       facts -> checklist answers + flags   (copilot/rules/electrical.yaml)
  4. fill_direct          values that are read, not decided: meter number, meter location, photo slots,
                          photo quality check
Every answer / flag carries photo Evidence with the region (box) it came from; copilot/annotate.py draws them.

Checklist items covered: Meter cabinet replacement, Meter change needed?, Meters need merging?, Meter number,
Meter location, Photos of the meter cabinet, Photo of meter 1.8.0 / 2.8.0, Photo of the service connection box,
Photo quality check. Flags: outdated cabinet, main fuse unknown / small, existing wallbox, bad photos.
Never guesses: unreadable -> needs_human / missing + flag.
"""
from __future__ import annotations

from pathlib import Path

from copilot.agents.base import AgentOutput, VisitContext
from copilot.agents.electrical.aggregate import DISPLAY, aggregate, region_refs
from copilot.agents.electrical.schema import ElectricalObservation
from copilot.agents.electrical.vision import observe_all
from copilot.checklist import FlatItem
from copilot.rules.engine import evaluate
from copilot.schema import Evidence, ItemResult, PhotoLabel
from copilot.tracing import observe

ELECTRICAL_CATEGORIES = {"meter_cabinet_open", "meter_reading", "service_connection_box", "existing_wallbox"}


def _by_title(items: list[FlatItem], title: str) -> list[FlatItem]:
    return [i for i in items if i.title == title]


def _photo_ev(files, obs_by_file, tiers=()) -> list[Evidence]:
    """Photo evidence; with tiers, one Evidence per matching region (box) on the photo, else the whole photo."""
    out = []
    for ref in region_refs([obs_by_file[f] for f in files], tiers):
        o = obs_by_file[ref["file"]]
        out.append(Evidence(type="photo", file=o.file, region=ref.get("region"), box=ref.get("box"),
                            quote=ref.get("note") or o.description or None, source_agent="electrical"))
    return out


def fill_direct(ctx: VisitContext, obs: list[ElectricalObservation], facts: dict) -> list[ItemResult]:
    items = ctx.checklist_items
    by_file = {o.file: o for o in obs}
    out: list[ItemResult] = []

    def text_item(title, fact, missing_note):
        for it in _by_title(items, title):
            v = facts.get(fact)
            src = [o.file for o in obs if (o.meter_number if fact == "meter_number" else o.meter_location) == v] if v else []
            out.append(ItemResult(item_id=it.id, value=v, status="filled" if v else "missing",
                                  confidence=0.8 if v else 0.0,
                                  evidence=_photo_ev(src, by_file, DISPLAY if fact == "meter_number" else ()),
                                  note=None if v else missing_note, source_agent="electrical"))

    text_item("Meter number", "meter_number", "Meter number not readable on any photo. Ask for a close-up of the meter.")
    text_item("Meter location", "meter_location", "Meter location not visible from the photos.")

    def slot(title, files, missing_note, unreadable=False, tiers=()):
        for it in _by_title(items, title):
            part = it.parts[0]["id"]
            status = "filled" if files else "missing"
            note = None if files else missing_note
            if files and unreadable:
                status, note = "needs_human", "Photo present but reading / meter number not readable. Retake."
            out.append(ItemResult(item_id=it.id, value={part: files}, status=status, confidence=0.85 if files else 0.0,
                                  evidence=_photo_ev(files, by_file, tiers), note=note, source_agent="electrical"))

    cab = [o.file for o in obs if o.photo_type == "meter_cabinet_open"]
    slot("Photos of the meter cabinet", cab, "No photo of the open meter cabinet.", tiers=[("meter_cabinet",)])
    m180 = [o for o in obs if o.photo_type == "meter_closeup" and o.obis_code in ("1.8.0", None)]
    slot("Photo of meter 1.8.0 (readable meter number and reading)", [o.file for o in m180],
         "No close-up of the meter (1.8.0 reading).", unreadable=bool(m180) and not any(o.meter_reading_kwh for o in m180),
         tiers=DISPLAY)
    m280 = [o.file for o in obs if o.photo_type == "meter_closeup" and o.obis_code == "2.8.0"]
    slot("Photo of meter 2.8.0 (readable meter number and reading)", m280, "No photo of the 2.8.0 (feed-in) register.",
         tiers=DISPLAY)
    hak = [o.file for o in obs if o.photo_type == "service_connection_box"]
    slot("Photo of the service connection box", hak, "No photo of the service connection box.",
         tiers=[("service_connection_box",), ("closed_cover",)])

    # Photo quality check: tick the parts that hold for all electrical photos
    elec = [o for o in obs if o.photo_type != "not_electrical"]
    for it in _by_title(items, "Photo quality check"):
        if not elec:
            continue
        texts = {p["text"]: p for p in it.parts}
        ok, bad = [], []
        checks = [("No distracting reflections", ["reflection"]),
                  ("Correct brightness (adjust the brightness settings)", ["too_dark", "too_bright"]),
                  ("No fingers, shadows or other objects in the picture", ["finger_or_object"])]
        for text, issues in checks:
            hit = [o.file for o in elec if set(issues) & set(o.quality_issues)]
            (bad if hit else ok).append((text, hit))
        if cab and (m180 or hak):
            ok.append(("Important areas photographed from different angles", []))
        value = [t for t, _ in ok if t in texts]
        note = "; ".join(f"Fails '{t}': {', '.join(h)}" for t, h in bad) or None
        out.append(ItemResult(item_id=it.id, value=value, status="filled", confidence=0.7,
                              evidence=_photo_ev(sorted({f for _, h in bad for f in h}), by_file,
                                                 [("glare", "finger_or_object", "obstruction")]), note=note,
                              source_agent="electrical"))
    return out


def _labels(obs: list[ElectricalObservation]) -> list[PhotoLabel]:
    cat = {"meter_cabinet_open": "meter_cabinet_open", "meter_cabinet_closed": "meter_cabinet_open",
           "meter_closeup": "meter_reading", "service_connection_box": "service_connection_box",
           "wallbox": "existing_wallbox", "other_electrical": "other"}
    return [PhotoLabel(file=o.file, category=cat[o.photo_type], description=o.description,
                       quality_issues=list(o.quality_issues), confidence=o.confidence)
            for o in obs if o.photo_type != "not_electrical"]


def annotation_context(obs: list[ElectricalObservation]):
    """For copilot.annotate: every region the vision step saw (grey unless an answer / flag uses it) and the
    photos with nothing electrical on them (banner 'not relevant')."""
    from copilot.annotate import Mark
    context = {o.file: [Mark(r.box, r.label) for r in o.regions] for o in obs if o.regions}
    irrelevant = {o.file for o in obs if o.photo_type == "not_electrical"}
    return context, irrelevant


@observe(name="electrical")
def run(ctx: VisitContext) -> AgentOutput:
    photos = [Path(p) for p in ctx.photos]
    if ctx.photo_labels:  # photo_sorter ran: only look at electrical photos
        keep = {l.file for l in ctx.photo_labels if l.category in ELECTRICAL_CATEGORIES}
        photos = [p for p in photos if p.name in keep]
    obs = observe_all(photos)
    facts, sources = aggregate(obs)
    decided = evaluate("electrical", facts, ctx, sources)
    direct = fill_direct(ctx, obs, facts)
    if not ctx.photo_labels:
        ctx.photo_labels.extend(_labels(obs))
    return AgentOutput(items=decided.items + direct, flags=decided.flags)
