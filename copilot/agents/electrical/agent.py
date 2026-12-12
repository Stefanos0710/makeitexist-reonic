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
from copilot.schema import Evidence, Flag, ItemResult, PhotoLabel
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
    cab_no = next((o for o in obs if o.meter_cabinet_number), None)
    for it in _by_title(items, "Meter cabinet number"):
        out.append(ItemResult(item_id=it.id, value=cab_no.meter_cabinet_number if cab_no else None,
                              status="filled" if cab_no else "missing", confidence=0.8 if cab_no else 0.0,
                              evidence=_photo_ev([cab_no.file], by_file) if cab_no else [],
                              note=None if cab_no else "No cabinet number readable on the photos. Ask for a close-up "
                                                       "of the label on the cabinet.", source_agent="electrical"))
    # Beat 4: the meter photo exists but quality hides the number -> not "missing", the human has to retake it
    blurred = [o for o in unusable_photos(obs) if o.photo_type == "meter_closeup"]
    if blurred and not facts.get("meter_number"):
        for r in out:
            if r.item_id in {i.id for i in _by_title(items, "Meter number")}:
                r.status = "needs_human"
                r.evidence = _photo_ev([o.file for o in blurred], by_file, DISPLAY_PROBLEM)
                r.note = "Meter photo present but not readable (" + ", ".join(
                    sorted({i for o in blurred for i in o.quality_issues})) + "). Please retake."

    def slot(title, files, missing_note, unreadable=False, tiers=()):
        for it in _by_title(items, title):
            part = it.parts[0]["id"]
            status = "filled" if files else "missing"
            note = None if files else missing_note
            if files and unreadable:
                status, note = "needs_human", "Photo present but reading / meter number not readable. Retake."
            out.append(ItemResult(item_id=it.id, value={part: files},
                                  status=status, confidence=0.85 if status == "filled" else 0.0,
                                  evidence=_photo_ev(files, by_file, tiers), note=note, source_agent="electrical"))

    cab = [o.file for o in obs if o.photo_type == "meter_cabinet_open"]
    slot("Photos of the meter cabinet", cab, "No photo of the open meter cabinet.", tiers=[("meter_cabinet",)])
    unusable_names = {o.file for o in blurred}
    for register in ("1.8.0", "2.8.0"):
        shots = [o for o in obs if o.photo_type == "meter_closeup"
                 and (o.obis_code or "1.8.0") == register]
        readable = [o.file for o in shots if o.file not in unusable_names and o.meter_reading_kwh is not None]
        slot(f"Photo of meter {register} (readable meter number and reading)",
             readable or [o.file for o in shots],
             f"No close-up of the meter ({register} reading).", unreadable=bool(shots) and not readable, tiers=DISPLAY)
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
        if cab and (any(o.photo_type == "meter_closeup" and o.obis_code in ("1.8.0", None) for o in obs) or hak):
            ok.append(("Important areas photographed from different angles", []))
        value = [t for t, _ in ok if t in texts]
        note = "; ".join(f"Fails '{t}': {', '.join(h)}" for t, h in bad) or None
        out.append(ItemResult(item_id=it.id, value=value, status="filled", confidence=0.7,
                              evidence=_photo_ev(sorted({f for _, h in bad for f in h}), by_file,
                                                 [("glare", "finger_or_object", "obstruction")]), note=note,
                              source_agent="electrical"))
    return out


UNUSABLE = {"reflection": "Too much glare", "blur": "Too blurry", "too_dark": "Too dark", "too_bright": "Too bright",
            "obstructed": "Partly hidden"}   # first match names the problem: glare is the usual one on meter displays
DISPLAY_PROBLEM = [("glare", "obstruction"), ("meter_display",)]


def unusable_photos(obs: list[ElectricalObservation]) -> list[ElectricalObservation]:
    """Photos whose job failed because of quality: a meter close-up without a readable reading, or a cabinet photo
    where neither board nor fuses can be judged. (A closed cover is not a quality problem: own flag.)"""
    out = []
    for o in obs:
        bad = set(o.quality_issues) & set(UNUSABLE)
        if not bad:
            continue
        if o.photo_type == "meter_closeup" and not o.meter_reading_kwh:
            out.append(o)
        elif o.photo_type == "meter_cabinet_open" and o.board_material == "unknown" and o.fuse_type == "none_visible":
            out.append(o)
    return out


def retake_flags(ctx: VisitContext, obs: list[ElectricalObservation]) -> list[Flag]:
    """Beat 4 of docs/DEMO_WORKFLOW_SPEC.md: one 'please retake' flag per unusable photo, pointing at the problem
    region, linked to the items that photo should have filled."""
    by_file = {o.file: o for o in obs}
    flags = []
    for o in unusable_photos(obs):
        found = [i for i in UNUSABLE if i in o.quality_issues]
        reason = UNUSABLE[found[0]] + (f" ({', '.join(found)})" if len(found) > 1 else "")
        if o.photo_type == "meter_closeup":
            register = o.obis_code or "1.8.0"
            what, titles = "to read the meter number", ["Meter number", f"Photo of meter {register} (readable meter number and reading)"]
            why = ("The grid operator registration needs the exact meter number and reading. Digits are never "
                   "guessed: retake straight on, without flash, so no reflection covers the display.")
        else:
            what, titles = "to judge the meter cabinet", ["Meter cabinet replacement", "Photos of the meter cabinet"]
            why = ("Whether the cabinet must be replaced (board, fuses, free meter place) can't be judged on this "
                   "photo. Retake with the door open, the whole cabinet in the frame and enough light.")
        ids = [i.id for t in titles for i in _by_title(ctx.checklist_items, t)]
        flags.append(Flag(level="high", code="retake_photo", text=f"{reason} {what}: please retake this photo.",
                          explanation=why, item_ids=ids, evidence=_photo_ev([o.file], by_file, DISPLAY_PROBLEM)))
    return flags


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
    labels = list(ctx.photo_labels)   # snapshot: other agents append to ctx.photo_labels in parallel
    if labels:  # skip only photos the photo_sorter explicitly put in a non-electrical category
        known = {l.file for l in labels}
        mine = {l.file for l in labels if l.category in ELECTRICAL_CATEGORIES}
        photos = [p for p in photos if p.name not in known or p.name in mine]
    obs = observe_all(photos)
    # quality is checked twice (sorter + our own vision call): a problem either of them saw counts
    sorter_issues = {l.file: set(l.quality_issues) for l in labels}
    allowed = set(ElectricalObservation.model_fields["quality_issues"].annotation.__args__[0].__args__)
    obs = [o.model_copy(update={"quality_issues": sorted(set(o.quality_issues) | (sorter_issues.get(o.file, set()) & allowed))})
           for o in obs]
    facts, sources = aggregate(obs)
    decided = evaluate("electrical", facts, ctx, sources)
    direct = fill_direct(ctx, obs, facts)
    have = {l.file for l in ctx.photo_labels}
    ctx.photo_labels.extend(l for l in _labels(obs) if l.file not in have)
    return AgentOutput(items=decided.items + direct, flags=decided.flags + retake_flags(ctx, obs))
