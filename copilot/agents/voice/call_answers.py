"""Mia's call -> one ItemResult per answered checklist item, with the person's exact words as evidence.

  answers = extract(turns, items)                 # LLM reads the call (traced OpenAI), returns CallAnswers
  results, unanswered = to_results(answers, turns, items)   # pure: quote check + option matching + per-title fan-out

Scope: items OUTSIDE the voice agent's transcript scope (copilot/agents/voice/prompt.py ITEMS). Voice-scope items
keep going through the voice agent as voice notes (simulate.turns_to_notes), which already settles conflicts with
call answers; doing both would double-count them. Rules (same as the rest of the pipeline):
  - the quote must really be in one of the person's turns (normalised substring), otherwise the answer is dropped
  - Radio/Checkbox values must map onto the item's exact options, otherwise -> needs_human with the words in the note
  - "don't know" / "later" / skipped -> no result (stays open for the planner)
  - source_agent="mia", Evidence(type="voice_note"); crosscheck later merges / flags disagreements, human
    corrections still win.
"""
from __future__ import annotations

import json
import os
import re

from pydantic import BaseModel

from copilot.checklist import FlatItem
from copilot.schema import Evidence, ItemResult


class CallAnswer(BaseModel):
    title: str                 # checklist title, exactly as listed
    value: list[str]           # one entry for single answers, several for multi-choice; free text as one string
    quote: str                 # the person's exact words that answer it (copied from a USER turn)
    unknown: bool = False      # person said they don't know / later / skip


class CallAnswers(BaseModel):
    answers: list[CallAnswer]


def _norm(t: str) -> str:
    return " ".join(re.sub(r"[^\w]+", " ", (t or "").lower()).split())


def voice_scope_titles() -> set[str]:
    from copilot.agents.voice.prompt import ITEMS
    return {t for t, _ in ITEMS.values()}


def in_scope(items: list[FlatItem], *, include_voice: bool = False) -> list[FlatItem]:
    from copilot.agents.voice.questions import spoken
    vs = voice_scope_titles()
    return [i for i in items if spoken(i) and (include_voice or i.title not in vs)]


def extract(turns: list[dict], items: list[FlatItem], *, include_voice: bool = False) -> CallAnswers:
    """LLM step (traced): which checklist questions did the person answer in this call, with what exact words."""
    from copilot.tracing import openai

    scope, seen, lines = in_scope(items, include_voice=include_voice), set(), []
    for it in scope:
        if it.title in seen:
            continue
        seen.add(it.title)
        opts = f" options: {[o for o in it.options if o]}" if it.type in ("Radio", "Checkbox") else " free text"
        lines.append(f"- {it.title} ({it.type};{opts})")
    convo = "\n".join(f"{'ASSISTANT' if t['role'] == 'agent' else 'PERSON'}: {t['message']}" for t in turns)
    system = ("You read a phone call between an assistant (Mia) and a homeowner/installer and fill checklist answers. "
              "For every checklist title below that the PERSON answered, return title (exactly as listed), value "
              "(Radio: exactly one option text; Checkbox: the option texts that apply; free text: one short string in "
              "the person's own words, numbers with units), and quote (copy the PERSON's exact words, verbatim, from "
              "one PERSON line). If the person said they don't know / later / skip, return the title with unknown=true "
              "and an empty value. Never answer from the ASSISTANT's words alone, never guess, skip titles that were "
              "not discussed. A 'yes'/'no' reply answers the question the assistant just asked.\n\nChecklist titles:\n"
              + "\n".join(lines))
    resp = openai.OpenAI().chat.completions.parse(
        model=os.getenv("OPENAI_MODEL", "gpt-5.5"), response_format=CallAnswers,
        messages=[{"role": "system", "content": system}, {"role": "user", "content": convo}])
    return resp.choices[0].message.parsed or CallAnswers(answers=[])


def _quote_ok(quote: str, turns: list[dict]) -> bool:
    q = _norm(quote)
    if not q:
        return False
    user = [_norm(t["message"]) for t in turns if t["role"] != "agent"]
    if any(q in u for u in user):
        return True
    words = q.split()   # tolerate a dropped filler word / punctuation in longer quotes
    return len(words) >= 4 and any(sum(w in set(u.split()) for w in words) / len(words) >= 0.85 for u in user)


def _match(values: list[str], item: FlatItem) -> list[str] | None:
    lookup = {_norm(o): o for o in item.options if o}
    out = []
    for v in values:
        hit = lookup.get(_norm(v))
        if hit is None:   # tolerate "yes, it is" -> Yes / "the detached one" for clear prefixes
            hit = next((o for k, o in lookup.items() if _norm(v).startswith(k + " ") or k == _norm(v)), None)
        if hit is None:
            return None
        if hit not in out:
            out.append(hit)
    return out or None


def to_results(answers: CallAnswers, turns: list[dict], items: list[FlatItem], *,
               include_voice: bool = False) -> tuple[list[ItemResult], list[str]]:
    """Pure: verified answers -> ItemResults on every in-scope item with that title. Returns (results, unknown titles)."""
    scope = in_scope(items, include_voice=include_voice)
    by_title: dict[str, list[FlatItem]] = {}
    for it in scope:
        by_title.setdefault(it.title, []).append(it)
    results, unknown = [], []
    for a in answers.answers:
        targets = by_title.get(a.title)
        if not targets:
            continue
        if a.unknown or not [v for v in a.value if v.strip()]:
            unknown.append(a.title)
            continue
        if not _quote_ok(a.quote, turns):
            continue                                   # the words aren't in the call -> drop, never invent
        ev = [Evidence(type="voice_note", quote=a.quote, source_agent="mia")]
        for it in targets:
            if it.type == "Radio":
                m = _match(a.value[:1], it)
                val, status = (m[0], "filled") if m else (None, "needs_human")
            elif it.type == "Checkbox":
                m = _match(a.value, it)
                val, status = (m, "filled") if m else (None, "needs_human")
            else:
                val, status = "; ".join(v.strip() for v in a.value if v.strip()), "filled"
            results.append(ItemResult(item_id=it.id, value=val, status=status, confidence=0.85 if val else 0.4,
                                      evidence=ev, source_agent="mia",
                                      note=None if val else f"Said on the call: “{a.quote}” — pick the option"))
    return results, unknown


def from_call(turns: list[dict], items: list[FlatItem], *,
              include_voice: bool = False) -> tuple[list[ItemResult], list[str]]:
    if not turns or not os.getenv("OPENAI_API_KEY"):
        return [], []
    return to_results(extract(turns, items, include_voice=include_voice), turns, items, include_voice=include_voice)


def dump(results: list[ItemResult]) -> str:
    return json.dumps([r.model_dump() for r in results], ensure_ascii=False)
