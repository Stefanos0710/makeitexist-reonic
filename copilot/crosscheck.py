"""Cross-checker: merges candidate answers for the same item from different agents.
- agree -> filled, confidence up, evidence merged
- disagree -> status conflict. We do NOT resolve it: value stays empty, every candidate is listed with its
  evidence in the note + a Flag. Only a human correction (source_agent="user") sets the value.
- visible item with no answer -> missing (+ what to ask for)"""
from __future__ import annotations

from collections import defaultdict

from copilot.checklist import FlatItem, is_visible
from copilot.schema import CONFIDENCE_GATE, Flag, ItemResult


def _answer_key(value):
    return repr(sorted(value) if isinstance(value, list) else value)


def merge(candidates: list[ItemResult], items: list[FlatItem], flags: list[Flag] | None = None) -> dict[str, ItemResult]:
    """flags (optional): conflict flags are appended to this list."""
    by_item: dict[str, list[ItemResult]] = defaultdict(list)
    for c in candidates:
        by_item[c.item_id].append(c)

    merged: dict[str, ItemResult] = {}
    for item_id, cands in by_item.items():
        answered = [c for c in cands if c.value not in (None, "", [], {})]
        user = [c for c in cands if c.source_agent == "user"]
        if user:
            verified = user[-1]
            old_refs = set(verified.acknowledged_evidence_refs)
            new_conflicts = [
                candidate for candidate in answered
                if candidate.source_agent != "user" and _answer_key(candidate.value) != _answer_key(verified.value)
                and candidate.status == "filled" and candidate.confidence >= CONFIDENCE_GATE
                and not isinstance(candidate.value, dict) and any(
                    (ev.file or f"segment:{ev.segment}") not in old_refs
                    for ev in candidate.evidence if ev.file or ev.segment is not None
                )
            ]
            if not old_refs or verified.value is None or not new_conflicts:
                merged[item_id] = verified
                continue
            answered = [verified, *new_conflicts]
        values = {_answer_key(c.value) for c in answered}
        ev = [e for c in cands for e in c.evidence]
        if len(values) > 1:
            note = "Sources disagree, human decision needed: " + "; ".join(
                f"{c.source_agent} says {c.value!r}" for c in answered)
            merged[item_id] = ItemResult(item_id=item_id, value=None, status="conflict", confidence=0.0,
                                         evidence=ev, note=note, source_agent="crosscheck")
            if flags is not None:
                flags.append(Flag(level="medium", text=note, item_ids=[item_id], evidence=ev))
        else:
            best = max(cands, key=lambda c: c.confidence)
            merged[item_id] = best.model_copy(update={
                "evidence": ev, "confidence": min(1.0, best.confidence + 0.1 * max(0, len(answered) - 1))})  # bonus only for extra agreeing answers

    by_id = {i.id: i for i in items}
    values = {k: v.value for k, v in merged.items()}
    for it in items:
        if it.id not in merged and is_visible(it, values, by_id):
            merged[it.id] = ItemResult(item_id=it.id, status="missing",
                                       note=f"No evidence found for '{it.title}'. Ask the consultant/homeowner.")
    return merged
