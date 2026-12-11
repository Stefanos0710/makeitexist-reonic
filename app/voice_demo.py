"""Voice agent demo (Harismitha): conversation -> checklist items with evidence -> 'before you leave' voice call.

  streamlit run app/voice_demo.py

1. Pick a Reonic transcript / our test case, or upload a voice note (ElevenLabs Scribe).
2. The voice agent fills the conversation items; every answer shows the quote + timestamp it comes from.
3. Flags + open questions; talk to the ElevenLabs "Before You Leave" agent, pull the call back in -> items update.
4. Correct any answer by hand -> stored as a user correction (never overwritten by a re-run)."""
from __future__ import annotations

import json
import os
import re
import sys
import tempfile
from pathlib import Path

import streamlit as st
import streamlit.components.v1 as components

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
os.chdir(ROOT)

from app import building3d  # noqa: E402
from copilot.agents.base import VisitContext  # noqa: E402
from copilot.agents.voice import agent as voice  # noqa: E402
from copilot.agents.voice import assistant, simulate  # noqa: E402
from copilot.agents.voice.prompt import ITEMS as VOICE_ITEMS  # noqa: E402
from copilot.checklist import flatten, load_checklist  # noqa: E402
from copilot.crosscheck import merge  # noqa: E402
from copilot.schema import ChecklistOutput, Evidence, ItemResult  # noqa: E402

st.set_page_config(page_title="Site Visit Copilot · Voice", layout="wide")
CHECKLIST = flatten(load_checklist("data/checklist.example.en.json"))
VOICE_TITLES = [t for t, _ in VOICE_ITEMS.values()]
VOICE_LIST = [i for i in CHECKLIST if i.title in VOICE_TITLES]
STATUS = {"filled": ("🟢", "filled"), "conflict": ("🟠", "conflict"), "needs_human": ("🟡", "needs human"),
          "missing": ("⚪", "missing")}

ss = st.session_state
ss.setdefault("notes", [])          # extra voice notes (uploaded audio, assistant calls)
ss.setdefault("overrides", {})      # item_id -> ItemResult(source_agent="user")
ss.setdefault("result", None)

# ------------------------------------------------------------------ inputs
st.sidebar.header("1 · The visit")
sources = {p.stem: p for p in sorted(Path("data/transcripts").glob("*.json"))}
sources |= {f"case: {p.parent.name}": p for p in sorted(Path("eval/cases").glob("*/transcript.json"))}
choice = st.sidebar.selectbox("Conversation", list(sources) or ["(none)"])
transcript = json.loads(sources[choice].read_text(encoding="utf-8")) if choice in sources else None
if transcript:
    st.sidebar.caption(f"{transcript.get('meetingName', '')} · {len(transcript.get('segments', []))} segments")

audio = st.sidebar.file_uploader("Consultant voice note (optional)", type=["m4a", "mp3", "wav", "webm", "ogg"])
if audio and st.sidebar.button("Transcribe voice note"):
    with tempfile.NamedTemporaryFile(suffix=Path(audio.name).suffix, delete=False) as f:
        f.write(audio.getvalue())
    with st.spinner("Transcribing (ElevenLabs Scribe)…"):
        ss.notes.append(voice.transcribe(f.name))
for n, note in enumerate(ss.notes):
    st.sidebar.text_area(f"Voice note {n + 1}", note, height=80, disabled=True)

if not os.getenv("OPENAI_API_KEY"):
    st.sidebar.warning("No OPENAI_API_KEY in .env: only cached results are shown.")

run = st.sidebar.button("▶ Run voice agent", type="primary", use_container_width=True)
if st.sidebar.button("Reset corrections & notes"):
    ss.notes, ss.overrides, ss.result, ss.call = [], {}, None, None


def analyse() -> None:
    ctx = VisitContext(checklist_items=CHECKLIST, transcript=transcript, voice_notes=list(ss.notes),
                       user_overrides=dict(ss.overrides))
    out = voice.run(ctx)
    flags = list(out.flags)
    items = merge(out.items + list(ss.overrides.values()), VOICE_LIST, flags)
    ss.result = ChecklistOutput(items=items, flags=flags)


if run:
    with st.spinner("Reading the conversation (OpenAI, chunked + cached)…"):
        analyse()

# ------------------------------------------------------------------ output
st.title("Site Visit Copilot · conversation → checklist")
res: ChecklistOutput | None = ss.result
if res is None:
    st.info("Pick a conversation on the left and press **Run voice agent**.")
    st.stop()

segs = (transcript or {}).get("segments", [])


def ev_line(e: Evidence) -> str:
    if e.type == "transcript" and e.segment is not None and e.segment < len(segs):
        s = segs[e.segment]
        t = s.get("timeSeconds") or 0
        return f"🗣️ `{int(t) // 60:02d}:{int(t) % 60:02d}` {s.get('speaker', '')}: “{e.quote}”"
    if e.type == "voice_note":
        return f"🎙️ voice note {(e.segment or 0) + 1}: “{e.quote}”"
    return f"{e.type}: {e.quote or e.file or ''}"


counts = {k: sum(r.status == k for r in res.items.values()) for k in STATUS}
c = st.columns(4)
for col, (k, (icon, label)) in zip(c, STATUS.items()):
    col.metric(f"{icon} {label}", counts[k])

left, right = st.columns([3, 2])
with left:
    st.subheader("2 · Checklist items from the conversation")
    seen = set()
    for it in VOICE_LIST:
        if it.title in seen:   # titles that repeat (date of birth) shown once
            continue
        seen.add(it.title)
        r = res.items.get(it.id) or ItemResult(item_id=it.id)
        icon, label = STATUS[r.status]
        val = ", ".join(r.value) if isinstance(r.value, list) else (r.value or "—")
        who = " · ✍️ corrected" if r.source_agent == "user" else ""
        with st.expander(f"{icon} **{it.title}** — {val}  ·  _{label}{who}_", expanded=r.status == "conflict"):
            if r.confidence:
                st.caption(f"confidence {r.confidence:.0%}")
            for e in r.evidence:
                st.markdown(ev_line(e))
            if r.note:
                st.caption(r.note)
            opts = [o for o in it.options if o] if it.type in ("Radio", "Checkbox") else []
            k = f"fix_{it.id}"
            if it.type == "Radio":
                new = st.selectbox("Correct", ["—"] + opts, key=k)
            elif it.type == "Checkbox":
                new = st.multiselect("Correct", opts, key=k) or "—"
            else:
                new = st.text_input("Correct", key=k) or "—"
            if st.button("Save correction", key=f"save_{it.id}") and new != "—":
                for same in (i for i in VOICE_LIST if i.title == it.title):
                    ss.overrides[same.id] = ItemResult(
                        item_id=same.id, value=new, status="filled", confidence=1.0, source_agent="user",
                        evidence=[Evidence(type="user", quote="corrected by the consultant", source_agent="user")])
                analyse()
                st.rerun()

with right:
    st.subheader("Flags")
    for f in res.flags:
        st.markdown(f"{ {'high': '🔴', 'medium': '🟠', 'low': '🔵'}[f.level] } {f.text}")
    if not res.flags:
        st.caption("No flags.")

    st.subheader("3 · Before you leave")
    qs = assistant.open_questions(res, VOICE_LIST)
    st.markdown("\n".join(f"{n}. {q}" for n, q in enumerate(qs, 1)) or "Nothing open 🎉")
    agent_id = os.getenv("ELEVENLABS_AGENT_ID")
    if agent_id and os.getenv("ELEVENLABS_API_KEY") and qs:
        visit = choice.split(": ")[-1]
        st.caption(f"Simulated customer: `eval/personas/{visit}.md`" if Path(f"eval/personas/{visit}.md").exists()
                   else "Simulated customer: generic homeowner")
        with_audio = st.checkbox("Also render the call as audio (2 voices)", value=True)
        if st.button("🤖 Simulate customer call", type="primary"):
            with st.spinner("ElevenLabs: our assistant is calling the simulated homeowner…"):
                turns = simulate.simulate_call(
                    assistant.dynamic_variables(res, VOICE_LIST, (transcript or {}).get("meetingName", visit)),
                    simulate.load_persona(visit), agent_id)
            ss.call = {"turns": turns, "audio": None}
            if with_audio:
                with st.spinner("Rendering the call audio…"):
                    ss.call["audio"] = str(simulate.render_audio(turns, f"out/media/calls/{visit}.mp3"))
            ss.notes += simulate.turns_to_notes(turns)
            with st.spinner("Updating the checklist from the call…"):
                analyse()
            st.rerun()
    if ss.get("call"):
        with st.expander("📞 Last simulated call", expanded=True):
            if ss.call.get("audio"):
                st.audio(ss.call["audio"])
            for t in ss.call["turns"]:
                with st.chat_message("assistant" if t["role"] == "agent" else "user"):
                    st.write(t["message"])
    if agent_id:
        st.caption("Talk to the ElevenLabs assistant: it asks exactly these questions.")
        components.html(assistant.widget_html(
            assistant.dynamic_variables(res, VOICE_LIST, (transcript or {}).get("meetingName", "this visit")),
            agent_id), height=430)
        if os.getenv("ELEVENLABS_API_KEY") and st.button("⤵ Pull in the last call"):
            cid = assistant.latest_conversation_id(agent_id)
            if cid:
                ss.notes += assistant.fetch_conversation(cid)
                with st.spinner("Updating the checklist from the call…"):
                    analyse()
                st.rerun()
            else:
                st.warning("No call found yet.")
    else:
        st.caption("Set ELEVENLABS_AGENT_ID in .env to talk to the assistant here.")

st.subheader("4 · The building (free 3D map: OpenStreetMap + PVGIS)")
by_title = {}
for it in VOICE_LIST:
    by_title.setdefault(it.title, res.items.get(it.id))
c1, c2 = st.columns([3, 1])
address = c1.text_input("Visit address (demo: the Reonic transcripts are fictional and have no address)",
                        value=ss.get("address", "Freising, Germany"))
orientation = c2.selectbox("Roof orientation", list(building3d.ORIENTATION), index=1)
ss.address = address
try:
    geo = building3d.geocode(address)
except Exception as e:  # noqa: BLE001
    geo = None
    st.warning(f"Geocoding failed: {e}")
if geo:
    lat, lon, label = geo
    pitch_r, size_r = by_title.get("Roof pitch"), by_title.get("Desired system size in kWp")
    pitch = building3d.pitch_degrees(pitch_r.value if pitch_r else None)
    kwp = building3d.kwp_from_size(size_r.value if size_r else None)
    est = building3d.pvgis_yield(lat, lon, kwp or 10.0, pitch or 30.0, orientation)
    roof_flags = [f for f in res.flags if f.level == "high" and re.search(r"asbestos|roof", f.text, re.I)]
    colour = building3d.STATUS_COLOUR["danger" if roof_flags else (pitch_r.status if pitch_r else "missing")]
    facts = [("Roof pitch", f"{pitch:g}°" if pitch else "missing (30° assumed)"),
             ("Orientation", orientation),
             ("System size", f"{size_r.value} (≈{kwp:g} kWp)" if kwp else "unknown (10 kWp assumed)"),
             ("PVGIS yield (estimate)", f"{est:,} kWh/year" if est else "n/a")]
    facts += [("⚠ Flag", f.text[:80]) for f in roof_flags]
    components.html(building3d.map_html(lat, lon, label.split(",")[0], facts, colour), height=480)
    st.caption(f"{label} · building colour = roof status · yield is a PVGIS estimate (14 % losses), not an offer.")

if segs:
    with st.expander("Full transcript"):
        cited = {e.segment for r in res.items.values() for e in r.evidence if e.type == "transcript"}
        for i, s in enumerate(segs):
            line = f"`{i:>3}` **{s.get('speaker', '')}**: {s.get('text', '')}"
            st.markdown(f"🟨 {line}" if i in cited else line)
