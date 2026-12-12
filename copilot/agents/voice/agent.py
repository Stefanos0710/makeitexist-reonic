"""Voice / transcript agent (owner: Harismitha).

transcript + consultant voice notes
  ──► extract  (LLM, structured output TranscriptFacts per chunk, cached)      copilot/agents/voice/extract.py
  ──► decide   (pure Python: quote verification, option matching, statuses)  this file
  ──► ItemResults with segment + verbatim quote as evidence, plus flags

Items (matched by title, every id with that title is filled): desired system size, smart energy management,
timeline, competing offer, other wishes, listed building, ownership, hot water supply + info, solar thermal,
existing PV + details, date of birth.

Guarantees (the "never guess" rules):
- A fact whose quote cannot be found in the cited (or any) segment is discarded: no hallucinated evidence.
- Choice values must match a checklist option exactly, otherwise needs_human with what was heard in the note.
- Hedged statements ("I think…") -> needs_human with the candidate in the note, value empty.
- If the conversation contains two different answers (self-correction, homeowner vs consultant), each is returned
  as its own candidate, so the crosscheck marks the item `conflict`. We never pick a winner.
"""
from __future__ import annotations

import os
import re
from collections import defaultdict

from copilot.agents.base import AgentOutput, VisitContext
from copilot.agents.voice.extract import Segment, build_segments, extract_all
from copilot.agents.voice.prompt import ITEMS
from copilot.agents.voice.schema import TranscriptFact
from copilot.checklist import FlatItem
from copilot.schema import Evidence, Flag, ItemResult
from copilot.tracing import observe

CONF = {"explicit": 0.9, "implied": 0.7}
SINGLE_VALUE_FREETEXT = {"date_of_birth", "roof_pitch"}  # differing values -> conflict instead of being joined


@observe(name="voice.transcribe")
def transcribe(audio_path: str) -> str:
    """Consultant voice note (m4a/mp3/wav) -> text. Feed the result into ctx.voice_notes.
    ElevenLabs Scribe when ELEVENLABS_API_KEY is set (VOICE_STT=openai forces OpenAI), else OPENAI_STT_MODEL."""
    if os.getenv("ELEVENLABS_API_KEY") and os.getenv("VOICE_STT", "elevenlabs") == "elevenlabs":
        import httpx

        with open(audio_path, "rb") as f:
            r = httpx.post("https://api.elevenlabs.io/v1/speech-to-text",
                           headers={"xi-api-key": os.environ["ELEVENLABS_API_KEY"]},
                           data={"model_id": os.getenv("ELEVENLABS_STT_MODEL", "scribe_v1")},
                           files={"file": (os.path.basename(audio_path), f)}, timeout=120)
        r.raise_for_status()
        return r.json()["text"]

    from copilot.tracing import openai

    client = openai.OpenAI()
    with open(audio_path, "rb") as f:
        resp = client.audio.transcriptions.create(model=os.getenv("OPENAI_STT_MODEL", "gpt-4o-transcribe"), file=f)
    return resp.text


# ---------------------------------------------------------------- helpers (pure)

def _norm(text: str) -> str:
    return " ".join(re.sub(r"[^\w]+", " ", text.lower()).split())


def verify_quote(fact: TranscriptFact, segs: list[Segment]) -> list[Segment] | None:
    """Return the segments that really contain the quote, or None if it can't be found anywhere.
    Accepts the cited segments first; if the model mis-numbered them, searches the whole conversation."""
    q = _norm(fact.quote)
    if not q:
        return None
    by_idx = {s.index: s for s in segs}
    cited = [by_idx[i] for i in fact.segment_indices if i in by_idx]
    if cited and q in _norm(" ".join(s.text for s in cited)):
        # point at the segment that really holds the words (the model often also cites the question before it)
        exact = [s for s in cited if q in _norm(s.text)]
        if exact:
            return exact
        qw = set(q.split())
        return sorted(cited, key=lambda s: -len(qw & set(_norm(s.text).split())))
    hits = [s for s in segs if q in _norm(s.text)]
    if hits:
        return hits[:1]
    # tolerate tiny copy differences (punctuation, a dropped filler word) within the cited segments
    words = q.split()
    cited_words = set(_norm(" ".join(s.text for s in cited)).split())
    if cited and len(words) >= 4 and sum(w in cited_words for w in words) / len(words) >= 0.85:
        return cited
    return None


def match_options(values: list[str], item: FlatItem) -> list[str] | None:
    """Map model values onto exact option texts (case/space-insensitive). None if anything doesn't match."""
    lookup = {_norm(o): o for o in item.options if o}
    out = []
    for v in values:
        hit = lookup.get(_norm(v))
        if hit is None:
            return None
        if hit not in out:
            out.append(hit)
    return out or None


def _evidence(fact: TranscriptFact, segs: list[Segment]) -> list[Evidence]:
    s = segs[0]
    return [Evidence(type="voice_note" if s.kind == "voice_note" else "transcript",
                     segment=s.source_index, quote=fact.quote, source_agent="voice")]


# ---------------------------------------------------------------- decision layer (pure, offline-testable)

def decide(ctx: VisitContext, segs: list[Segment], facts: list[TranscriptFact]) -> AgentOutput:
    by_title: dict[str, list[FlatItem]] = defaultdict(list)
    for it in ctx.checklist_items:
        by_title[it.title].append(it)

    # per item key: (value, confidence, evidence, note, segment index, corrects_earlier)
    answered: dict[str, list[tuple]] = defaultdict(list)
    unsure: dict[str, list[tuple[str, list[Evidence]]]] = defaultdict(list)
    discarded = 0

    for f in facts:
        title = ITEMS.get(f.item_key, (None,))[0]
        targets = by_title.get(title or "")
        if not targets:
            continue
        found = verify_quote(f, segs)
        if found is None:
            discarded += 1
            continue
        ev = _evidence(f, found)
        item = targets[0]
        if item.type in ("Radio", "Checkbox"):
            opts = match_options(f.values, item)
            if opts is None or (item.type == "Radio" and len(opts) != 1):
                unsure[f.item_key].append((f"heard {f.values!r}, which is not one of the options", ev))
                continue
            value: object = opts[0] if item.type == "Radio" else opts
        else:
            value = "; ".join(v.strip() for v in f.values if v.strip())
            if not value:
                continue
        if f.certainty == "uncertain":
            unsure[f.item_key].append((f"speaker was unsure: candidate {value!r}", ev))
            continue
        answered[f.item_key].append((value, CONF[f.certainty], ev, f.note, found[0].index, f.corrects_earlier))

    items: list[ItemResult] = []
    results: dict[str, list] = {}

    def emit(key: str, value, conf: float, ev: list[Evidence], note: str | None, status="filled"):
        for it in by_title[ITEMS[key][0]]:
            items.append(ItemResult(item_id=it.id, value=value, status=status, confidence=conf,
                                    evidence=ev, note=note or None, source_agent="voice"))
        results.setdefault(key, []).append(value)

    for key, cands in answered.items():
        item = by_title[ITEMS[key][0]][0]
        cands = sorted(cands, key=lambda t: t[4])  # conversation order
        if item.type == "Freetext" and key not in SINGLE_VALUE_FREETEXT:
            parts = list(dict.fromkeys(str(t[0]) for t in cands))
            emit(key, "; ".join(parts), max(t[1] for t in cands), [e for t in cands for e in t[2]], None)
            continue
        if item.type == "Checkbox":  # multiple choice: separate mentions add up (tank + attic heater), no conflict
            union = list(dict.fromkeys(v for t in cands for v in t[0]))
            emit(key, union, max(t[1] for t in cands), [e for t in cands for e in t[2]],
                 "; ".join(n for n in (t[3] for t in cands) if n))
            continue
        revised = ""
        last_fix = max((i for i, t in enumerate(cands) if t[5]), default=None)
        if last_fix is not None:  # explicit self-correction: keep the revision, mention what it replaced
            earlier = [t for t in cands[:last_fix] if t[0] != cands[last_fix][0]]
            revised = "; ".join(f"revised from {t[0]!r} (segment {t[2][0].segment})" for t in earlier)
            cands = cands[last_fix:]
        groups: dict[str, list] = defaultdict(list)
        for t in cands:
            groups[repr(sorted(t[0]) if isinstance(t[0], list) else t[0])].append(t)
        for g in groups.values():  # >1 group -> crosscheck marks conflict, we don't pick
            notes = "; ".join([n for n in (t[3] for t in g) if n] + ([revised] if revised else []))
            emit(key, g[0][0], max(t[1] for t in g), [e for t in g for e in t[2]], notes)

    for key, entries in unsure.items():
        if key in answered:
            continue
        emit(key, None, 0.0, [e for _, ev in entries for e in ev],
             "Not confirmed in the conversation: " + "; ".join(n for n, _ in entries), status="needs_human")

    return AgentOutput(items=items, flags=_flags(results, unsure, answered, by_title, discarded))


def _flags(results, unsure, answered, by_title, discarded) -> list[Flag]:
    def ids(key: str) -> list[str]:
        return [it.id for it in by_title.get(ITEMS[key][0], [])]

    flags: list[Flag] = []
    if "Yes" in results.get("listed_building", []):
        flags.append(Flag(level="high", item_ids=ids("listed_building"),
                          text="Listed building (heritage protection) mentioned: permit needed before PV planning."))
    if "Not the owner" in results.get("ownership", []):
        flags.append(Flag(level="high", item_ids=ids("ownership"),
                          text="Customer is not the owner: owner's written consent needed."))
    if "Yes" in results.get("existing_pv", []) and "existing_pv_details" not in answered:
        flags.append(Flag(level="medium", item_ids=ids("existing_pv") + ids("existing_pv_details"),
                          text="Existing PV mentioned but no kWp / inverter / year: ask before leaving."))
    if "Yes" in results.get("competing_offer", []):
        flags.append(Flag(level="low", item_ids=ids("competing_offer"),
                          text="Competing offer received: send our offer quickly."))
    open_keys = [k for k in unsure if k not in answered]
    if open_keys:
        flags.append(Flag(level="medium", item_ids=[i for k in open_keys for i in ids(k)],
                          evidence=[e for k in open_keys for _, ev in unsure[k] for e in ev],
                          text="Customer unsure or answer unclear, confirm before leaving: "
                               + ", ".join(ITEMS[k][0] for k in open_keys)))
    if discarded:
        flags.append(Flag(level="low", text=f"Voice agent discarded {discarded} extracted fact(s) whose quote "
                                            "was not found in the transcript (possible hallucination)."))
    return flags


def _report(ctx: VisitContext, segs, facts, out: AgentOutput) -> None:
    """Langfuse: metadata + scores on the current trace (no-op without keys; never breaks the pipeline)."""
    try:
        from copilot.agents.voice.extract import system_prompt
        from copilot.tracing import get_client

        lf = get_client()
        if lf is None:
            return
        discarded = next((int(f.text.split()[3]) for f in out.flags if "discarded" in f.text), 0)
        needs_human = sum(i.status == "needs_human" for i in out.items)
        lf.update_current_span(metadata={
            "prompt": system_prompt(ctx.checklist_items)[1],
            "meeting": (ctx.transcript or {}).get("meetingName"),
            "segments": len(segs), "voice_notes": len(ctx.voice_notes), "facts": len(facts),
            "items": len(out.items), "flags": len(out.flags)})
        lf.score_current_trace(name="voice_discarded_quotes", value=discarded,
                               comment="facts dropped because their quote was not in the transcript")
        lf.score_current_trace(name="voice_needs_human", value=needs_human)
    except Exception:  # noqa: BLE001
        pass


@observe(name="voice")
def run(ctx: VisitContext) -> AgentOutput:
    segs = build_segments(ctx.transcript, ctx.voice_notes)
    if not segs:
        return AgentOutput()
    facts = extract_all(segs, ctx.checklist_items)
    out = decide(ctx, segs, facts)
    _report(ctx, segs, facts, out)
    return out
