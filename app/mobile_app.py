"""Before You Leave. — the live, mobile-first app for the consultant on site.

  streamlit run app/mobile_app.py

Screens (one flow, not a dashboard):
  start      full-bleed render of the house, animated title, pick the visit, "Start the visit"
  listening  waveform + live steps while the voice agent reads the conversation (OpenAI, cached)
  checklist  answers fly in one by one with their quote; conflicts pulse; correct anything in place
  call       the "Before You Leave" ElevenLabs assistant calls the (simulated) homeowner, bubble by bubble,
             then the checklist updates in front of you
  house      architect render (ElevenLabs) + live 3D map (OpenStreetMap) + PVGIS solar estimate
"""
from __future__ import annotations

import html
import json
import os
import re
import sys
import time
from pathlib import Path

import streamlit as st
import streamlit.components.v1 as components

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
os.chdir(ROOT)

from app import building3d, house_story  # noqa: E402
from copilot.agents.base import VisitContext  # noqa: E402
from copilot.agents.voice import agent as voice  # noqa: E402
from copilot.agents.voice import assistant, building, simulate  # noqa: E402
from copilot.agents.voice.prompt import ITEMS as VOICE_ITEMS  # noqa: E402
from copilot.checklist import flatten, load_checklist  # noqa: E402
from copilot.crosscheck import merge  # noqa: E402
from copilot.schema import ChecklistOutput, Evidence, ItemResult  # noqa: E402

st.set_page_config(page_title="Before You Leave.", page_icon="●", layout="centered",
                   initial_sidebar_state="collapsed")
st.html("<link rel='preconnect' href='https://fonts.gstatic.com' crossorigin>"
        "<link rel='stylesheet' href='https://fonts.googleapis.com/css2?family=Anton&family=Inter:wght@400;500;600;700"
        "&family=Instrument+Serif:ital@0;1&display=swap'>"
        f"<style>{(ROOT / 'app/ui_theme.css').read_text(encoding='utf-8')}</style>")

CHECKLIST = flatten(load_checklist("data/checklist.example.en.json"))
VOICE_LIST = [i for i in CHECKLIST if i.title in [t for t, _ in VOICE_ITEMS.values()]]
MEDIA = json.loads((ROOT / "app/media.json").read_text(encoding="utf-8")) if (ROOT / "app/media.json").exists() else {}
LABEL = {"filled": "Filled", "conflict": "Conflict", "needs_human": "Check", "missing": "Missing"}
DOT = {"filled": "var(--mint)", "conflict": "var(--coral)", "needs_human": "var(--amber)", "missing": "var(--grey)"}
E = html.escape

ss = st.session_state
for k, v in {"screen": "start", "notes": [], "overrides": {}, "result": None, "before_call": None,
             "call": None, "reveal": False, "deltas": []}.items():
    ss.setdefault(k, v)

visits = {p.stem: p for p in sorted(Path("data/transcripts").glob("*.json"))}
visits |= {p.parent.name: p for p in sorted(Path("eval/cases").glob("*/transcript.json"))}


@st.cache_data
def src(path_or_url: str) -> str:
    """Local media -> data URI (st.markdown HTML can't read files); URLs pass through."""
    if path_or_url.startswith("/"):          # served by Streamlit static serving (large media, e.g. video)
        return path_or_url
    p = ROOT / path_or_url
    if p.exists():
        import base64
        mime = {".jpg": "image/jpeg", ".png": "image/png", ".mp4": "video/mp4", ".webp": "image/webp"}[p.suffix]
        return f"data:{mime};base64,{base64.b64encode(p.read_bytes()).decode()}"
    return path_or_url


def transcript() -> dict:
    return json.loads(visits[ss.visit].read_text(encoding="utf-8"))


def analyse() -> None:
    out = voice.run(VisitContext(checklist_items=CHECKLIST, transcript=transcript(), voice_notes=list(ss.notes)))
    flags = list(out.flags)
    items = merge(out.items + list(ss.overrides.values()), VOICE_LIST, flags)
    ss.result = ChecklistOutput(items=items, flags=flags)


def go(screen: str, **kw) -> None:
    ss.screen = screen
    for k, v in kw.items():
        ss[k] = v


def friendly(text: str) -> str:
    """Internal crosscheck wording -> plain language for the consultant."""
    heard = re.findall(r"says (.+?)(?=; \w+ says |$)", text)
    if text.startswith("Sources disagree") and heard:
        return "Two answers: " + " vs ".join(h.strip("'\"[]") for h in heard)
    return text


def human_q(q: str) -> str:
    """Agent briefing line -> what a person reads: '<title>' + 'A or B?' for conflicts, no option lists."""
    m = re.match(r"CONFLICT — we heard (.+?)\. Ask which is right: (.+?)(?: \(options:.*)?$", q)
    if m:
        both = m.group(1).replace("' and '", "' or '")
        return f"{E(m.group(2))} <span class='chip conflict'>{E(both)}?</span>"
    return E(re.sub(r" \(options:.*\)$", "", q))


def hero(words: list[str], italic_last: bool = False, small: bool = False) -> str:
    spans = []
    for i, w in enumerate(words):
        inner = f"<em>{E(w)}</em>" if italic_last and i == len(words) - 1 else E(w)
        spans.append(f"<span class='w'><span style='animation-delay:{.08 * i:.2f}s'>{inner}</span></span>")
    return f"<div class='hero{' small' if small else ''}'>" + " ".join(spans) + "</div>"


def unique_items():
    seen = set()
    for it in VOICE_LIST:
        if it.title not in seen:
            seen.add(it.title)
            yield it


def scrub(t: int, total: int) -> str:
    """Where in the conversation it was said (a dot on the visit's timeline)."""
    pct = 100 * t / max(total, 1)
    return (f"<div class='scrub' title='said at {t // 60:02d}:{t % 60:02d}'><i style='left:{pct:.1f}%'></i>"
            f"<span>{total // 60} min</span></div>")


def ring(pct: int, counts: dict) -> str:
    legend = "".join(f"<div><i style='background:{DOT[k]}'></i>{LABEL[k]}<b class='count'>{counts[k]}</b></div>"
                     for k in LABEL)
    return (f"<div class='ringrow rise'><div class='ring' style='--p:{pct}'><b>{pct}%<small>DONE</small></b></div>"
            f"<div class='legend'>{legend}</div></div>")


def ev_html(e: Evidence, segs: list[dict]) -> str:
    if e.type == "transcript" and e.segment is not None and e.segment < len(segs):
        t = int(segs[e.segment].get("timeSeconds") or 0)
        total = int(segs[-1].get("timeSeconds") or 0) or 1
        meta = f"{t // 60:02d}:{t % 60:02d} · {segs[e.segment].get('speaker', '')} · from the visit"
        return (f"<div class='quote'>“{E(e.quote or '')}”<span class='meta'>{E(meta)}</span></div>{scrub(t, total)}"
                if e.quote else "")
    elif e.type == "voice_note":
        meta = "from the before-you-leave call"
    elif e.type == "user":
        meta = "corrected on site"
    else:
        meta = e.type
    return f"<div class='quote'>“{E(e.quote or '')}”<span class='meta'>{E(meta)}</span></div>" if e.quote else ""


def card(it, r: ItemResult, segs, delay: float) -> str:
    st_ = "user" if r.source_agent == "user" else r.status
    val = ", ".join(r.value) if isinstance(r.value, list) else (r.value or "")
    v = f"<div class='v'>{E(val)}</div>" if val else "<div class='v none'>— not answered yet</div>"
    quotes = "".join(ev_html(e, segs) for e in r.evidence[:2])
    note = f"<div class='note'>{E(friendly(r.note))}</div>" if r.note and r.status in ("conflict", "needs_human") else ""
    chip = "Corrected" if st_ == "user" else LABEL[r.status]
    return (f"<div class='card {r.status}' style='animation-delay:{delay:.2f}s'><div class='top'>"
            f"<span class='q'>{E(it.title)}</span><span class='chip {st_}'>{chip}</span></div>{v}{quotes}{note}</div>")


def dock(label: str, sub: str, action: str | None, on_action, key: str) -> None:
    with st.container(key="dock"):
        cols = st.columns([1.25, 1, 1] if action else [1.25, 2])
        cols[0].markdown(f"<div class='label'>{E(label)}<small>{E(sub)}</small></div>", unsafe_allow_html=True)
        if action:
            if cols[1].button("☰  Menu", key=f"nav_{key}", type="secondary", use_container_width=True):
                ss.menu = not ss.get("menu", False)
            if cols[2].button(action, key=f"act_{key}", type="primary", use_container_width=True):
                on_action()
                st.rerun()
        if ss.get("menu"):
            nav = st.segmented_control("Go to", ["Checklist", "Call", "House", "New visit"], key=f"seg_{key}",
                                       label_visibility="collapsed")
            target = {"Checklist": "checklist", "Call": "call", "House": "house", "New visit": "start"}.get(nav)
            if target and target != ss.screen:
                ss.menu = False
                go(target)
                st.rerun()


# ================================================================== screens
def screen_start() -> None:
    ss.visit = st.selectbox("Visit", list(visits), index=list(visits).index(ss.get("visit", "transcript-1"))
                            if ss.get("visit") in visits else 0, label_visibility="collapsed")
    media = MEDIA.get(ss.visit, {})
    bg = (f"<video src='{src(media['video'])}' poster='{src(media['image'])}' autoplay muted loop playsinline></video>" if media.get("video") else
          f"<img src='{src(media['image'])}'/>" if media.get("image") else "")
    name = transcript().get("meetingName", ss.visit)
    st.markdown(f"<div class='stage'>{bg}<div class='badge'><b></b>Site visit · live</div><div class='over'>"
                f"{hero(['Before', 'you', 'leave.'])}<div class='sub'>{E(name)}</div></div></div>",
                unsafe_allow_html=True)
    shots = [f"/app/static/visits/{ss.visit}/{n}.jpg" for n in ("before", "roof", "basement", "meter", "after")
             if (ROOT / f"app/static/visits/{ss.visit}/{n}.jpg").exists()]
    if shots:
        st.markdown("<div class='strip'>" + "".join(f"<img src='{u}' style='animation-delay:{.6 + .08 * i:.2f}s' alt=''/>"
                                                     for i, u in enumerate(shots)) + "</div>", unsafe_allow_html=True)
    segs = transcript().get("segments", [])
    st.markdown(f"<div class='rise' style='animation-delay:.5s'><div class='eyebrow'><span class='dot'></span>"
                f"{len(segs)} moments recorded · {int((segs[-1].get('timeSeconds') or 0) // 60) if segs else 0} min "
                f"conversation</div></div>", unsafe_allow_html=True)
    dock("Ready when you are", "The AI reads the whole conversation", "Start  ▶",
         lambda: go("listening", notes=[], overrides={}, call=None, deltas=[]), "start")


def screen_listening() -> None:
    bars = "".join(f"<i style='animation-delay:{(i % 7) * .09:.2f}s;height:{40 + (i * 37) % 60}%'></i>" for i in range(23))
    with st.container(key="dock"):
        st.markdown("<div class='label'>Listening…<small>OpenAI is reading the conversation</small></div>",
                    unsafe_allow_html=True)
    st.markdown(f"<div class='listen'>{hero(['Listening'], False)}<div class='waveform'>{bars}</div>"
                f"<div class='ticker'>reading the conversation like a technician would…</div></div>",
                unsafe_allow_html=True)
    steps = st.empty()
    done: list[str] = []

    def tick(text: str) -> None:
        done.append(text)
        steps.markdown("".join(f"<div class='step'><span class='ok'>✓</span>{E(t)}</div>" for t in done),
                       unsafe_allow_html=True)

    segs = transcript().get("segments", [])
    tick(f"{len(segs)} segments loaded, small talk included")
    time.sleep(.5)
    tick("Extracting facts with OpenAI, in parallel chunks")
    analyse()
    tick("Every answer checked against the exact words said")
    time.sleep(.4)
    tick("Conflicts flagged, nothing guessed")
    time.sleep(.6)
    go("checklist", reveal=True, before_call=ss.result)
    st.rerun()


def screen_checklist() -> None:
    res: ChecklistOutput = ss.result
    segs = transcript().get("segments", [])
    items = [(it, res.items.get(it.id) or ItemResult(item_id=it.id)) for it in unique_items()]
    counts = {k: sum(r.status == k for _, r in items) for k in LABEL}
    pct = int(100 * counts["filled"] / max(len(items), 1))
    st.markdown(f"<div class='eyebrow rise'><span class='dot'></span>{E(transcript().get('meetingName', ''))}</div>"
                + hero(["The", "checklist", "filled", "itself."], True, small=True), unsafe_allow_html=True)
    st.markdown(ring(pct, counts), unsafe_allow_html=True)
    if ss.get("last_note"):
        st.markdown(f"<div class='quote'>“{E(ss.last_note)}”<span class='meta'>your voice note</span></div>",
                    unsafe_allow_html=True)
    if ss.deltas:
        src_ = "your voice note" if ss.get("last_note") else "the call"
        st.markdown("".join(f"<div class='delta'><b>Updated by {src_}</b>{E(d)}</div>" for d in ss.deltas),
                    unsafe_allow_html=True)
    if res.flags:
        words = "".join(f"<span>{E(friendly(f.text)[:80])}</span>" for f in res.flags)
        st.markdown(f"<div class='marquee'><div>{words}{words}</div></div>", unsafe_allow_html=True)

    order = {"conflict": 0, "needs_human": 1, "missing": 3, "filled": 2}
    for n, (it, r) in enumerate(sorted(items, key=lambda x: order[x[1].status])):
        st.markdown(card(it, r, segs, 0 if not ss.reveal else .05), unsafe_allow_html=True)
        with st.popover("✎  Correct", use_container_width=False):
            opts = [o for o in it.options if o]
            if it.type == "Radio":
                new = st.radio(it.title, opts, index=None, key=f"r_{it.id}")
            elif it.type == "Checkbox":
                new = st.multiselect(it.title, opts, key=f"m_{it.id}") or None
            else:
                new = st.text_input(it.title, key=f"t_{it.id}") or None
            if st.button("Save", key=f"s_{it.id}", type="primary") and new:
                for same in (i for i in VOICE_LIST if i.title == it.title):
                    ss.overrides[same.id] = ItemResult(item_id=same.id, value=new, status="filled", confidence=1.0,
                                                       source_agent="user", evidence=[Evidence(
                                                           type="user", quote=f"{new}", source_agent="user")])
                analyse()
                st.rerun()
        if ss.reveal:
            time.sleep(.12)
    ss.reveal = False
    voice_note()
    open_n = counts["conflict"] + counts["needs_human"] + counts["missing"]
    dock(f"{open_n} thing{'s' if open_n != 1 else ''} still open", "Close them before you leave", "Call  ☎", lambda: go("call"), "list")


def voice_note() -> None:
    """Hold-to-talk voice note: ElevenLabs Scribe -> same extraction -> items update with voice_note evidence."""
    st.markdown("<div class='h2'>Add a voice note<small>Scribe · EN / DE</small></div>", unsafe_allow_html=True)
    audio = st.audio_input("Record a voice note", key=f"vn_{len(ss.notes)}", label_visibility="collapsed")
    if audio is None:
        return
    tmp = ROOT / "out" / "voice_notes"
    tmp.mkdir(parents=True, exist_ok=True)
    path = tmp / f"{ss.visit}-{len(ss.notes)}.wav"
    path.write_bytes(audio.getvalue())
    with st.spinner("Transcribing (ElevenLabs Scribe) and updating the checklist…"):
        text = voice.transcribe(str(path))
        before = ss.result
        ss.notes = ss.notes + [f"Consultant voice note: {text}"]
        analyse()
    ss.deltas = [f"{it.title}: {', '.join(a.value) if isinstance(a.value, list) else a.value}"
                 for it in unique_items()
                 for b, a in [(before.items.get(it.id), ss.result.items.get(it.id))]
                 if a and a.status == "filled" and (not b or b.status != "filled" or b.value != a.value)]
    ss.last_note = text
    st.rerun()


def screen_call() -> None:
    res: ChecklistOutput = ss.result
    qs = assistant.open_questions(res, VOICE_LIST)
    st.markdown(hero(["Before", "you", "leave."], True, small=True) +
                "<div class='callhead'><div class='av'>M</div><div><b>Mia</b><br>"
                "<span class='note'>Planning team · ElevenLabs voice agent · EN / DE</span></div>"
                f"{'<span class=live>LIVE</span>' if ss.get('calling') else ''}</div>", unsafe_allow_html=True)
    live_box()
    if ss.call is None:
        st.markdown("<div class='h2'>It will ask<small>conflicts first</small></div><ol class='qlist'>"
                    + "".join(f"<li class='rise' style='animation-delay:{.07 * i:.2f}s'>{human_q(q)}</li>"
                              for i, q in enumerate(qs)) + "</ol>", unsafe_allow_html=True)
        dock(f"{len(qs)} questions", "Talk live, or run the simulated demo call", "Demo call  ☎", start_call, "call")
        return
    if ss.call.get("audio"):   # synced player: both voices, bubbles appear as each line is spoken
        st.markdown("<div class='note'>Press ▶ to hear the call — assistant and homeowner voices by ElevenLabs</div>",
                    unsafe_allow_html=True)
        components.iframe(f"/app/static/call.html?src=/app/static/calls/{ss.visit}&v={len(ss.notes)}", height=640)
    else:
        for t in ss.call["turns"]:
            who = "agent" if t["role"] == "agent" else "user"
            st.markdown(f"<div class='bubble {who}'><small>{'Assistant' if who == 'agent' else 'Homeowner'}</small>"
                        f"{E(t['message'])}</div>", unsafe_allow_html=True)
    dock("Call finished", f"{len(ss.deltas)} answers updated", "See checklist  →",
         lambda: go("checklist", reveal=True), "after")


def live_box() -> None:
    """ChatGPT-style live voice mode (opens full screen: browsers only grant the mic to top-level pages)."""
    agent_id = os.getenv("ELEVENLABS_AGENT_ID")
    if not agent_id:
        return
    from urllib.parse import urlencode
    variables = assistant.dynamic_variables(ss.result, VOICE_LIST, transcript().get("meetingName", ss.visit))
    url = "/app/static/voice.html?" + urlencode({"agent": agent_id, "vars": json.dumps(variables), "visit": ss.visit})
    c1, c2 = st.columns(2)
    c1.link_button("🎙  Talk to Mia (voice mode)", url, type="primary", use_container_width=True)
    if c2.button("⤵  Pull in my conversation", use_container_width=True, key="pull_live"):
        pull_live(agent_id)


def pull_live(agent_id: str, cid: str | None = None) -> None:
    cid = cid if cid and cid != "latest" else assistant.latest_conversation_id(agent_id)
    if not cid:
        st.warning("No live conversation found yet — talk to the assistant first.")
        return
    turns = assistant.fetch_turns(cid)
    before = ss.result
    ss.notes = ss.notes + simulate.turns_to_notes(turns)
    with st.spinner("Updating the checklist from your conversation…"):
        analyse()
    deltas = []
    for it in unique_items():
        b, a = before.items.get(it.id), ss.result.items.get(it.id)
        if b and a and b.status != "filled" and a.status == "filled":
            val = ", ".join(a.value) if isinstance(a.value, list) else a.value
            deltas.append(f"{it.title}: {val}")
    ss.call, ss.deltas, ss.last_note = {"turns": turns, "audio": None, "live": True}, deltas, None
    st.rerun()


def start_call() -> None:
    ss.calling = True
    st.session_state.pending_call = True


def run_call() -> None:
    """Runs after the rerun so the bubbles can stream in."""
    res: ChecklistOutput = ss.result
    variables = assistant.dynamic_variables(res, VOICE_LIST, transcript().get("meetingName", ss.visit))
    recorded = Path(f"eval/calls/{ss.visit}.json")
    try:
        turns = simulate.simulate_call(variables, simulate.load_persona(ss.visit))
        source = "live simulation"
    except Exception:  # noqa: BLE001  key / workspace not ready -> recorded simulation of the same agent
        turns = json.loads(recorded.read_text(encoding="utf-8")) if recorded.exists() else []
        source = "recorded simulation"
    st.markdown(f"<div class='note'>{source}</div>", unsafe_allow_html=True)
    for t in turns:
        ph = st.empty()
        if t["role"] == "agent":
            ph.markdown("<div class='typingdots'><i></i><i></i><i></i></div>", unsafe_allow_html=True)
            time.sleep(.7)
        who = "agent" if t["role"] == "agent" else "user"
        ph.markdown(f"<div class='bubble {who}'><small>{'Assistant' if who == 'agent' else 'Homeowner'}</small>"
                    f"{E(t['message'])}</div>", unsafe_allow_html=True)
        time.sleep(.35)
    audio = None
    try:
        target = Path(f"app/static/calls/{ss.visit}.mp3")
        cached = target.with_suffix(".json")
        if not (cached.exists() and json.loads(cached.read_text(encoding="utf-8"))[0]["message"] == turns[0]["message"]
                and len(json.loads(cached.read_text(encoding="utf-8"))) == len(turns)):
            with st.spinner("Giving the call its voices (ElevenLabs)…"):
                simulate.render_audio(turns, target)
        audio = str(target)
    except Exception:  # noqa: BLE001
        pass
    before = ss.result
    ss.notes = ss.notes + simulate.turns_to_notes(turns)
    with st.spinner("Updating the checklist from the call…"):
        analyse()
    deltas = []
    for it in unique_items():
        b, a = before.items.get(it.id), ss.result.items.get(it.id)
        if b and a and b.status != "filled" and a.status == "filled":
            val = ", ".join(a.value) if isinstance(a.value, list) else a.value
            deltas.append(f"{it.title}: {val}")
    ss.call, ss.deltas, ss.calling, ss.pending_call, ss.last_note = {"turns": turns, "audio": audio}, deltas, False, False, None
    st.rerun()


def screen_house() -> None:
    res: ChecklistOutput = ss.result
    by_title = {}
    for it in VOICE_LIST:
        by_title.setdefault(it.title, res.items.get(it.id))
    media = MEDIA.get(ss.visit, {})
    st.markdown(hero(["The", "house", "in", "3D."], True, small=True), unsafe_allow_html=True)
    pitch_r, size_r = by_title.get("Roof pitch"), by_title.get("Desired system size in kWp")
    pitch = building3d.pitch_degrees(pitch_r.value if pitch_r else None)
    kwp = building3d.kwp_from_size(size_r.value if size_r else None)
    with st.spinner("Reading the building's measurements from the conversation…"):
        bf = building.building_facts(transcript(), ss.notes)
    orientation = {"east-west": "east-west", "south": "south"}.get(getattr(bf, "roof_orientation", ""), "south")
    roof_flags = [f for f in res.flags if f.level == "high" and re.search(r"asbestos|roof", f.text, re.I)]
    status = pitch_r.status if pitch_r else "missing"

    # 1) interactive 3D model (from the conversation) or photo-real ElevenLabs views (illustrations)
    gallery = Path(f"app/static/visits/{ss.visit}/gallery.json")
    have_media = Path("app/static/house/clips/outside.mp4").exists()       # scripts/fetch_house_media.py
    vis = f"/app/static/visits/{ss.visit}"
    have_ba = (ROOT / f"app/static/visits/{ss.visit}/before.jpg").exists() and (ROOT / f"app/static/visits/{ss.visit}/after.jpg").exists()
    modes = ((["The house"] if have_media else []) + (["Before / after"] if have_ba else []) + ["3D · analysis"]
             + (["Photo-real"] if gallery.exists() else []))
    mode = st.segmented_control("View", modes, default=modes[0], key="house_mode", label_visibility="collapsed")
    if mode == "The house":
        # stock footage + Reonic sample photos + this visit's specs as callouts (app/house_story.py)
        house_story.build(ss.visit, transcript(), res, bf)
        st.markdown(f"<a class='micro' style='text-decoration:none' target='_blank' href='/app/static/house/index.html?data="
                    f"/app/static/visits/{ss.visit}/house.json&fs=1'>⛶ Full screen</a>", unsafe_allow_html=True)
        components.iframe(f"/app/static/house/index.html?data=/app/static/visits/{ss.visit}/house.json&v={len(ss.notes)}",
                          height=560)
    elif mode == "Before / after":
        components.iframe(f"/app/static/compare.html?a={vis}/before.jpg&b={vis}/after.jpg", height=520)
    elif mode == "Photo-real":
        components.iframe(f"/app/static/gallery.html?data=/app/static/visits/{ss.visit}/gallery.json", height=560)
    else:
        components.iframe(building3d.house_url(bf, pitch, kwp, status, bool(roof_flags)) + "&v=2", height=560)

    # 2) the numbers behind it, each from the conversation
    address = media.get("address", "Freising, Germany")
    geo = building3d.geocode(address)
    est = building3d.pvgis_yield(geo[0], geo[1], kwp or 10.0, pitch or 30.0, orientation) if geo else None
    v = lambda n: getattr(getattr(bf, n, None), "value", None) if bf else None  # noqa: E731
    access = "—"
    if v("passage_door_width_cm"):
        access = f"door {v('passage_door_width_cm'):g}×{v('passage_door_height_cm') or 0:g} cm"
    tank_ok = not (v("tank_required_height_m") and v("room_ceiling_height_m")
                   and v("tank_required_height_m") > v("room_ceiling_height_m"))
    facts = [("Roof pitch", f"{pitch:g}°" if pitch else "—"), ("Roof faces", orientation),
             ("System", f"≈ {kwp:g} kWp" if kwp else "—"), ("Yield (PVGIS est.)", f"{est:,} kWh/yr" if est else "—"),
             ("Neighbour", f"{v('neighbour_distance_m'):g} m" if v("neighbour_distance_m") else "—"),
             ("Access", access),
             ("Room ceiling", f"{v('room_ceiling_height_m'):g} m" if v("room_ceiling_height_m") else "—"),
             ("Standard tank", ("fits" if tank_ok else f"{v('tank_required_height_m'):g} m — too tall, low tank")
              if v("tank_required_height_m") else "—")]
    st.markdown("<div class='facts'>" + "".join(
        f"<div class='fact rise' style='animation-delay:{.06 * i:.2f}s'><span>{E(k)}</span><b>{E(val)}</b></div>"
        for i, (k, val) in enumerate(facts)) + "</div>", unsafe_allow_html=True)
    if bf:
        quotes = [(k, getattr(bf, n).quote) for k, n in [("Ceiling", "room_ceiling_height_m"),
                  ("Door", "passage_door_width_cm"), ("Neighbour", "neighbour_distance_m")] if getattr(bf, n).quote]
        st.markdown("".join(f"<div class='quote'>“{E(q)}”<span class='meta'>{E(k)} · from the visit</span></div>"
                            for k, q in quotes), unsafe_allow_html=True)

    # 3) where it is + what it will look like
    if geo:
        colour = building3d.STATUS_COLOUR["danger" if roof_flags else status]
        st.markdown("<div class='h2'>Location<small>OpenStreetMap 3D · demo address</small></div>", unsafe_allow_html=True)
        components.iframe(building3d.map_url(geo[0], geo[1], "The site", facts[:4], colour), height=320)
    dock("The house", "3D model from the conversation", "Checklist  →", lambda: go("checklist"), "house")


# ================================================================== router
# demo / recording shortcut: ?visit=transcript-1&jump=checklist|call|house (uses the cached analysis)
_qp = st.query_params
if _qp.get("jump") and ss.result is None and _qp.get("visit", "transcript-1") in visits:
    ss.visit = _qp.get("visit", "transcript-1")
    with st.spinner("Loading the visit…"):
        analyse()
    ss.before_call, ss.screen = ss.result, _qp["jump"]
if _qp.get("pull") and ss.result is not None and not ss.get("pulled") == _qp["pull"] and os.getenv("ELEVENLABS_AGENT_ID"):
    ss.pulled = _qp["pull"]          # once per conversation, then show the call screen with what changed
    try:
        pull_live(os.environ["ELEVENLABS_AGENT_ID"], _qp["pull"])
    except Exception as e:  # noqa: BLE001  pull_live reruns on success (RerunException is not an Exception)
        st.warning(f"Could not pull the conversation yet: {e}")
if ss.get("pending_call"):
    screen_call()
    run_call()
elif ss.screen == "start" or ss.result is None and ss.screen != "listening":
    screen_start()
elif ss.screen == "listening":
    screen_listening()
elif ss.screen == "checklist":
    screen_checklist()
elif ss.screen == "call":
    screen_call()
elif ss.screen == "house":
    screen_house()
