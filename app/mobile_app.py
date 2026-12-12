"""Before You Leave. — the site-visit copilot app (website on desktop, app on the phone).

  streamlit run app/mobile_app.py

One app shell with a page per URL (st.navigation, position="hidden" + our own navigation):
  /            Overview   the visit at a glance, what's still open by topic, jump to anything
  /checklist   Checklist  the whole Reonic checklist as a tick-box checklist (block > segment > item), editable
  /mia         Call Mia   the ElevenLabs voice agent (talk live / demo call) + what Mia noted
  /house       The house  video with voice-over, before/after, 3D model, photo-real views
Desktop/tablet: top navigation bar. Phone (<= 600 px): bottom tab bar. ?visit=<id> deep-links any page; the
analysis is cached per visit, switching tabs never re-analyses. Old links (?jump=checklist|call|house) still work.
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
from copilot.agents.voice import assistant, building, call_answers, simulate  # noqa: E402
from copilot.checklist import flatten, is_visible, load_checklist  # noqa: E402
from copilot.crosscheck import merge  # noqa: E402
from copilot.schema import ChecklistOutput, Evidence, ItemResult  # noqa: E402

st.set_page_config(page_title="Before You Leave.", page_icon="●", layout="wide", initial_sidebar_state="collapsed")
st.html("<link rel='preconnect' href='https://fonts.gstatic.com' crossorigin>"
        "<link rel='stylesheet' href='https://fonts.googleapis.com/css2?family=Anton&family=Inter:wght@400;500;600;700"
        "&family=Instrument+Serif:ital@0;1&display=swap'>"
        f"<style>{(ROOT / 'app/ui_theme.css').read_text(encoding='utf-8')}</style>")

RAW = load_checklist("data/checklist.example.en.json")
CHECKLIST = flatten(RAW)
BY_ID = {i.id: i for i in CHECKLIST}
MEDIA = json.loads((ROOT / "app/media.json").read_text(encoding="utf-8")) if (ROOT / "app/media.json").exists() else {}
LABEL = {"filled": "Done", "conflict": "Conflict", "needs_human": "Check", "missing": "Open"}
DOT = {"filled": "var(--mint)", "conflict": "var(--coral)", "needs_human": "var(--amber)", "missing": "var(--grey)"}
TICK = {"filled": "✓", "conflict": "!", "needs_human": "?", "missing": ""}
E = html.escape

ss = st.session_state
FRESH = {"notes": [], "overrides": {}, "call_items": [], "call_unknown": [], "result": None, "call": None,
         "deltas": [], "last_note": None, "rev": 0}
for k, v in {**FRESH, "visit": None}.items():
    ss.setdefault(k, v)

visits = {p.stem: p for p in sorted(Path("data/transcripts").glob("*.json"))}
visits |= {p.parent.name: p for p in sorted(Path("eval/cases").glob("*/transcript.json"))}


# ================================================================== data
@st.cache_data
def src(path_or_url: str) -> str:
    """Local media -> data URI (st.markdown HTML can't read files); URLs and /app/static paths pass through."""
    if path_or_url.startswith("/"):
        return path_or_url
    p = ROOT / path_or_url
    if p.exists():
        import base64
        mime = {".jpg": "image/jpeg", ".png": "image/png", ".mp4": "video/mp4", ".webp": "image/webp"}[p.suffix]
        return f"data:{mime};base64,{base64.b64encode(p.read_bytes()).decode()}"
    return path_or_url


def transcript() -> dict:
    return json.loads(visits[ss.visit].read_text(encoding="utf-8"))


@st.cache_data(show_spinner=False)
def voice_output(visit: str, notes: tuple[str, ...]):
    """The expensive step (OpenAI), cached per visit + notes: switching pages never re-analyses."""
    tr = json.loads(visits[visit].read_text(encoding="utf-8"))
    return voice.run(VisitContext(checklist_items=CHECKLIST, transcript=tr, voice_notes=list(notes)))


def analyse() -> None:
    out = voice_output(ss.visit, tuple(ss.notes))
    flags = list(out.flags)
    items = merge(out.items + list(ss.call_items) + list(ss.overrides.values()), CHECKLIST, flags)
    ss.result = ChecklistOutput(items=items, flags=flags)


def set_visit(v: str) -> None:
    if v != ss.visit:
        for k, val in FRESH.items():
            ss[k] = val.copy() if isinstance(val, (list, dict)) else val
        ss.visit = v


def ensure_result() -> None:
    if ss.result is None:
        with st.status("Reading the visit conversation…", expanded=False) as s:
            st.write(f"{len(transcript().get('segments', []))} moments of conversation")
            analyse()
            s.update(label="Checklist ready — every answer checked against the exact words said", state="complete")


def friendly(text: str) -> str:
    heard = re.findall(r"says (.+?)(?=; \w+ says |$)", text or "")
    if (text or "").startswith("Sources disagree") and heard:
        return "Two answers: " + " vs ".join(h.strip("'\"[]") for h in heard)
    return text or ""


def human_q(q: str) -> str:
    """Agent briefing line -> what a person reads."""
    q = re.sub(r' — ask like: ".*?"', "", q)
    m = re.match(r"CONFLICT — we heard (.+?)\. Ask which is right: (.+?)(?: \(options:.*)?$", q)
    if m:
        return f"{E(m.group(2))} <span class='chip conflict'>{E(m.group(1).replace(chr(39) + ' and ' + chr(39), chr(39) + ' or ' + chr(39)))}?</span>"
    return E(re.sub(r" \(options:.*\)$", "", q))


def hero(words: list[str], italic_last: bool = False, small: bool = False) -> str:
    spans = []
    for i, w in enumerate(words):
        inner = f"<em>{E(w)}</em>" if italic_last and i == len(words) - 1 else E(w)
        spans.append(f"<span class='w'><span style='animation-delay:{.08 * i:.2f}s'>{inner}</span></span>")
    return f"<div class='hero{' small' if small else ''}'>" + " ".join(spans) + "</div>"


def counts() -> dict:
    """Visible fillable items by status (photos + spoken)."""
    values = {k: r.value for k, r in ss.result.items.items()}
    c = {k: 0 for k in LABEL}
    for it in CHECKLIST:
        if is_visible(it, values, BY_ID):
            c[(ss.result.items.get(it.id) or ItemResult(item_id=it.id)).status] += 1
    return c


def scrub(t: int, total: int) -> str:
    pct = 100 * t / max(total, 1)
    return (f"<div class='scrub' title='said at {t // 60:02d}:{t % 60:02d}'><i style='left:{pct:.1f}%'></i>"
            f"<span>{total // 60} min</span></div>")


def ring(pct: int, c: dict) -> str:
    legend = "".join(f"<div><i style='background:{DOT[k]}'></i>{LABEL[k]}<b class='count'>{c[k]}</b></div>" for k in LABEL)
    return (f"<div class='ringrow rise'><div class='ring' style='--p:{pct}'><b>{pct}%<small>DONE</small></b></div>"
            f"<div class='legend'>{legend}</div></div>")


def ev_html(e: Evidence, segs: list[dict]) -> str:
    if not e.quote:
        return ""
    if e.type == "transcript" and e.segment is not None and e.segment < len(segs):
        t = int(segs[e.segment].get("timeSeconds") or 0)
        total = int(segs[-1].get("timeSeconds") or 0) or 1
        meta = f"{t // 60:02d}:{t % 60:02d} · {segs[e.segment].get('speaker', '')} · from the visit"
        return f"<div class='quote'>“{E(e.quote)}”<span class='meta'>{E(meta)}</span></div>{scrub(t, total)}"
    meta = {"voice_note": "from Mia's call / a voice note", "user": "corrected on site"}.get(e.type, e.type)
    if e.source_agent == "mia":
        meta = "from Mia's call"
    return f"<div class='quote'>“{E(e.quote)}”<span class='meta'>{E(meta)}</span></div>"


def store_user(item_id: str, value) -> None:
    """Human correction for every item with the same title (never overwritten by a rerun)."""
    title = BY_ID[item_id].title
    for same in (i for i in CHECKLIST if i.title == title):
        ss.overrides[same.id] = ItemResult(item_id=same.id, value=value, status="filled", confidence=1.0,
                                           source_agent="user",
                                           evidence=[Evidence(type="user", quote=str(value), source_agent="user")])
    analyse()


def changed_since(before: ChecklistOutput) -> list[str]:
    out, seen = [], set()
    for it in CHECKLIST:
        b, a = before.items.get(it.id), ss.result.items.get(it.id)
        if a and a.status == "filled" and (not b or b.status != "filled" or b.value != a.value) and it.title not in seen:
            seen.add(it.title)
            out.append(f"{it.title}: {', '.join(a.value) if isinstance(a.value, list) else a.value}")
    return out


# ================================================================== shell: navigation
def nav(pages: dict) -> None:
    c = counts()
    open_n = c["missing"] + c["needs_human"] + c["conflict"]
    with st.container(key="topnav"):
        cols = st.columns([2.1, 1, 1, 1, 1, 1, 1.6, 1.1], vertical_alignment="center")
        cols[0].markdown("<div class='brandmark'>Before you <em>leave.</em></div>", unsafe_allow_html=True)
        for col, (name, label) in zip(cols[1:5], [("overview", "Overview"), ("checklist", "Checklist"),
                                                   ("mia", "Call Mia"), ("house", "The house")]):
            col.page_link(pages[name], label=label, query_params={"visit": ss.visit})
        cols[5].markdown("<a class='navext' href='/app/static/site/index.html' target='_blank'>Website ↗</a>",
                         unsafe_allow_html=True)
        names = list(visits)
        pick = cols[6].selectbox("Visit", names, index=names.index(ss.visit), label_visibility="collapsed",
                                 key="visit_top", format_func=lambda v: v.replace("transcript-", "Visit "))
        cols[7].markdown(f"<span class='statuschip'><i></i>{open_n} open</span>", unsafe_allow_html=True)
        if pick != ss.visit:
            set_visit(pick)
            st.query_params["visit"] = pick
            st.rerun()
    with st.container(key="tabbar"):
        cols = st.columns(4)
        for col, (name, label, icon) in zip(cols, [("checklist", "Checklist", ":material/checklist:"),
                                                   ("mia", "Mia", ":material/call:"),
                                                   ("house", "House", ":material/home:"),
                                                   ("overview", "More", ":material/menu:")]):
            col.page_link(pages[name], label=label, icon=icon, query_params={"visit": ss.visit})


def crumb(section: str) -> None:
    name = transcript().get("meetingName", ss.visit)
    st.markdown(f"<div class='crumb'><span>{E(name)}</span> › <b>{E(section)}</b></div>", unsafe_allow_html=True)


# ================================================================== pages
def page_overview() -> None:
    crumb("Overview")
    media = MEDIA.get(ss.visit, {})
    bg = (f"<video src='{src(media['video'])}' poster='{src(media['image'])}' autoplay muted loop playsinline></video>"
          if media.get("video") else f"<img src='{src(media['image'])}'/>" if media.get("image") else "")
    name = transcript().get("meetingName", ss.visit)
    c = counts()
    total = sum(c.values()) or 1
    pct = int(100 * c["filled"] / total)
    left, right = st.columns([1.25, 1], gap="large")
    with left:
        st.markdown(f"<div class='stage'>{bg}<div class='badge'><b></b>Site visit</div><div class='over'>"
                    f"{hero(['Before', 'you', 'leave.'])}<div class='sub'>{E(name)}</div></div></div>",
                    unsafe_allow_html=True)
    with right:
        names = list(visits)
        pick = st.selectbox("Visit", names, index=names.index(ss.visit), key="visit_overview",
                            format_func=lambda v: v.replace("transcript-", "Visit "))
        if pick != ss.visit:
            set_visit(pick)
            st.query_params["visit"] = pick
            st.rerun()
        st.markdown(ring(pct, c), unsafe_allow_html=True)
        groups = assistant.open_by_topic(ss.result, CHECKLIST)
        st.markdown("<div class='h2'>Still open<small>by topic</small></div>" + "".join(
            f"<div class='topicrow'><b>{E(t)}</b><span>{len(g)}</span></div>" for t, g in groups)
            if groups else "<div class='h2'>Nothing open</div>", unsafe_allow_html=True)
        a, b, cc = st.columns(3)
        a.page_link(PAGES["checklist"], label="Open checklist", icon=":material/checklist:", query_params={"visit": ss.visit})
        b.page_link(PAGES["mia"], label="Ask Mia", icon=":material/call:", query_params={"visit": ss.visit})
        cc.page_link(PAGES["house"], label="The house", icon=":material/home:", query_params={"visit": ss.visit})
    if ss.result.flags:
        words = "".join(f"<span>{E(friendly(f.text)[:80])}</span>" for f in ss.result.flags)
        st.markdown(f"<div class='marquee'><div>{words}{words}</div></div>", unsafe_allow_html=True)


@st.dialog("Evidence", width="large")
def details(item_id: str) -> None:
    it, r = BY_ID[item_id], ss.result.items.get(item_id) or ItemResult(item_id=item_id)
    segs = transcript().get("segments", [])
    st.markdown(f"<div class='dtitle'>{E(it.title)}</div><div class='micro'>{E(it.block)} › {E(it.segment)}</div>",
                unsafe_allow_html=True)
    val = ", ".join(r.value) if isinstance(r.value, list) else (r.value if isinstance(r.value, str) else "")
    st.markdown(f"<div class='dval {r.status}'>{E(val) if val else '— not answered yet'}"
                f"<span class='chip {r.status}'>{LABEL[r.status]}</span></div>", unsafe_allow_html=True)
    quotes = "".join(ev_html(e, segs) for e in r.evidence)
    st.markdown(quotes or "<div class='note'>No evidence yet — ask Mia, add a voice note or fill it in.</div>",
                unsafe_allow_html=True)
    if r.note and r.status in ("conflict", "needs_human", "missing"):
        st.markdown(f"<div class='note'>{E(friendly(r.note))}</div>", unsafe_allow_html=True)
    if r.source_agent:
        st.markdown(f"<div class='micro'>Source: {E({'mia': 'Mia (call)', 'user': 'you', 'voice': 'the conversation'}.get(r.source_agent, r.source_agent))}</div>",
                    unsafe_allow_html=True)


def vs_cards(note: str) -> str:
    heard = re.findall(r"(\w+) says (.+?)(?=; \w+ says |$)", note or "")
    if len(heard) < 2:
        return ""
    src_ = {"voice": "🎤 Conversation", "mia": "📞 Mia's call", "roof": "📷 Photo AI", "electrical": "📷 Photo AI"}
    cards = [f"<div class='vs'><span>{E(src_.get(a, a))}</span><b>{E(v.strip(chr(39) + chr(34) + '[]'))}</b></div>"
             for a, v in heard[:2]]
    return f"<div class='vsrow'>{cards[0]}<em>VS</em>{cards[1]}</div>"


def row(it, r: ItemResult) -> None:
    status = r.status
    key = f"w_{ss.visit}_{it.id}_{ss.rev}"
    val = r.value
    with st.container(key=f"row_{status}_{it.id[:8]}"):
        head, more = st.columns([6, 1], vertical_alignment="center")
        head.markdown(f"<div class='rowhead'><span class='tick {status}'>{TICK[status]}</span>"
                      f"<span class='rt'>{E(it.title)}{' <i>*</i>' if it.required else ''}</span>"
                      f"<span class='chip {status}'>{LABEL[status]}</span></div>", unsafe_allow_html=True)
        if it.type != "Image" and more.button("Details", key=f"d_{key}", type="tertiary"):
            details(it.id)
        if status == "conflict":
            st.markdown(vs_cards(r.note), unsafe_allow_html=True)
        opts = [o for o in it.options if o]
        if it.type == "Radio":
            default = val if val in opts else None
            st.pills(it.title, opts, default=default, key=key, label_visibility="collapsed",
                     on_change=lambda k=key, i=it.id: ss.get(k) and store_user(i, ss[k]))
        elif it.type == "Checkbox":
            default = [v for v in (val or []) if v in opts] if isinstance(val, list) else []
            st.pills(it.title, opts, default=default, selection_mode="multi", key=key, label_visibility="collapsed",
                     on_change=lambda k=key, i=it.id: ss.get(k) and store_user(i, list(ss[k])))
        elif it.type == "Freetext":
            st.text_input(it.title, value=val if isinstance(val, str) else "", key=key, label_visibility="collapsed",
                          placeholder="Not answered yet — type here",
                          on_change=lambda k=key, i=it.id: ss.get(k) and store_user(i, ss[k].strip()))
        elif it.type == "Image":
            files = [f for v in (val or {}).values() for f in v] if isinstance(val, dict) else []
            st.markdown("<div class='slots'>" + ("".join(f"<span class='slot full'>📷 {E(f)}</span>" for f in files)
                        or "<span class='slot'>📷 Photo needed</span>") + "</div>", unsafe_allow_html=True)


def page_checklist() -> None:
    crumb("Checklist")
    res = ss.result
    c = counts()
    total = sum(c.values()) or 1
    pct = int(100 * c["filled"] / total)
    st.markdown(f"<div class='pagehead'><h1>The <em>checklist.</em></h1><span class='micro'>{c['filled']} of {total} done · "
                f"{c['conflict']} conflict{'s' if c['conflict'] != 1 else ''} · {c['missing'] + c['needs_human']} open</span></div>",
                unsafe_allow_html=True)
    with st.container(key="sticky"):
        st.markdown(f"<div class='progress'><b style='width:{pct}%'></b></div>", unsafe_allow_html=True)
        f1, f2 = st.columns([3, 1.3], vertical_alignment="center")
        flt = f1.segmented_control("Show", ["All", "Open", "Conflicts", "Done"], default="All", key="flt",
                                   label_visibility="collapsed") or "All"
        f2.page_link(PAGES["mia"], label="Ask Mia about the open ones", icon=":material/call:",
                     query_params={"visit": ss.visit})
    if ss.deltas:
        src_ = "your voice note" if ss.last_note else "Mia's call"
        st.markdown("".join(f"<div class='delta'><b>✓ Updated by {src_}</b>{E(d)}</div>" for d in ss.deltas[:8]),
                    unsafe_allow_html=True)
    keep = {"All": None, "Open": {"missing", "needs_human"}, "Conflicts": {"conflict"}, "Done": {"filled"}}[flt]
    values = {k: r.value for k, r in res.items.items()}
    for b in RAW["blocks"]:
        block_html = [f"<div class='blockhead'>{E(b['name'])}</div>"]
        shown_block = False
        for s in b["segments"]:
            fill = [BY_ID[i["id"]] for i in s["items"] if i["id"] in BY_ID and is_visible(BY_ID[i["id"]], values, BY_ID)]
            if not fill:
                continue
            done = sum((res.items.get(i.id) or ItemResult(item_id=i.id)).status == "filled" for i in fill)
            rows = [(i, res.items.get(i.id) or ItemResult(item_id=i.id)) for i in fill]
            rows = [(i, r) for i, r in rows if keep is None or r.status in keep]
            sigs = [i for i in s["items"] if i["type"] == "Signature"]
            if not rows and keep is not None:
                continue
            if not shown_block:
                st.markdown(block_html[0], unsafe_allow_html=True)
                shown_block = True
            short = re.sub(r"^(PV|HP): ", "", s["name"])
            st.markdown(f"<div class='seghead'><span>{E(short)}</span><b>{done}/{len(fill)} ✓</b></div>",
                        unsafe_allow_html=True)
            for it, r in rows:
                row(it, r)
            if keep is None:
                for sg in sigs:
                    st.markdown(f"<div class='sigbox'><span>✍ {E(sg.get('title', 'Signature'))}</span>"
                                f"<small>signed on site — never filled by AI</small></div>", unsafe_allow_html=True)
    voice_note()


def voice_note() -> None:
    """Hold-to-talk voice note: ElevenLabs Scribe -> same extraction -> items update with voice_note evidence."""
    st.markdown("<div class='h2'>Add a voice note<small>Scribe · EN / DE</small></div>", unsafe_allow_html=True)
    audio = st.audio_input("Record a voice note", key=f"vn_{ss.visit}_{len(ss.notes)}", label_visibility="collapsed")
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
    ss.deltas, ss.last_note, ss.rev = changed_since(before), text, ss.rev + 1
    st.rerun()


def page_call() -> None:
    crumb("Call Mia")
    res = ss.result
    groups = assistant.open_by_topic(res, CHECKLIST)
    n_open = sum(len(g) for _, g in groups)
    st.markdown("<div class='pagehead'><h1>Call <em>Mia.</em></h1><span class='micro'>Planning team · ElevenLabs voice "
                "agent · English / Deutsch</span></div>", unsafe_allow_html=True)
    agent_id = os.getenv("ELEVENLABS_AGENT_ID")
    a, b, c = st.columns(3)
    if agent_id:
        from urllib.parse import urlencode
        variables = assistant.dynamic_variables(res, CHECKLIST, transcript().get("meetingName", ss.visit))
        url = "/app/static/voice.html?" + urlencode({"agent": agent_id, "vars": json.dumps(variables), "visit": ss.visit})
        a.link_button("🎙  Talk to Mia (live)", url, type="primary", use_container_width=True)
        if c.button("⤵  Pull in my last call", use_container_width=True, key="pull_live"):
            pull_live(agent_id)
    if b.button("☎  Demo call (simulated)", use_container_width=True, key="demo_call"):
        ss.pending_call = True
        st.rerun()
    left, right = st.columns([1, 1], gap="large")
    with left:
        st.markdown(f"<div class='h2'>Mia will ask<small>{n_open} question{'s' if n_open != 1 else ''}, topic by topic</small></div>",
                    unsafe_allow_html=True)
        for t, g in groups:
            with st.expander(f"{t} · {len(g)}", expanded=t == "Two answers to settle"):
                st.markdown("<ol class='qlist'>" + "".join(f"<li>{human_q(q)}</li>" for q in g) + "</ol>",
                            unsafe_allow_html=True)
        if not groups:
            st.markdown("<div class='note'>Nothing open — the checklist is complete.</div>", unsafe_allow_html=True)
    with right:
        st.markdown("<div class='h2'>What Mia noted<small>last call</small></div>", unsafe_allow_html=True)
        if ss.get("pending_call"):
            run_call()
        elif ss.call:
            st.markdown("".join(f"<div class='noted'><span>✓</span>{E(d)}</div>" for d in ss.deltas)
                        or "<div class='note'>No new answers from this call.</div>", unsafe_allow_html=True)
            if ss.call_unknown:
                st.markdown("<div class='note'><b>Couldn't answer:</b> " + " · ".join(E(t) for t in ss.call_unknown)
                            + " — stays open for the planner.</div>", unsafe_allow_html=True)
            if ss.call.get("audio"):
                components.iframe(f"/app/static/call.html?src=/app/static/calls/{ss.visit}&v={len(ss.notes)}", height=560)
            else:
                with st.expander("Call transcript", expanded=False):
                    for t in ss.call["turns"]:
                        who = "agent" if t["role"] == "agent" else "user"
                        st.markdown(f"<div class='bubble {who}'><small>{'Mia' if who == 'agent' else 'Homeowner'}</small>"
                                    f"{E(t['message'])}</div>", unsafe_allow_html=True)
        else:
            st.markdown("<div class='note'>No call yet. Talk to Mia live, or play the simulated demo call.</div>",
                        unsafe_allow_html=True)


def store_call(turns: list[dict]) -> None:
    """Call -> checklist: voice-scope answers as voice notes (voice agent), everything else via call_answers."""
    before = ss.result
    ss.notes = ss.notes + simulate.turns_to_notes(turns)
    try:
        items, unknown = call_answers.from_call(turns, CHECKLIST)
    except Exception:  # noqa: BLE001  storage of the rest degrades gracefully; voice notes still apply
        items, unknown = [], []
    ss.call_items, ss.call_unknown = list(ss.call_items) + items, unknown
    analyse()
    ss.deltas, ss.last_note, ss.rev = changed_since(before), None, ss.rev + 1


def pull_live(agent_id: str, cid: str | None = None) -> None:
    cid = cid if cid and cid != "latest" else assistant.latest_conversation_id(agent_id)
    if not cid:
        st.warning("No live conversation found yet — talk to Mia first.")
        return
    turns = assistant.fetch_turns(cid)
    with st.spinner("Storing Mia's answers on the checklist…"):
        store_call(turns)
    ss.call = {"turns": turns, "audio": None, "live": True}
    st.rerun()


def run_call() -> None:
    variables = assistant.dynamic_variables(ss.result, CHECKLIST, transcript().get("meetingName", ss.visit))
    recorded = Path(f"eval/calls/{ss.visit}.json")
    with st.spinner("Mia is calling the (simulated) homeowner…"):
        try:
            turns = simulate.simulate_call(variables, simulate.load_persona(ss.visit), max_turns=50, timeout_s=600)
        except Exception:  # noqa: BLE001  key / workspace not ready -> recorded simulation of the same agent
            turns = json.loads(recorded.read_text(encoding="utf-8")) if recorded.exists() else []
    for t in turns[:40]:
        who = "agent" if t["role"] == "agent" else "user"
        st.markdown(f"<div class='bubble {who}'><small>{'Mia' if who == 'agent' else 'Homeowner'}</small>"
                    f"{E(t['message'])}</div>", unsafe_allow_html=True)
        time.sleep(.15)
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
    with st.spinner("Storing Mia's answers on the checklist…"):
        store_call(turns)
    ss.call, ss.pending_call = {"turns": turns, "audio": audio}, False
    st.rerun()


def page_house() -> None:
    crumb("The house")
    res: ChecklistOutput = ss.result
    by_title = {}
    for it in CHECKLIST:
        by_title.setdefault(it.title, res.items.get(it.id))
    media = MEDIA.get(ss.visit, {})
    st.markdown("<div class='pagehead'><h1>The <em>house.</em></h1><span class='micro'>video with voice-over · "
                "before / after · 3D model</span></div>", unsafe_allow_html=True)
    pitch_r, size_r = by_title.get("Roof pitch"), by_title.get("Desired system size in kWp")
    pitch = building3d.pitch_degrees(pitch_r.value if pitch_r else None)
    kwp = building3d.kwp_from_size(size_r.value if size_r else None)
    with st.spinner("Reading the building's measurements from the conversation…"):
        bf = building.building_facts(transcript(), ss.notes)
    orientation = {"east-west": "east-west", "south": "south"}.get(getattr(bf, "roof_orientation", ""), "south")
    roof_flags = [f for f in res.flags if f.level == "high" and re.search(r"asbestos|roof", f.text, re.I)]
    status = pitch_r.status if pitch_r else "missing"
    gallery = Path(f"app/static/visits/{ss.visit}/gallery.json")
    have_media = Path("app/static/house/clips/outside.mp4").exists()
    vis = f"/app/static/visits/{ss.visit}"
    have_ba = (ROOT / f"app/static/visits/{ss.visit}/before.jpg").exists() and (ROOT / f"app/static/visits/{ss.visit}/after.jpg").exists()
    modes = ((["Video"] if have_media else []) + (["Before / after"] if have_ba else []) + ["3D model"]
             + (["Photo-real"] if gallery.exists() else []))
    t1, t2 = st.columns([4, 1], vertical_alignment="center")
    mode = t1.segmented_control("View", modes, default=modes[0], key="house_mode", label_visibility="collapsed") or modes[0]
    if mode == "Video":
        house_story.build(ss.visit, transcript(), res, bf)
        t2.markdown(f"<a class='fslink' target='_blank' href='/app/static/house/index.html?data="
                    f"/app/static/visits/{ss.visit}/house.json&fs=1'>⛶ Full screen</a>", unsafe_allow_html=True)
        components.iframe(f"/app/static/house/index.html?data=/app/static/visits/{ss.visit}/house.json&v={len(ss.notes)}",
                          height=600)
    elif mode == "Before / after":
        components.iframe(f"/app/static/compare.html?a={vis}/before.jpg&b={vis}/after.jpg", height=560)
    elif mode == "Photo-real":
        components.iframe(f"/app/static/gallery.html?data=/app/static/visits/{ss.visit}/gallery.json", height=560)
    else:
        components.iframe(building3d.house_url(bf, pitch, kwp, status, bool(roof_flags)) + "&v=2", height=560)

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
    if geo:
        colour = building3d.STATUS_COLOUR["danger" if roof_flags else status]
        st.markdown("<div class='h2'>Location<small>OpenStreetMap 3D · demo address</small></div>", unsafe_allow_html=True)
        components.iframe(building3d.map_url(geo[0], geo[1], "The site", facts[:4], colour), height=320)


# ================================================================== router
PAGES = {"overview": st.Page(page_overview, title="Overview", url_path="overview", default=True),
         "checklist": st.Page(page_checklist, title="Checklist", url_path="checklist"),
         "mia": st.Page(page_call, title="Call Mia", url_path="mia"),
         "house": st.Page(page_house, title="The house", url_path="house")}
pg = st.navigation(list(PAGES.values()), position="hidden")

_qp = st.query_params
want = _qp.get("visit") if _qp.get("visit") in visits else (ss.visit or ("transcript-1" if "transcript-1" in visits else next(iter(visits))))
set_visit(want)
if _qp.get("visit") != ss.visit:
    st.query_params["visit"] = ss.visit
ensure_result()

# old links: ?jump=checklist|call|house ; voice.html "Add to checklist": ?pull=<conversation id>
if _qp.get("pull") and ss.get("pulled") != _qp["pull"] and os.getenv("ELEVENLABS_AGENT_ID"):
    ss.pulled = _qp["pull"]
    try:
        pull_live(os.environ["ELEVENLABS_AGENT_ID"], _qp["pull"])
    except Exception as e:  # noqa: BLE001  (st.rerun's exception is not an Exception)
        st.warning(f"Could not pull the conversation yet: {e}")
if _qp.get("jump") in ("checklist", "call", "house"):
    target = {"checklist": "checklist", "call": "mia", "house": "house"}[_qp["jump"]]
    del st.query_params["jump"]
    st.switch_page(PAGES[target])

nav(PAGES)
pg.run()
