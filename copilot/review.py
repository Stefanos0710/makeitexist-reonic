"""Team-wide review rules from docs/DEMO_WORKFLOW_SPEC.md §2 (state machine + finish gate), shared by every mode.

- confidence_gate: an AI answer is only pre-selected when confidence >= 0.70; below that the value is left empty,
  status needs_human, and the candidate is kept in the note for a human tap.
- finish_readiness: missing required items, needs_human, unresolved conflicts and high (critical) flags that are
  not acknowledged block Finish. AI-estimated (yellow) items do not.
"""
from __future__ import annotations

from collections import defaultdict

from copilot.checklist import FlatItem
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
                     acknowledged_flags: set[str] = frozenset(), only_item_ids: set[str] | None = None) -> dict:
    """-> {ready, blocking_sections: [{segment, item_ids, reasons}]} (same shape as POST /api/projects/{id}/finish)."""
    by_id = {i.id: i for i in checklist}
    scope = only_item_ids if only_item_ids is not None else set(by_id)
    blocks: dict[str, dict] = defaultdict(lambda: {"item_ids": [], "reasons": []})

    def block(iid, reason):
        it = by_id.get(iid)
        seg = (it.segment if it.segment.startswith(it.block) else f"{it.block}: {it.segment}") if it else "Other"
        if iid not in blocks[seg]["item_ids"]:
            blocks[seg]["item_ids"].append(iid)
        blocks[seg]["reasons"].append(f"{it.title if it else iid}: {reason}")

    for iid in sorted(scope):
        r, it = items.get(iid), by_id.get(iid)
        status = r.status if r else "missing"
        if status == "conflict":
            block(iid, "unresolved conflict")
        elif status == "needs_human":
            block(iid, "needs a human check")
        elif status == "missing" and it is not None and it.required:
            block(iid, "required, still missing")
    for f in flags:
        if f.level == "high" and f.text not in acknowledged_flags:
            for iid in (f.item_ids or ["flag"]):
                if iid == "flag" or iid in scope:
                    block(iid, f"critical flag not acknowledged: {f.text}")
    return {"ready": not blocks,
            "blocking_sections": [{"segment": s, **v} for s, v in sorted(blocks.items())]}
