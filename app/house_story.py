"""The house sequence: map one visit's facts to shots (stock clip / Reonic sample photo / our illustration) with
spec callouts. Every callout carries its source quote; a fact that wasn't said produces no callout.

  story = build(visit, transcript, result, facts)   -> dict, written to app/static/visits/<visit>/house.json
Rendered by app/static/house/index.html (VaxVerify-style). Media list: app/static/house/SOURCES.md.
"""
from __future__ import annotations

import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
H = "/app/static/house/"
STOCK, SAMPLE, ILLU = "STOCK FOOTAGE · ILLUSTRATIVE", "REONIC SAMPLE PHOTO", "ILLUSTRATION · ELEVENLABS"

TILE_MEDIA = {   # roof tile type -> (media, kind, credit chip)
    "frankfurt pan tile": (H + "reonic/tile_frankfurt.jpg", "img", SAMPLE),
    "beaver tail": (H + "reonic/tile_beaver.jpg", "img", SAMPLE),
    "pantile": (H + "clips/roof.mp4", "video", STOCK),
    "flat tile": (H + "reonic/tile_interlocking.jpg", "img", SAMPLE),
    "corrugated fibre cement": (H + "reonic/roof_asbestos.jpg", "img", SAMPLE),
    "metal": (H + "clips/metalroof.mp4", "video", STOCK),
    "flat roof": (H + "reonic/roof_flat_gravel.jpg", "img", SAMPLE),
}
TILE_COMPARE = [("Beaver tail", H + "reonic/tile_beaver.jpg"), ("Pantile", H + "clips/roof.mp4"),
                ("Frankfurt pan", H + "reonic/tile_frankfurt.jpg"), ("Interlocking / flat", H + "reonic/tile_interlocking.jpg"),
                ("Fibre cement ⚠", H + "reonic/roof_asbestos.jpg"), ("Metal", H + "clips/metalroof.mp4")]


def _seg_meta(transcript: dict, ev) -> str:
    segs = (transcript or {}).get("segments", [])
    if ev.type == "transcript" and ev.segment is not None and ev.segment < len(segs):
        t = int(segs[ev.segment].get("timeSeconds") or 0)
        return f"{t // 60:02d}:{t % 60:02d} · {segs[ev.segment].get('speaker', '')}"
    return "before-you-leave call" if ev.type == "voice_note" else ev.type


def build(visit: str, transcript: dict, result, facts) -> dict:
    """result: ChecklistOutput (voice items merged); facts: BuildingFacts or None."""
    by_title = {}
    from copilot.checklist import flatten, load_checklist
    titles = {i.id: i.title for i in flatten(load_checklist(ROOT / "data/checklist.example.en.json"))}
    for iid, r in result.items.items():
        by_title.setdefault(titles.get(iid, iid), r)

    def item(title):        # -> (value text, status, quote, meta) or None
        r = by_title.get(title)
        if not r or r.value in (None, "", [], {}):
            return None
        val = ", ".join(r.value) if isinstance(r.value, list) else str(r.value)
        ev = r.evidence[0] if r.evidence else None
        return val, r.status, (ev.quote if ev else ""), (_seg_meta(transcript, ev) if ev else "")

    def fact(name, unit="", fmt="{:g}"):
        f = getattr(facts, name, None) if facts else None
        if f is None or getattr(f, "value", None) is None:
            return None
        return fmt.format(f.value) + unit, f.quote

    def chip(text, quote="", meta="", status="filled", warn=False):
        return {"text": text, "quote": quote, "meta": meta, "status": "warn" if warn else status}

    shots = []
    name = (transcript or {}).get("meetingName", visit)
    shots.append({"id": "visit", "tab": "Visit", "media": H + "clips/people.mp4", "kind": "video", "credit": STOCK,
                  "title": "The <em>visit.</em>", "chips": [chip(name), chip(f"{len((transcript or {}).get('segments', []))} moments recorded")]})

    c = []
    if (f := fact("floors_above_ground", " floors")):
        c.append(chip(f[0], f[1]))
    if facts and facts.roof_orientation != "unknown":
        c.append(chip(f"Roof {facts.roof_orientation}", facts.roof_orientation_quote))
    if (it := item("Ownership")):
        c.append(chip(it[0], it[2], it[3], it[1]))
    shots.append({"id": "outside", "tab": "Outside", "media": H + "clips/outside.mp4", "kind": "video", "credit": STOCK,
                  "title": "The <em>house.</em>", "chips": c})

    tile = facts.roof_tile_type if facts else "unknown"
    if tile in TILE_MEDIA:
        m, kind, credit = TILE_MEDIA[tile]
        c = [chip(tile.title(), facts.roof_tile_quote)]
        if tile == "corrugated fibre cement":
            c.append(chip("Possible asbestos — inspect before mounting", warn=True))
        if (it := item("Roof pitch")):
            c.append(chip(f"Pitch {it[0]}", it[2], it[3], it[1]))
        shots.append({"id": "tiles", "tab": "Roof tiles", "media": m, "kind": kind, "credit": credit,
                      "title": "Roof <em>tiles.</em>", "chips": c,
                      "compare": [{"label": l, "media": u, "on": l.lower().startswith(tile.split()[0])} for l, u in TILE_COMPARE]})

    c = []
    for n, label in [("dormers", "Dormers"), ("skylight", "Skylight"), ("antenna", "Antenna"), ("chimney", "Chimney")]:
        f = getattr(facts, n, None) if facts else None
        if f is not None and f.present:
            c.append(chip(f"{label} — plan around it", f.quote))
    if c:
        shots.append({"id": "obstacles", "tab": "Obstacles", "media": H + "reonic/roof_dormer_dish.jpg", "kind": "img",
                      "credit": SAMPLE, "title": "Roof <em>obstacles.</em>", "chips": c})

    c = []
    if (it := item("Desired system size in kWp")):
        c.append(chip(f"Wish {it[0]}", it[2], it[3], it[1]))
    for t in ["Existing PV system (incl. balcony solar)", "Is there a solar thermal system?"]:
        if (it := item(t)):
            c.append(chip(f"{t.split('(')[0].replace('Is there a ', '').rstrip('? ')}: {it[0]}", it[2], it[3], it[1]))
    shots.append({"id": "after", "tab": "After", "media": H + "clips/after.mp4", "kind": "video", "credit": STOCK,
                  "title": "After <em>installation.</em>", "chips": c})

    if facts and facts.scaffold_notes:
        shots.append({"id": "scaffold", "tab": "Scaffold", "media": H + "clips/scaffold.mp4", "kind": "video",
                      "credit": STOCK, "title": "Scaffold<em>ing.</em>", "chips": [chip(facts.scaffold_notes, facts.scaffold_quote)]})

    c = []
    if facts and facts.heating_type != "unknown":
        c.append(chip(facts.heating_type.title(), facts.heating_quote))
    if (it := item("How is hot water supplied?")):
        c.append(chip(f"Hot water: {it[0]}", it[2], it[3], it[1]))
    elif (r := by_title.get("How is hot water supplied?")) and r.status == "conflict":
        c.append(chip("Hot water: two answers — check", status="conflict"))
    heat_img = H + ("reonic/oil_boiler.jpg" if facts and facts.heating_type == "oil boiler" else "reonic/heating_tank.jpg")
    shots.append({"id": "heating", "tab": "Heating", "media": heat_img, "kind": "img", "credit": SAMPLE,
                  "title": "Heating + <em>hot water.</em>", "chips": c,
                  "compare": [{"label": "Storage tank", "media": H + "reonic/heating_tank.jpg",
                               "on": "tank" in (item("How is hot water supplied?") or ("",))[0].lower()},
                              {"label": "Instantaneous heater", "media": H + "reonic/sink_heater.jpg",
                               "on": "instantaneous" in (item("How is hot water supplied?") or ("",))[0].lower()}]})

    c = []
    if (f := fact("passage_door_width_cm")) and (g := fact("passage_door_height_cm")):
        c.append(chip(f"Door {f[0]} × {g[0]} cm", f[1]))
    ce, tk = fact("room_ceiling_height_m", " m", "{:.2f}"), fact("tank_required_height_m", " m", "{:.2f}")
    if ce:
        c.append(chip(f"Ceiling {ce[0]}", ce[1]))
    if ce and tk and facts.tank_required_height_m.value > facts.room_ceiling_height_m.value:
        c.append(chip(f"Standard tank {tk[0]} > ceiling → low tank", tk[1], warn=True))
    if c:
        shots.append({"id": "basement", "tab": "Basement", "media": H + "reonic/hp_indoor.jpg", "kind": "img",
                      "credit": SAMPLE, "title": "Boiler <em>room.</em>", "chips": c})

    nd = fact("neighbour_distance_m", " m")
    near = bool(nd) and facts.neighbour_distance_m.value < 5
    shots.append({"id": "heatpump", "tab": "Heat pump", "media": H + ("reonic/hp_outdoor_narrow.jpg" if near else "reonic/hp_outdoor.jpg"),
                  "kind": "img", "credit": SAMPLE, "title": "Heat pump <em>outside.</em>",
                  "chips": ([chip(f"{nd[0]} to the neighbour" + (" — noise check" if near else ""), nd[1], warn=near)] if nd else [])})

    c = []
    if facts and facts.meter_cabinet != "unknown":
        c.append(chip("Meter cabinet: " + facts.meter_cabinet, facts.meter_cabinet_quote, warn=facts.meter_cabinet.startswith("old")))
    if (f := fact("active_meters", " active meters", "{:.0f}")):
        c.append(chip(f[0] + (" → merge" if facts.active_meters.value > 1 else ""), f[1]))
    old = facts is not None and facts.meter_cabinet.startswith("old")
    shots.append({"id": "meter", "tab": "Meter", "media": H + ("reonic/meter_old.jpg" if old else "reonic/meter_new.jpg"),
                  "kind": "img", "credit": SAMPLE, "title": "Meter <em>cabinet.</em>", "chips": c,
                  "compare": [{"label": "Old · screw fuses", "media": H + "reonic/meter_old.jpg", "on": old},
                              {"label": "Wooden board", "media": H + "reonic/meter_wooden.jpg", "on": False},
                              {"label": "Modern", "media": H + "reonic/meter_new.jpg", "on": facts is not None and facts.meter_cabinet == "modern"}]})

    story = {"visit": visit, "name": name, "shots": shots}
    try:                                  # spoken voice-over per shot (ElevenLabs), cached by content hash
        from app.house_voice import narrate
        narrate(story)
    except Exception:  # noqa: BLE001  the sequence still plays with captions only
        pass
    out = ROOT / "app/static/visits" / visit / "house.json"
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(story, indent=1, ensure_ascii=False), encoding="utf-8")
    return story
