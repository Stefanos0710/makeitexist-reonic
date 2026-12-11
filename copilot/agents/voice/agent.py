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
SINGLE_VALUE_FREETEXT = {"date_of_birth"}  # differing values -> conflict instead of being joined


@observe(name="voice.transcribe")
def transcribe(audio_path: str) -> str:
    """Consultant voice note (m4a/mp3/wav) -> text, via OPENAI_STT_MODEL. Feed the result into ctx.voice_notes."""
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
        return cited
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

    answered: dict[str, list[tuple[object, float, list[Evidence], str]]] = defaultdict(list)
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
        answered[f.item_key].append((value, CONF[f.certainty], ev, f.note))

    items: list[ItemResult] = []
    results: dict[str, list] = {}

    def emit(key: str, value, conf: float, ev: list[Evidence], note: str | None, status="filled"):
        for it in by_title[ITEMS[key][0]]:
            items.append(ItemResult(item_id=it.id, value=value, status=status, confidence=conf,
                                    evidence=ev, note=note or None, source_agent="voice"))
        results.setdefault(key, []).append(value)

    for key, cands in answered.items():
        item = by_title[ITEMS[key][0]][0]
        if item.type == "Freetext" and key not in SINGLE_VALUE_FREETEXT:
            parts = list(dict.fromkeys(str(v) for v, *_ in cands))
            emit(key, "; ".join(parts), max(c for _, c, *_ in cands), [e for *_, ev, _ in cands for e in ev], None)
            continue
        groups: dict[str, list] = defaultdict(list)
        for v, c, ev, note in cands:
            groups[repr(sorted(v) if isinstance(v, list) else v)].append((v, c, ev, note))
        for g in groups.values():  # >1 group -> crosscheck marks conflict, we don't pick
            notes = "; ".join(n for *_, n in g if n)
            emit(key, g[0][0], max(c for _, c, *_ in g), [e for *_, ev, _ in g for e in ev], notes)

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


@observe(name="voice")
def run(ctx: VisitContext) -> AgentOutput:
    segs = build_segments(ctx.transcript, ctx.voice_notes)
    if not segs:
        return AgentOutput()
    return decide(ctx, segs, extract_all(segs, ctx.checklist_items))
