"""Cross-checker: merges candidate answers for the same item from different agents.
- agree -> filled, confidence up, evidence merged
- disagree -> status conflict. We do NOT resolve it: value stays empty, every candidate is listed with its
  evidence in the note + a Flag. Only a human correction (source_agent="user") sets the value.
- visible item with no answer -> missing (+ what to ask for)"""
from __future__ import annotations

from collections import defaultdict

from copilot.checklist import FlatItem, is_visible
from copilot.schema import CONFIDENCE_GATE, Flag, ItemResult, SourceAnswer


def _answer_key(value):
    return repr(sorted(value) if isinstance(value, list) else value)


def source_answers(item: ItemResult) -> list[SourceAnswer]:
    if item.candidates:
        return item.candidates
    if isinstance(item.value, (str, list)) and item.value:
        return [SourceAnswer(value=item.value, source_agent=item.source_agent,
                             tentative=item.status != "filled", evidence=item.evidence)]
    return []


def evidence_refs(item: ItemResult) -> set[str]:
    return {
        e.file or (f"segment:{e.segment}" if e.segment is not None else f"{e.type}:{e.quote}")
        for e in item.evidence
        if e.file or e.segment is not None or (e.quote and e.type in ("voice_note", "transcript", "geo"))
    }


def merge(candidates: list[ItemResult], items: list[FlatItem], flags: list[Flag] | None = None) -> dict[str, ItemResult]:
    """flags (optional): conflict flags are appended to this list."""
    by_item: dict[str, list[ItemResult]] = defaultdict(list)
    for c in candidates:
        by_item[c.item_id].append(c)

    merged: dict[str, ItemResult] = {}
    for item_id, cands in by_item.items():
        answered = [c for c in cands if c.value not in (None, "", [], {})]
        sources = list({source.model_dump_json(): source for c in cands for source in source_answers(c)}.values())
        ev = list({e.model_dump_json(): e for c in cands for e in c.evidence}.values())
        user = [c for c in cands if c.source_agent == "user"]
        if user:
            verified = user[-1]
            old_refs = set(verified.acknowledged_evidence_refs) | evidence_refs(verified)
            new_conflicts = [
                candidate for candidate in answered
                if candidate.source_agent != "user" and _answer_key(candidate.value) != _answer_key(verified.value)
                and candidate.status == "filled" and candidate.confidence >= CONFIDENCE_GATE
                and (old_refs or candidate.source_agent == "lena")
                and not isinstance(candidate.value, dict) and evidence_refs(candidate) - old_refs
            ]
            if verified.value is None or not new_conflicts:
                merged[item_id] = verified.model_copy(update={"evidence": ev, "candidates": sources})
                continue
            answered = [verified, *new_conflicts]
        values = {_answer_key(c.value) for c in answered}
        explicit_conflict = next((c for c in cands if c.status == "conflict"), None)
        if len(values) > 1:
            note = "Sources disagree, human decision needed: " + "; ".join(
                f"{c.source_agent} says {c.value!r}" for c in answered)
            merged[item_id] = ItemResult(item_id=item_id, value=None, status="conflict", confidence=0.0,
                                         evidence=ev, note=note, source_agent="crosscheck", candidates=sources)
            if flags is not None:
                flags.append(Flag(level="medium", text=note, item_ids=[item_id], evidence=ev))
        elif explicit_conflict:
            merged[item_id] = explicit_conflict.model_copy(update={"evidence": ev, "candidates": sources})
        else:
            best = max(cands, key=lambda c: c.confidence)
            merged[item_id] = best.model_copy(update={
                "evidence": ev, "candidates": sources,
                "confidence": min(1.0, best.confidence + 0.1 * max(0, len(answered) - 1))})  # bonus only for extra agreeing answers

    by_id = {i.id: i for i in items}
    values = {k: v.value for k, v in merged.items()}
    for it in items:
        if it.id not in merged and is_visible(it, values, by_id):
            merged[it.id] = ItemResult(item_id=it.id, status="missing",
                                       note=f"No evidence found for '{it.title}'. Ask the consultant/homeowner.")
    return merged
