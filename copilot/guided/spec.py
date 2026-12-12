"""Load a guided-capture part definition (copilot/guided/parts/<part>.yaml) and evaluate its conditions."""
from __future__ import annotations

from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

import yaml

PARTS_DIR = Path(__file__).parent / "parts"


def holds(cond: dict, value: Any) -> bool:
    """One condition against one value. Same keys as copilot/rules/engine.py plus not_in / not_null."""
    if "is_null" in cond:
        return (value is None) == cond["is_null"]
    if "not_null" in cond:
        return (value is not None) == cond["not_null"]
    if "not_in" in cond:
        return value not in cond["not_in"]
    if "in" in cond:
        return value in cond["in"]
    if "equals" in cond:
        return value == cond["equals"]
    if value is None:
        return False
    for op, fn in (("lt", lambda a, b: a < b), ("gt", lambda a, b: a > b), ("gte", lambda a, b: a >= b),
                   ("lte", lambda a, b: a <= b)):
        if op in cond:
            return fn(value, cond[op])
    raise ValueError(f"unknown condition {cond}")


def all_hold(conds: list[dict] | None, facts: dict) -> bool:
    return all(holds(c, facts.get(c["fact"])) for c in (conds or []))


@dataclass
class Need:
    field: str
    cond: dict
    missing: str
    optional: bool = False

    def met_by(self, obs) -> bool:
        return holds(self.cond, getattr(obs, self.field, None))


@dataclass
class Step:
    id: str
    kind: str                       # photo | question
    title: str
    prompt: str
    hint: str | None = None
    example: str | None = None
    when: list[dict] = field(default_factory=list)
    done_if: list[dict] = field(default_factory=list)
    optional: bool = False
    skip_label: str | None = None
    items: list[str] = field(default_factory=list)
    # photo
    expect: list[str] | None = None
    wrong_subject: dict[str, str] = field(default_factory=dict)
    retake_on: list[str] = field(default_factory=list)
    warn_on: list[str] = field(default_factory=list)
    need: list[Need] = field(default_factory=list)
    max_tries: int = 3
    # question
    answer: dict = field(default_factory=dict)
    fact: str | None = None
    map: dict = field(default_factory=dict)

    @classmethod
    def from_dict(cls, d: dict) -> "Step":
        d = dict(d)
        needs = []
        for n in d.pop("need", []) or []:
            n = dict(n)
            fld, missing, opt = n.pop("field"), n.pop("missing"), n.pop("optional", False)
            needs.append(Need(field=fld, cond=n, missing=missing, optional=opt))
        known = set(cls.__dataclass_fields__)
        unknown = set(d) - known
        if unknown:
            raise ValueError(f"step {d.get('id')}: unknown keys {sorted(unknown)}")
        return cls(need=needs, **d)

    def render(self, facts: dict) -> str:
        class _Safe(dict):
            def __missing__(self, k):
                return "?"
        return self.prompt.format_map(_Safe(facts))


@dataclass
class PartSpec:
    part: str
    title: str
    pipeline: str
    steps: list[Step]

    def step(self, step_id: str) -> Step:
        for s in self.steps:
            if s.id == step_id:
                return s
        raise KeyError(f"unknown step '{step_id}' in part '{self.part}'")


def list_parts() -> list[str]:
    return sorted(p.stem for p in PARTS_DIR.glob("*.yaml"))


def load_part(part: str) -> PartSpec:
    raw = yaml.safe_load((PARTS_DIR / f"{part}.yaml").read_text())
    steps = [Step.from_dict(s) for s in raw["steps"]]
    ids = [s.id for s in steps]
    if len(ids) != len(set(ids)):
        raise ValueError(f"duplicate step ids in {part}.yaml")
    for s in steps:
        if s.kind not in ("photo", "question"):
            raise ValueError(f"step {s.id}: kind must be photo or question")
        if s.kind == "question" and not (s.fact or s.map):
            raise ValueError(f"question {s.id} sets no fact")
    return PartSpec(part=raw["part"], title=raw.get("title", raw["part"]), pipeline=raw.get("pipeline", raw["part"]),
                    steps=steps)
