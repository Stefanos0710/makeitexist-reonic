"""Tiny YAML rule engine. Deterministic, testable, explainable: every decision cites the rule id, the facts it
used and the photos (and, if the agent localized them, the regions on those photos) those facts came from.

Rule format (see electrical.yaml):
  - id: ...
    priority: 3            # per item, the matching rule with the highest priority wins (ties: first in file)
    when: [{fact: x, equals: v} | {fact: x, in: [..]} | {fact: x, lt/gt/gte: n} | {fact: x, is_null: true}]
    then:
      item: "<checklist item title>"   # every item with this title is set (titles repeat across blocks)
      value: "Yes" | null
      status: filled | needs_human | missing   (default filled)
      confidence: 0.8
      note: "text, may use {fact}"
      flag: {level: high|medium|low, text: "may use {fact}"}
"""
from __future__ import annotations

from collections import defaultdict
from pathlib import Path

import yaml

from copilot.schema import Evidence, Flag, ItemResult

RULES_DIR = Path(__file__).parent


class _Safe(dict):
    def __missing__(self, k):
        return "?"


def _holds(cond: dict, facts: dict) -> bool:
    v = facts.get(cond["fact"])
    if "is_null" in cond:
        return (v is None) == cond["is_null"]
    if v is None:
        return False
    if "equals" in cond:
        return v == cond["equals"]
    if "in" in cond:
        return v in cond["in"]
    if "lt" in cond:
        return v < cond["lt"]
    if "gt" in cond:
        return v > cond["gt"]
    if "gte" in cond:
        return v >= cond["gte"]
    raise ValueError(f"unknown condition {cond}")


def load_rules(name: str) -> list[dict]:
    return yaml.safe_load((RULES_DIR / f"{name}.yaml").read_text())["rules"]


def photo_evidence(refs: list, source_agent: str) -> list[Evidence]:
    """refs: file names, or dicts {file, region?, box?, note?} (a region on the photo). Deduplicated, stable order."""
    out, seen = [], set()
    for ref in refs:
        ref = {"file": ref} if isinstance(ref, str) else ref
        key = (ref["file"], ref.get("region"), tuple(ref.get("box") or ()))
        if key in seen:
            continue
        seen.add(key)
        out.append(Evidence(type="photo", file=ref["file"], region=ref.get("region"), box=ref.get("box"),
                            quote=ref.get("note") or None, source_agent=source_agent))
    return sorted(out, key=lambda e: (e.file or "", e.region or ""))


def evaluate(name: str, facts: dict, ctx=None, fact_sources: dict[str, list] | None = None):
    """-> AgentOutput(items, flags). Items are addressed by title and resolved to ids via ctx.checklist_items."""
    from copilot.agents.base import AgentOutput

    title_to_ids: dict[str, list[str]] = defaultdict(list)
    for i in (ctx.checklist_items if ctx else []):
        title_to_ids[i.title].append(i.id)
    fact_sources = fact_sources or {}
    fmt = _Safe({k: v for k, v in facts.items()})

    best: dict[str, tuple[int, ItemResult]] = {}
    flags: list[Flag] = []
    for r in load_rules(name):
        if not all(_holds(c, facts) for c in r["when"]):
            continue
        used = [c["fact"] for c in r["when"]]
        ev = [Evidence(type="rule", quote=f"rule '{r['id']}': " + ", ".join(f"{f}={facts.get(f)!r}" for f in used),
                      source_agent=name)]
        ev += photo_evidence([ref for u in used for ref in fact_sources.get(u, [])], name)
        t = r["then"]
        ids: list[str] = []
        if "item" in t:
            ids = title_to_ids.get(t["item"]) or [t["item"]]
            for iid in ids:
                res = ItemResult(item_id=iid, value=t.get("value"), status=t.get("status", "filled"),
                                 confidence=t.get("confidence", 0.7), evidence=ev, source_agent=name,
                                 note=t["note"].format_map(fmt) if t.get("note") else None)
                prio = r.get("priority", 0)
                if iid not in best or prio > best[iid][0]:
                    best[iid] = (prio, res)
        if "flag" in t:
            flags.append(Flag(level=t["flag"]["level"], text=t["flag"]["text"].format_map(fmt), evidence=ev,
                              item_ids=ids))
    return AgentOutput(items=[r for _, r in best.values()], flags=flags)
