"""Lena as on-site GUIDE: photo coaching (what / why / how per checklist photo slot), blur & glare retakes, notes
summary, gaps and next steps. Builds on the team's project API (copilot/api/app.py): photos still go through
/api/projects/{pid}/ingest (photo_sorter → agents → crosscheck); this module only READS project state.

  GET  /api/projects/{pid}/guide/state?role=sales|home&lang=en|de   route-ordered photo tasks + open items + progress
  GET  /api/projects/{pid}/guide/slot/{item_id}?lang=               result for one slot after a photo (ok / retake + why)
  POST /api/projects/{pid}/guide/summary  {role, lang}               notes summary, what's missing, next steps

Never invents values: summaries/next steps only use the project's own notes and open checklist items.
"""
from __future__ import annotations

import json
import os
import re

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from copilot.visit_workflow import AUTOMATIC_CHECK_ITEMS

router = APIRouter()

# route stops: outside → roof → heating/basement → meter → paperwork (nobody walks back and forth)
STOPS = {"outside": 0, "roof": 1, "heating": 2, "meter": 3, "paper": 4}
STOP_NAMES = {"en": {"outside": "Outside", "roof": "Roof", "heating": "Heating & basement", "meter": "Meter cabinet",
                     "paper": "Paperwork"},
              "de": {"outside": "Außen", "roof": "Dach", "heating": "Heizung & Keller", "meter": "Zählerschrank",
                     "paper": "Unterlagen"}}

# slot title → (stop, why, how for the salesperson, how for the homeowner) — EN and DE. Safety lives in "how".
HINTS: dict[str, dict] = {
    "Photos of the roof surfaces": dict(stop="roof",
        en=("Shows usable area, obstacles and condition for the panel layout.", "Each roof face from the ground or a window — never climb the roof. Include dormers, skylights, chimney.", "Photograph each side of the roof from the garden or a window. Please don't climb up."),
        de=("Zeigt Fläche, Hindernisse und Zustand für die Modulplanung.", "Jede Dachfläche vom Boden oder Fenster aus — nie aufs Dach steigen. Gauben, Fenster, Kamin mit drauf.", "Fotografieren Sie jede Dachseite vom Garten oder Fenster aus. Bitte nicht aufs Dach steigen.")),
    "Photo of a roof tile": dict(stop="roof",
        en=("The tile type decides the mounting hooks.", "Close-up of one tile, sharp, from a window or a spare tile on the ground.", "If you can see one tile up close (window or a spare one), take a sharp close-up."),
        de=("Der Ziegeltyp bestimmt die Dachhaken.", "Nahaufnahme eines Ziegels, scharf — vom Fenster aus oder ein Ersatzziegel am Boden.", "Wenn Sie einen Ziegel aus der Nähe sehen (Fenster oder Ersatzziegel), machen Sie eine scharfe Nahaufnahme.")),
    "Photos of the solar thermal system": dict(stop="roof",
        en=("Existing collectors change the layout and the hot-water plan.", "Collectors on the roof plus the storage/controller in the basement.", "If there are solar panels for hot water on the roof, photograph them."),
        de=("Vorhandene Kollektoren ändern Belegung und Warmwasser-Plan.", "Kollektoren auf dem Dach plus Speicher/Regler im Keller.", "Falls Solarkollektoren für Warmwasser auf dem Dach sind, fotografieren Sie sie.")),
    "Heat pump location outdoors": dict(stop="outside",
        en=("Distance to neighbours decides noise rules.", "Where the outdoor unit would stand, including the neighbour's house if close.", "Photograph the spot in the garden where the heat pump could stand, with the neighbour's house if it's close."),
        de=("Der Abstand zum Nachbarn entscheidet über Schallschutz.", "Aufstellort der Außeneinheit, mit Nachbarhaus wenn nah.", "Fotografieren Sie die Stelle im Garten für die Wärmepumpe, mit dem Nachbarhaus wenn es nah ist.")),
    "Wall penetration, outside": dict(stop="outside",
        en=("Pipes go through this wall.", "Outside wall where the pipes would enter, about one metre wide.", "Photograph the outside wall where pipes could go into the house."),
        de=("Hier gehen die Leitungen durch die Wand.", "Außenwand, wo die Leitungen eintreten, ca. ein Meter Ausschnitt.", "Fotografieren Sie die Außenwand, wo Leitungen ins Haus könnten.")),
    "Photos of the current heating system": dict(stop="heating",
        en=("Type, age and size of the old heating decide the heat pump.", "The whole boiler, then the nameplate close-up (sharp, readable).", "Photograph the whole heating, then the sticker with the model and year."),
        de=("Typ, Alter und Leistung der Heizung bestimmen die Wärmepumpe.", "Den ganzen Kessel, dann das Typenschild nah (scharf, lesbar).", "Fotografieren Sie die ganze Heizung und dann das Typenschild mit Modell und Baujahr.")),
    "Location of the new heat pump's indoor unit": dict(stop="heating",
        en=("The indoor unit and tank need floor space and ceiling height.", "The free space where it goes, with ceiling and door visible.", "Photograph the free space next to the heating, with the ceiling and door in the picture."),
        de=("Inneneinheit und Speicher brauchen Platz und Deckenhöhe.", "Freie Fläche für die Einheit, Decke und Tür sichtbar.", "Fotografieren Sie den freien Platz neben der Heizung, mit Decke und Tür im Bild.")),
    "Wall penetration, inside": dict(stop="heating",
        en=("Inside end of the pipe route.", "Inside wall where the pipes come through.", "Photograph the inside wall where pipes could come through."),
        de=("Innenseite der Leitungsführung.", "Innenwand, wo die Leitungen durchkommen.", "Fotografieren Sie die Innenwand, wo Leitungen durchkommen könnten.")),
    "Photos of the meter cabinet": dict(stop="meter",
        en=("Decides whether PV can be connected or the cabinet must be replaced.", "Whole cabinet with the door open, from about one metre, no flash glare. Don't remove covers — that's for the electrician.", "Open the cabinet door and photograph the whole cabinet from about one metre. Please don't take any covers off."),
        de=("Entscheidet, ob PV angeschlossen werden kann oder der Schrank ersetzt werden muss.", "Ganzer Schrank mit offener Tür, ca. ein Meter Abstand, ohne Blitz-Reflexion. Keine Abdeckungen abnehmen — das macht der Elektriker.", "Öffnen Sie die Schranktür und fotografieren Sie den ganzen Schrank aus etwa einem Meter. Bitte keine Abdeckungen abnehmen.")),
    "Photo of meter 1.8.0 (readable meter number and reading)": dict(stop="meter",
        en=("The meter number is needed for the grid registration.", "Close-up of the meter: number and reading must be readable — hold steady, no flash.", "Photograph the meter up close so the number is readable. Hold the phone steady, no flash."),
        de=("Die Zählernummer braucht der Netzbetreiber.", "Nahaufnahme des Zählers: Nummer und Stand lesbar — ruhig halten, kein Blitz.", "Fotografieren Sie den Zähler aus der Nähe, so dass die Nummer lesbar ist. Ruhig halten, ohne Blitz.")),
    "Photo of meter 2.8.0 (readable meter number and reading)": dict(stop="meter",
        en=("Second (feed-in) meter, if there is one.", "Same as the first meter: number and reading readable.", "If there's a second meter, photograph it the same way."),
        de=("Zweiter (Einspeise-)Zähler, falls vorhanden.", "Wie beim ersten Zähler: Nummer und Stand lesbar.", "Falls es einen zweiten Zähler gibt, fotografieren Sie ihn genauso.")),
    "Photo of the service connection box": dict(stop="meter",
        en=("Main fuse size limits the PV and heat pump.", "The house connection box with its label. If it's sealed or behind a cover, don't open it — flag it for the electrician.", "If you can see the grey main connection box, photograph its label. Don't open anything."),
        de=("Die Hauptsicherung begrenzt PV und Wärmepumpe.", "Hausanschlusskasten mit Beschriftung. Verplombt oder abgedeckt: nicht öffnen — für den Elektriker vermerken.", "Wenn Sie den grauen Hausanschlusskasten sehen, fotografieren Sie die Beschriftung. Bitte nichts öffnen.")),
    "Photo or file of the power of attorney": dict(stop="paper",
        en=("Needed to register the system in the customer's name.", "The signed power of attorney, flat and fully in frame.", "If you have the signed power of attorney, photograph it flat on a table."),
        de=("Nötig für die Anmeldung im Namen des Kunden.", "Unterschriebene Vollmacht, flach und vollständig im Bild.", "Wenn Sie die unterschriebene Vollmacht haben, fotografieren Sie sie flach auf dem Tisch.")),
}
ISSUE_TEXT = {"en": {"blur": "it's blurry", "blurry": "it's blurry", "glare": "there's glare on it", "reflection": "there's a reflection",
                     "finger": "a finger is in the picture", "finger_or_object": "something covers part of it",
                     "obstruction": "something blocks the view", "obstructed": "something blocks the view", "too_dark": "it's too dark", "dark": "it's too dark",
                     "cropped": "part of it is cut off", "wrong_subject": "it shows something else"},
              "de": {"blur": "es ist unscharf", "blurry": "es ist unscharf", "glare": "es spiegelt", "reflection": "es spiegelt",
                     "finger": "ein Finger ist im Bild", "finger_or_object": "etwas verdeckt einen Teil",
                     "obstruction": "etwas verdeckt die Sicht", "obstructed": "etwas verdeckt die Sicht", "too_dark": "es ist zu dunkel", "dark": "es ist zu dunkel",
                     "cropped": "ein Teil ist abgeschnitten", "wrong_subject": "es zeigt etwas anderes"}}
FIX = {"en": "Hold the phone steady (lean on a wall), no flash, a bit closer — and try again.",
       "de": "Halten Sie das Handy ruhig (an die Wand lehnen), ohne Blitz, etwas näher — und noch einmal."}


def _project(pid: str):
    from copilot.api import app as core   # lazy: avoids a circular import
    return core._get(pid)


def _lang(lang: str) -> str:
    return "de" if (lang or "").lower().startswith("de") else "en"


def _slot_photos(state: dict, item: dict) -> list[dict]:
    parts = set(item.get("parts", {}).keys())
    return [l for l in state.get("photo_labels", []) if parts & set(l.get("slot_ids") or [])]


def _retake_files(state: dict, item_id: str | None = None) -> dict[str, list[str]]:
    """photo file → open retake flag. With item_id: only flags raised for that item (or for no item in particular);
    another agent's retake for a different item (e.g. roof condition) must not block this photo task."""
    out: dict[str, list[str]] = {}
    for f in state.get("checklist", {}).get("flags", []):
        ids = f.get("item_ids") or []
        if item_id and ids and item_id not in ids:
            continue
        if f.get("code") == "retake_photo" and not f.get("acknowledged"):
            for e in f.get("evidence", []):
                if e.get("file"):
                    out.setdefault(e["file"], [])
    return out


TITLE_DE = {   # German names of the photo tasks (the checklist template is English)
    "Heat pump location outdoors": "Aufstellort Wärmepumpe (außen)",
    "Wall penetration, outside": "Wanddurchbruch außen",
    "Photos of the roof surfaces": "Fotos der Dachflächen",
    "Photo of a roof tile": "Foto eines Dachziegels",
    "Photos of the solar thermal system": "Fotos der Solarthermie",
    "Photos of the current heating system": "Fotos der aktuellen Heizung",
    "Location of the new heat pump's indoor unit": "Platz für die Inneneinheit",
    "Wall penetration, inside": "Wanddurchbruch innen",
    "Photo of the service connection box": "Foto des Hausanschlusskastens",
    "Photos of the meter cabinet": "Fotos des Zählerschranks",
    "Photo of meter 1.8.0 (readable meter number and reading)": "Foto Zähler 1.8.0 (Zählernummer und Stand lesbar)",
    "Photo of meter 2.8.0 (readable meter number and reading)": "Foto Zähler 2.8.0 (Zählernummer und Stand lesbar)",
    "Photo or file of the power of attorney": "Foto der Vollmacht",
}


def _slot(state: dict, item: dict, lang: str, role: str) -> dict:
    h = HINTS.get(item["title"], dict(stop="outside", en=("", "Take a clear photo.", "Take a clear photo."),
                                      de=("", "Ein klares Foto machen.", "Ein klares Foto machen.")))
    why, how_sales, how_home = h[lang]
    photos = _slot_photos(state, item)
    retakes = _retake_files(state, item["id"])
    good = [p for p in photos if not p.get("quality_issues") and p["file"] not in retakes]
    bad = [p for p in photos if p.get("quality_issues") or p["file"] in retakes]
    status = "done" if good or (item.get("status") == "filled" and not bad) else ("retake" if bad else "open")
    issues = sorted({i for p in bad for i in (p.get("quality_issues") or [])})
    first_part = next(iter(item.get("parts", {}).keys()), "")
    return {"item_id": item["id"], "part_id": first_part, "title": item["title"],
            "label": TITLE_DE.get(item["title"], item["title"]) if lang == "de" else item["title"],
            "required": item.get("required"),
            "section": item.get("section"), "stop": h["stop"], "stop_name": STOP_NAMES[lang][h["stop"]], "why": why,
            "how": how_home if role == "home" else how_sales, "status": status, "issues": issues,
            "issues_text": [ISSUE_TEXT[lang].get(i, i.replace("_", " ")) for i in issues],
            "photos": [p["file"] for p in photos]}


def build_state(state: dict, role: str = "sales", lang: str = "en") -> dict:
    lang = _lang(lang)
    role = "home" if role == "home" else "sales"
    items = state.get("checklist", {}).get("items", [])
    seen, slots = set(), []
    for it in items:
        if it.get("type") == "Image" and it["title"] not in seen:
            seen.add(it["title"])
            slots.append(_slot(state, it, lang, role))
    sections = {section["id"]: (index, section["title"]) for index, section in enumerate(state.get("sections", []))}
    slots.sort(key=lambda s: (sections.get(s["section"], (STOPS[s["stop"]], ""))[0],
                              s["status"] == "done", not s["required"]))
    open_items, seen = [], set()
    for it in items:
        if it.get("type") not in ("Image", "Signature", "Heading", "") and it.get("status") in ("missing", "needs_human", "conflict") \
                and it["title"] not in AUTOMATIC_CHECK_ITEMS \
                and it["title"] not in seen:
            seen.add(it["title"])
            open_items.append({"item_id": it["id"], "title": it["title"], "status": it["status"],
                               "required": it.get("required")})
    deferred = set(state.get("follow_ups", []))
    todo = [s for s in slots if (s["status"] == "retake" or (s["required"] and s["status"] != "done"))
            and s["item_id"] not in deferred]
    nxt = next((s for s in todo if s["status"] == "retake"), None) or (todo[0] if todo else None)
    return {"role": role, "lang": lang, "slots": slots, "open_items": open_items[:25],
            "progress": {"photos_done": sum(s["status"] == "done" for s in slots), "photos_total": len(slots),
                         "retakes": sum(s["status"] == "retake" for s in slots), "open_items": len(open_items)},
            "next": nxt,
            "route": list(dict.fromkeys(sections.get(s["section"], (0, s["stop_name"]))[1] for s in todo)),
            "voice_notes": len(state.get("voice_notes", [])), "has_transcript": bool(state.get("transcript_label"))}


def slot_result(state: dict, item_id: str, lang: str = "en", role: str = "sales") -> dict:
    lang = _lang(lang)
    items = state.get("checklist", {}).get("items", [])
    item = next((i for i in items if i["id"] == item_id), None)
    if not item:
        raise HTTPException(404, "unknown photo slot")
    s = _slot(state, item, lang, role)
    latest = s["photos"][-1] if s["photos"] else None
    label = next((l for l in state.get("photo_labels", []) if l["file"] == latest), None) if latest else None
    values = []
    for it in items:     # values read from this photo (meter number, tile type, …) for a spoken read-back
        if it.get("type") != "Image" and it.get("value") not in (None, "", [], {}) and latest and \
                any(e.get("file") == latest for e in it.get("evidence", [])):
            v = it["value"]
            values.append({"item_id": it["id"], "title": it["title"],
                           "value": ", ".join(map(str, v)) if isinstance(v, list) else str(v)})
    wrong = bool(label and label.get("category") in ("other", "irrelevant") and not s["photos"][:-1])
    if s["status"] == "retake":
        msg = (f"Photo for '{s['label']}': " if lang == "en" else f"Foto für '{s['label']}': ") + \
              (", ".join(s["issues_text"]) or ("not usable" if lang == "en" else "nicht brauchbar")) + ". " + FIX[lang]
    elif s["status"] == "done":
        msg = (f"Photo for '{s['label']}' is good." if lang == "en" else f"Foto für '{s['label']}' ist gut.")
        # guide only for now: no read-back of values (kept in the response as `values` for later)
    else:
        msg = (f"No usable photo for '{s['label']}' yet" if lang == "en" else f"Noch kein brauchbares Foto für '{s['label']}'") + \
              (f" (the photo looks like: {label.get('category')})" if label else "") + "."
    return {**s, "latest": latest, "category": label.get("category") if label else None, "wrong_subject": wrong,
            "values": values, "message": msg}


class SummaryIn(BaseModel):
    role: str = "sales"
    lang: str = "en"


def summarize(state: dict, notes: list[str], transcript_label: str | None, role: str, lang: str) -> dict:
    """Notes summary + what's missing + next steps. LLM writes the wording; only open items it was given and the
    notes' own content may appear (anything else is dropped)."""
    g = build_state(state, role, lang)
    open_titles = [i["title"] for i in g["open_items"]] + [
        s["title"] for s in g["slots"] if s["status"] == "retake" or (s["required"] and s["status"] != "done")
    ]
    fallback_steps = ([f"{'Retake' if lang == 'en' else 'Neu fotografieren'}: {s['label']}" for s in g["slots"] if s["status"] == "retake"] +
                      [f"{'Photo' if lang == 'en' else 'Foto'}: {s['label']}" for s in g["slots"] if s["status"] == "open" and s["required"]] +
                      [f"{'Ask' if lang == 'en' else 'Fragen'}: {t}" for t in [i['title'] for i in g['open_items'] if i['status'] == 'conflict']])[:5]
    base = {"summary": "", "missing": open_titles[:8], "next_steps": fallback_steps, "grounded": True}
    if not notes and not transcript_label:
        base["summary"] = ("No voice notes yet." if lang == "en" else "Noch keine Sprachnotizen.")
        return base
    if not os.getenv("OPENAI_API_KEY"):
        base["summary"] = (" ".join(notes)[:300] or (transcript_label or ""))
        return base
    try:
        from copilot.tracing import openai

        class Out(BaseModel):
            summary: str
            next_steps: list[str]

        sys = ("You help a solar/heat-pump site survey. Summarise the notes in 2-3 short spoken sentences, then give "
               "up to 5 concrete next steps for the person on site. Only use facts in the notes; next steps must "
               "refer to the OPEN ITEMS given (by their exact title) or to safety (call an electrician for sealed "
               f"covers). {'German, formal Sie.' if lang == 'de' else 'English.'} "
               f"{'Plain words for a homeowner.' if role == 'home' else 'Technical words are fine for a salesperson.'}")
        user = "NOTES:\n" + "\n".join(f"- {n}" for n in notes[-12:]) + \
               (f"\nTRANSCRIPT: {transcript_label}" if transcript_label else "") + \
               "\nOPEN ITEMS:\n" + "\n".join(f"- {t}" for t in open_titles[:30])
        r = openai.OpenAI().chat.completions.parse(model=os.getenv("OPENAI_MODEL", "gpt-5.5"), response_format=Out,
                                                   messages=[{"role": "system", "content": sys}, {"role": "user", "content": user}])
        out = r.choices[0].message.parsed
        low = [t.lower() for t in open_titles]
        steps = [s for s in out.next_steps
                 if any(t[:25] in s.lower() for t in low) or re.search(r"electrician|elektriker", s, re.I)][:5]
        base.update(summary=out.summary.strip(), next_steps=steps or fallback_steps)
    except Exception:  # noqa: BLE001  keep the template answer
        base["summary"] = " ".join(notes)[:300]
    return base


@router.get("/api/projects/{pid}/guide/state")
def guide_state(pid: str, role: str = "sales", lang: str = "en"):
    return build_state(_project(pid).state(), role, lang)


@router.get("/api/projects/{pid}/guide/slot/{item_id}")
def guide_slot(pid: str, item_id: str, role: str = "sales", lang: str = "en"):
    return slot_result(_project(pid).state(), item_id, lang, role)


@router.post("/api/projects/{pid}/guide/summary")
def guide_summary(pid: str, body: SummaryIn):
    p = _project(pid)
    st = p.state()
    return summarize(st, list(st.get("voice_notes", [])), st.get("transcript_label"), body.role, _lang(body.lang))


@router.get("/api/guide/agent")
def guide_agent():
    """Client connection for the dedicated on-site guide agent."""
    aid = os.getenv("ELEVENLABS_GUIDE_AGENT_ID")
    if not aid:
        raise HTTPException(503, "guide agent not configured (ELEVENLABS_GUIDE_AGENT_ID)")
    return {"agent_id": aid, "name": os.getenv("VOICE_AGENT_NAME", "Lena")}


def dynamic_variables(g: dict, visit_name: str) -> dict:
    """What the ElevenLabs guide agent gets at the start of the call."""
    todo = [s for s in g["slots"] if s["status"] != "done"]
    return {"visit_name": visit_name, "role": g["role"],
            "photos_open": str(len(todo)), "photos_total": str(g["progress"]["photos_total"]),
            "route": " → ".join(g["route"]) or "-",
            "photo_tasks": "\n".join(f"{n}. [{s['item_id']}] {s['label']} ({s['stop_name']}; {s['status']}) — why: {s['why']} — how: {s['how']}"
                                     for n, s in enumerate(todo[:16], 1)) or "All photos done.",
            "open_items": "\n".join(f"- {i['title']} ({i['status']})" for i in g["open_items"][:15]) or "None."}


@router.get("/api/projects/{pid}/guide/session")
def guide_session(pid: str, role: str = "sales", lang: str = "en"):
    p = _project(pid)
    st = p.state()
    g = build_state(st, role, lang)
    return {**guide_agent(), "variables": dynamic_variables(g, st["metadata"].get("name") or "this visit"), "state": g}


# ---------------------------------------------------------------- demo simulation (in-app "Simulate a visit")
DEMO_TESTER_VOICE = "CwhRBWXzGAHq8TQ4Fs17"   # premade "Roger": plays the homeowner in the simulation


class SayIn(BaseModel):
    text: str


@router.post("/api/guide/demo/say")
def demo_say(body: SayIn):
    """Speech for the simulated homeowner (Roger). The app plays it into Lena's call as if it were the microphone."""
    import httpx
    from fastapi import Response
    key = os.getenv("ELEVENLABS_API_KEY")
    if not key:
        raise HTTPException(503, "ELEVENLABS_API_KEY missing")
    r = httpx.post(f"https://api.elevenlabs.io/v1/text-to-speech/{DEMO_TESTER_VOICE}?output_format=mp3_44100_128",
                   headers={"xi-api-key": key}, json={"text": body.text[:300], "model_id": "eleven_flash_v2_5"}, timeout=60)
    if r.status_code >= 400:
        raise HTTPException(502, "tts failed")
    return Response(r.content, media_type="audio/mpeg")


class DemoModeIn(BaseModel):
    fast: bool = True


@router.post("/api/projects/{pid}/guide/demo-mode")
def demo_mode(pid: str, body: DemoModeIn):
    """'Simulate a visit': check the demo's test photos instantly (offline labels from eval/synthetic/spec.yaml)
    instead of the live AI analysis (20-30 s per photo). Turned back to live when the demo ends."""
    p = _project(pid)
    p.mode = "offline" if body.fast else "live"
    return {"mode": p.mode}
