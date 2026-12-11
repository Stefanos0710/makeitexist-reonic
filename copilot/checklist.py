"""Load a Reonic checklist (see data/checklist.types.ts), flatten it to fillable items and evaluate conditions.
Works for ANY checklist built from the same blocks (stretch goal: 'any checklist')."""
from __future__ import annotations

import json
from dataclasses import dataclass, field
from pathlib import Path

FILLABLE = {"Radio", "Checkbox", "Freetext", "Image"}
SKIP = {"Title", "Description", "Signature", "PlannedLayout", "Datasheets", "ComponentList", "CircuitPlan"}


@dataclass
class FlatItem:
    id: str
    type: str
    title: str
    description: str
    block: str
    segment: str
    parts: list[dict] = field(default_factory=list)
    required: bool = False
    conditions: list[dict] = field(default_factory=list)  # block/segment/item conditionalActions in order

    @property
    def options(self) -> list[str]:
        return [p.get("text") or p.get("title") for p in self.parts]


def load_checklist(path: str | Path) -> dict:
    return json.loads(Path(path).read_text(encoding="utf-8"))


def flatten(checklist: dict) -> list[FlatItem]:
    out: list[FlatItem] = []
    for b in checklist["blocks"]:
        for s in b["segments"]:
            for it in s["items"]:
                if it["type"] not in FILLABLE:
                    continue
                conds = [c for c in (b.get("conditionalAction"), s.get("conditionalAction"), it.get("conditionalAction")) if c]
                out.append(FlatItem(
                    id=it["id"], type=it["type"], title=it.get("title", ""), description=it.get("description", ""),
                    block=b["name"], segment=s["name"], parts=it.get("parts", []),
                    required=bool(it.get("required", any(p.get("required") for p in it.get("parts", [])))),
                    conditions=conds,
                ))
    return out


def part_filled(item_value, item: FlatItem, part_id: str) -> bool:
    """Is a given part of a Radio/Checkbox/Image item filled, given our ItemResult.value?"""
    part = next((p for p in item.parts if p["id"] == part_id), None)
    if part is None or item_value in (None, "", [], {}):
        return False
    if item.type == "Radio":
        return item_value == part.get("text")
    if item.type == "Checkbox":
        return part.get("text") in item_value
    if item.type == "Image":
        return bool(item_value.get(part_id))
    return False


def is_visible(item: FlatItem, values: dict, by_id: dict[str, FlatItem]) -> bool:
    for c in item.conditions:
        cond = c["condition"]
        src = by_id.get(cond["itemId"])
        filled = part_filled(values.get(cond["itemId"]), src, cond["partId"]) if src else False
        holds = filled == cond["filled"]
        if c["action"] == "show" and not holds:
            return False
        if c["action"] == "hide" and holds:
            return False
    return True
