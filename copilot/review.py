"""Team-wide review rules from docs/DEMO_WORKFLOW_SPEC.md §2 (state machine + finish gate), shared by every mode.

- confidence_gate: an AI answer is only pre-selected when confidence >= 0.70; below that the value is left empty,
  status needs_human, and the candidate is kept in the note for a human tap.
- finish_readiness: missing required items, needs_human, unresolved conflicts and high (critical) flags that are
  not acknowledged block Finish. AI-estimated (yellow) items do not.
"""
from __future__ import annotations

from collections import defaultdict

from copilot.checklist import FlatItem, is_visible
from copilot.schema import CONFIDENCE_GATE, Flag, ItemResult  # noqa: F401  (one threshold for the whole team)


def confidence_gate(items: list[ItemResult], gate: float = CONFIDENCE_GATE) -> list[ItemResult]:
    out = []
    for r in items:
        if (r.status == "filled" and r.value not in (None, "", [], {}) and r.confidence < gate
                and r.review_state not in ("confirmed_by_user", "corrected_by_user")):
            # same wording as copilot/rules/engine.gate, which already gates the rule-based (electrical) items
            note = (f"Not sure enough to pre-fill ({r.confidence:.0%} < {gate:.0%}). "
                    f"AI candidate: '{r.value}'. Please confirm.")
            r = r.model_copy(update={"status": "needs_human", "value": None,
                                     "note": f"{note} {r.note}" if r.note else note})
        elif r.status == "filled" and r.review_state is None:
            r = r.model_copy(update={"review_state": "ai_estimate"})
        out.append(r)
    return out


def finish_readiness(items: dict[str, ItemResult], checklist: list[FlatItem], flags: list[Flag],
                     acknowledged_flags: set[str] = frozenset(), only_item_ids: set[str] | None = None,
                     flag_keys: list[str] | None = None) -> dict:
    """-> {ready, blocking_sections: [{segment, item_ids, reasons}]} (same shape as POST /api/projects/{id}/finish)."""
    by_id = {i.id: i for i in checklist}
    values = {iid: r.value for iid, r in items.items() if r.status == "filled"}
    scope = {i.id for i in checklist if is_visible(i, values, by_id)}
    if only_item_ids is not None:
        scope &= only_item_ids
    blocks: dict[str, dict] = defaultdict(lambda: {"item_ids": [], "reasons": [], "blockers": []})

    def block(iid, reason, *, flag_key=None, part_id=None, segment=None):
        it = by_id.get(iid)
        seg = segment or ((it.segment if it.segment.startswith(it.block) else f"{it.block}: {it.segment}")
                          if it else "Visit alerts")
        if iid not in blocks[seg]["item_ids"]:
            blocks[seg]["item_ids"].append(iid)
        label = it.title if it else "Visit alert"
        blocks[seg]["reasons"].append(f"{label}: {reason}")
        blocks[seg]["blockers"].append({"item_id": iid, "reason": reason, "flag_key": flag_key, "part_id": part_id})

    for iid in sorted(scope):
        r, it = items.get(iid), by_id.get(iid)
        status = r.status if r else "missing"
        if status == "conflict":
            block(iid, "unresolved conflict")
        elif status == "needs_human":
            block(iid, "needs a human check")
        elif it.type == "Image":
            photos = values.get(iid)
            for part in it.parts:
                if part.get("required") and not (isinstance(photos, dict) and photos.get(part["id"])):
                    label = part.get("title") or part.get("text") or "Photo"
                    block(iid, f"Required photo: {label}", part_id=part["id"])
        elif it.required and values.get(iid) in (None, "", [], {}):
            block(iid, "Required answer")
    for index, f in enumerate(flags):
        key = flag_keys[index] if flag_keys is not None else f.text
        if f.level != "high" or key in acknowledged_flags:
            continue
        linked = [iid for iid in f.item_ids if iid in scope]
        if linked or not f.item_ids or only_item_ids is None:
            block(linked[0] if linked else "flag", f.text, flag_key=key)
    return {"ready": not blocks,
            "blocking_sections": [{"segment": s, **v} for s, v in sorted(blocks.items())]}
