"""'Before you leave' voice assistant (ElevenLabs Conversational AI).

The agent itself lives in ElevenLabs (ELEVENLABS_AGENT_ID): voice, turn-taking, speech recognition, LLM are theirs.
Its prompt uses two dynamic variables that we fill per visit:
  {{open_questions}}  numbered list of what the checklist still needs (missing / needs_human / conflict)
  {{visit_name}}      e.g. the meeting name
Flow:  checklist output ──open_questions()──► ElevenLabs agent talks to consultant / homeowner
       ──conversation id──► fetch_conversation() ──► Q/A pairs become voice notes ──► voice agent (same quote
       checks) ──► crosscheck re-merge. So answers from the call carry evidence type `voice_note`."""
from __future__ import annotations

import html
import json
import os
import re

from copilot.checklist import FlatItem
from copilot.schema import ChecklistOutput
from copilot.tracing import observe

API = "https://api.elevenlabs.io/v1"
MAX_QUESTIONS = None   # no cap: Mia goes topic by topic and the person can skip a part


# follow-up item -> (parent title, parent value that makes the follow-up pointless)
SKIP_IF = {"Details of the existing system (kWp, inverter type, year installed)":
           ("Existing PV system (incl. balcony solar)", "No"),
           "Photos of the solar thermal system": ("Is there a solar thermal system?", "No")}


def _q(item: FlatItem, status: str, note: str | None) -> str:
    from copilot.agents.voice.questions import question

    if item.type == "Image":
        q = f"Please take a photo: {item.title}."
    else:
        ask = question(item).en
        q = item.title + (f' — ask like: "{ask}"' if status != "conflict" and ask.rstrip("?") != item.title.rstrip("?") else "")
        if item.type in ("Radio", "Checkbox"):
            q += f" (options: {', '.join(o for o in item.options if o)})"
    if status == "conflict" and note:
        heard = re.findall(r"says (.+?)(?=; \w+ says |$)", note)
        q = f"CONFLICT — we heard {' and '.join(heard) if heard else note}. Ask which is right: {q}"
    return q


def open_by_topic(output: ChecklistOutput, items: list[FlatItem]) -> list[tuple[str, list[str]]]:
    """What Mia should ask, grouped: [('Two answers to settle', [...]), ('Customer wishes', [...]), ...].
    Only spoken items (no photos / signatures / photo tick lists); hidden conditional items never appear (crosscheck only
    marks VISIBLE items missing) and SKIP_IF follow-ups are dropped; one question per title; within a topic required
    items come first."""
    from copilot.agents.voice.questions import TOPICS, question, spoken

    by_id = {i.id: i for i in items}
    value_by_title = {by_id[k].title: r.value for k, r in output.items.items() if k in by_id}
    rank = {"conflict": 0, "needs_human": 1, "missing": 2}
    open_ = [(rank[r.status], not by_id[k].required, k, r) for k, r in output.items.items()
             if r.status in rank and k in by_id and spoken(by_id[k])
             and not (by_id[k].title in SKIP_IF
                      and value_by_title.get(SKIP_IF[by_id[k].title][0]) == SKIP_IF[by_id[k].title][1])]
    groups: dict[str, list[str]] = {"Two answers to settle": [], **{t: [] for t in TOPICS}}
    seen = set()
    for st, _, k, r in sorted(open_, key=lambda t: t[:2]):
        it = by_id[k]
        if it.title in seen:          # repeated titles (date of birth, meter number in two blocks) -> ask once
            continue
        seen.add(it.title)
        groups["Two answers to settle" if st == 0 else question(it).topic].append(_q(it, r.status, r.note))
    return [(t, qs) for t, qs in groups.items() if qs]


def open_questions(output: ChecklistOutput, items: list[FlatItem], limit: int | None = MAX_QUESTIONS) -> list[str]:
    """Flat list in speaking order: conflicts first, then topic by topic (required first)."""
    out = [q for _, qs in open_by_topic(output, items) for q in qs]
    return out[:limit] if limit else out


def dynamic_variables(output: ChecklistOutput, items: list[FlatItem], visit_name: str = "site visit") -> dict:
    groups = open_by_topic(output, items)
    qs = [q for _, g in groups for q in g]
    by_id = {i.id: i for i in items}
    noted, seen = [], set()
    for k, r in output.items.items():   # what is already known, so the agent can refer to it ("you mentioned …")
        it = by_id.get(k)
        if it and r.status == "filled" and it.title not in seen and r.value not in (None, "", [], {}):
            seen.add(it.title)
            val = ", ".join(r.value) if isinstance(r.value, list) else str(r.value)
            short = val if len(val) <= 80 else val[:80].rsplit(" ", 1)[0] + "…"   # cut at a word, not mid-word
            noted.append(f"{it.title.rstrip('?')}: {short}")
    lines, n = [], 0
    for topic, g in groups:
        lines.append(f"## {topic} ({len(g)})")
        for q in g:
            n += 1
            lines.append(f"{n}. {q}")
    return {"open_questions": "\n".join(lines) or "Nothing open.",
            "topics_overview": " · ".join(f"{t} {len(g)}" for t, g in groups) or "nothing open",
            "visit_name": visit_name, "n_open": str(len(qs)) if qs else "no",
            "context_notes": "; ".join(noted[:6]) or "nothing yet"}


def widget_html(variables: dict, agent_id: str | None = None) -> str:
    """ElevenLabs' own embeddable widget; render with streamlit.components.v1.html(widget_html(...), height=420)."""
    agent_id = agent_id or os.environ["ELEVENLABS_AGENT_ID"]
    dv = html.escape(json.dumps(variables), quote=True)
    return (f'<elevenlabs-convai agent-id="{html.escape(agent_id)}" dynamic-variables="{dv}"></elevenlabs-convai>'
            '<script src="https://unpkg.com/@elevenlabs/convai-widget-embed" async type="text/javascript"></script>')


@observe(name="voice.assistant")
def fetch_conversation(conversation_id: str) -> list[str]:
    """Finished ElevenLabs call -> voice notes ('Q: … / A: …' per answered question) for ctx.voice_notes."""
    import httpx

    r = httpx.get(f"{API}/convai/conversations/{conversation_id}",
                  headers={"xi-api-key": os.environ["ELEVENLABS_API_KEY"]}, timeout=60)
    r.raise_for_status()
    notes, question = [], ""
    for turn in r.json().get("transcript", []):
        msg = (turn.get("message") or "").strip()
        if not msg:
            continue
        if turn.get("role") == "agent":
            question = msg
        else:
            notes.append(f"Voice assistant call. Q: {question} A: {msg}" if question else f"Voice assistant call: {msg}")
    return notes


def latest_conversation_id(agent_id: str | None = None) -> str | None:
    """Most recent call of our agent (handy in the demo: 'pull in the call I just made')."""
    import httpx

    r = httpx.get(f"{API}/convai/conversations", params={"agent_id": agent_id or os.environ["ELEVENLABS_AGENT_ID"],
                                                         "page_size": 1},
                  headers={"xi-api-key": os.environ["ELEVENLABS_API_KEY"]}, timeout=30)
    r.raise_for_status()
    convs = r.json().get("conversations", [])
    return convs[0]["conversation_id"] if convs else None


def fetch_turns(conversation_id: str) -> list[dict]:
    """Finished ElevenLabs conversation -> [{'role': 'agent'|'user', 'message': str}] (for display + turns_to_notes)."""
    import httpx

    r = httpx.get(f"{API}/convai/conversations/{conversation_id}",
                  headers={"xi-api-key": os.environ["ELEVENLABS_API_KEY"]}, timeout=60)
    r.raise_for_status()
    return [{"role": "agent" if t.get("role") == "agent" else "user", "message": (t.get("message") or "").strip()}
            for t in r.json().get("transcript", []) if (t.get("message") or "").strip()]


def conversation_done(conversation_id: str) -> bool:
    """ElevenLabs finishes processing a call a few seconds after it ends; only then is the transcript complete."""
    import httpx

    r = httpx.get(f"{API}/convai/conversations/{conversation_id}",
                  headers={"xi-api-key": os.environ["ELEVENLABS_API_KEY"]}, timeout=30)
    r.raise_for_status()
    return r.json().get("status") in ("done", "failed")
