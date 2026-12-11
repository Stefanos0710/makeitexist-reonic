"""Guided capture session: the checklist turned into a photo guide, one step at a time.

Each photo is checked right away against its step (right subject? good enough quality? does it show what we
need?), then the whole part is re-run through the normal pipeline so later steps can branch on what was seen
(2 meters -> ask for the 2nd meter; screw fuses -> ask for the wall around the cabinet).
Nothing is ever invented: a skipped step or a step closed with gaps ends up as needs_human + a flag, and when a
consultant's answer contradicts a photo the item becomes 'conflict' with both candidates. The human decides.

    s = GuidedSession("electrical")
    s.current()                      # what the screen should ask for
    fb = s.submit_photo(path)        # -> Feedback(status=done|need_more|retake|moved|done_with_gaps, message, ...)
    s.answer("q_meter_count", "2")
    s.skip("hak", "No access to the basement")
    s.summary()                      # checklist items + flags + per-step progress; more photos can still be added
    s.confirm()                      # locks the session
"""
from __future__ import annotations

import re
import uuid
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Literal, Optional

from pydantic import BaseModel

from copilot.agents.base import VisitContext
from copilot.checklist import FlatItem, flatten, load_checklist
from copilot.guided.pipelines import PIPELINES
from copilot.guided.spec import PartSpec, Step, all_hold, load_part
from copilot.review import confidence_gate, finish_readiness
from copilot.schema import Evidence, Flag, ItemResult

DEFAULT_CHECKLIST = "data/checklist.example.en.json"

ISSUE_TEXT = {
    "blur": "the photo is blurry", "reflection": "there is glare / a reflection", "too_dark": "it's too dark",
    "too_bright": "it's overexposed", "finger_or_object": "a finger or object is in the picture",
    "too_far": "it's taken from too far away", "obstructed": "part of it is hidden",
}

StepStatus = Literal["todo", "active", "done", "done_with_gaps", "skipped", "answered", "inactive"]


class Feedback(BaseModel):
    step_id: str
    status: Literal["done", "need_more", "retake", "moved", "done_with_gaps"]
    message: str
    warnings: list[str] = []
    missing: list[str] = []          # hard needs still open for this step
    can_force: bool = False          # UI may offer "use this photo anyway"
    moved_to: Optional[str] = None   # photo fitted another step better and was saved there
    observation: dict = {}           # raw observation (description, photo_type, regions with boxes)
    next_step: Optional[dict] = None
    batch_delta: dict = {}           # same shape as POST /api/projects/{id}/ingest (docs/DEMO_WORKFLOW_SPEC.md §4)


@dataclass
class Captured:
    file: str
    path: Path
    step_id: str
    accepted: bool
    obs: Any
    reason: str | None = None


@dataclass
class Conflict:
    fact: str
    photo_value: Any
    answer_value: Any
    step_id: str
    photo_files: list[dict]   # aggregate() source refs: {"file", "region"?, "box"?, "note"?}


class SessionLocked(RuntimeError):
    pass


def _issues_text(issues) -> str:
    return " and ".join(ISSUE_TEXT.get(i, i) for i in issues)


@dataclass
class GuidedSession:
    part: str
    checklist_path: str = DEFAULT_CHECKLIST
    id: str = field(default_factory=lambda: uuid.uuid4().hex[:12])
    photos: list[Captured] = field(default_factory=list)
    answers: dict[str, Any] = field(default_factory=dict)
    skipped: dict[str, str] = field(default_factory=dict)
    gaps: dict[str, list[str]] = field(default_factory=dict)
    confirmed: bool = False
    project_id: str | None = None

    def __post_init__(self):
        self.spec: PartSpec = load_part(self.part)
        self.pipeline = PIPELINES[self.spec.pipeline]
        self.checklist: list[FlatItem] = flatten(load_checklist(self.checklist_path))
        self._facts: dict = {}
        self._sources: dict = {}
        self._conflicts: list[Conflict] = []
        self._batch = 0
        self._recompute()

    # ------------------------------------------------------------------ state
    def accepted(self, step_id: str | None = None) -> list[Captured]:
        return [p for p in self.photos if p.accepted and (step_id is None or p.step_id == step_id)]

    def tries(self, step_id: str) -> int:
        return sum(1 for p in self.photos if p.step_id == step_id)

    @property
    def facts(self) -> dict:
        return self._facts

    def _recompute(self):
        """Re-run aggregation over all accepted photos, then add the consultant's answers (photos win on clash,
        the clash is recorded as a conflict and flagged later)."""
        obs = [p.obs for p in self.accepted()]
        facts, sources = self.pipeline.facts(obs)
        self._conflicts = []
        self._answered_facts: set[str] = set()
        for s in self.spec.steps:
            if s.kind != "question" or s.id not in self.answers:
                continue
            for fact, val in self._answer_facts(s, self.answers[s.id]).items():
                seen = facts.get(fact)
                if seen is not None and seen != val:
                    self._conflicts.append(Conflict(fact, seen, val, s.id, sources.get(fact, [])))
                elif seen is None:
                    facts[fact] = val
                    sources[fact] = []
                    self._answered_facts.add(fact)
        self._facts, self._sources = facts, sources

    @staticmethod
    def _answer_facts(s: Step, value) -> dict:
        t = s.answer.get("type", "text")
        if t == "multi":
            picked = set(value or [])
            return {fact: (opt in picked) for opt, fact in s.map.items()}
        if s.map:
            return {s.fact: s.map.get(value, value)}
        if t == "int":
            return {s.fact: int(value)}
        return {s.fact: value}

    def step_status(self, s: Step) -> StepStatus:
        if s.id in self.skipped:
            return "skipped"
        if s.kind == "question" and s.id in self.answers:
            return "answered"
        if s.id in self.gaps:
            return "done_with_gaps"
        if s.kind == "photo" and self._needs_met(s):
            return "done"
        if not all_hold(s.when, self._facts):
            return "inactive"
        if s.done_if and all_hold(s.done_if, self._facts):
            return "done"
        return "todo"

    def _needs_met(self, s: Step) -> bool:
        acc = self.accepted(s.id)
        if not acc:
            return False
        return not self._missing(s, acc)

    def _missing(self, s: Step, acc: list[Captured], optional: bool = False) -> list[str]:
        return [n.missing for n in s.need if n.optional == optional and not any(n.met_by(p.obs) for p in acc)]

    def current(self) -> Optional[Step]:
        for s in self.spec.steps:
            if self.step_status(s) == "todo":
                return s
        return None

    def step_view(self, s: Step) -> dict:
        v = {"id": s.id, "kind": s.kind, "title": s.title, "prompt": s.render(self._facts), "hint": s.hint,
             "example": s.example, "optional": s.optional, "skip_label": s.skip_label or "Skip",
             "status": self.step_status(s), "photos": [p.file for p in self.accepted(s.id)],
             "tries": self.tries(s.id), "max_tries": s.max_tries}
        if s.kind == "question":
            v["answer"] = s.answer
            v["value"] = self.answers.get(s.id)
        return v

    def state(self) -> dict:
        cur = self.current()
        steps = [self.step_view(s) for s in self.spec.steps]
        active = [v for v in steps if v["status"] != "inactive"]
        return {"session_id": self.id, "project_id": self.project_id, "part": self.part, "title": self.spec.title,
                "confirmed": self.confirmed,
                "current": self.step_view(cur) if cur else None,
                "progress": {"done": sum(v["status"] not in ("todo",) for v in active), "total": len(active)},
                "steps": steps}

    # ------------------------------------------------------------------ actions
    def _check_open(self):
        if self.confirmed:
            raise SessionLocked("session already confirmed")

    def _snapshot(self) -> dict:
        out = self.summary()
        return {"items": {k: (v["status"], repr(v["value"])) for k, v in out["items"].items()},
                "flags": {f["text"] for f in out["flags"]}, "out": out, "n_photos": len(self.photos)}

    def _delta(self, before: dict) -> dict:
        """What changed with this action -> the UI's Activity Toast / Review Sheet shows only these items."""
        after = self._snapshot()
        changed = sorted(k for k, v in after["items"].items() if before["items"].get(k) != v)
        self._batch += 1
        return {"batch_id": f"{self.id}-{self._batch}",
                "affected_item_ids": changed,
                "new_flags": [f for f in after["out"]["flags"] if f["text"] not in before["flags"]],
                "rejected_photos": [{"file": p.file, "reason": p.reason, "step_id": p.step_id}
                                    for p in self.photos[before["n_photos"]:] if not p.accepted],
                "new_conflicts": [k for k in changed if after["items"][k][0] == "conflict"],
                "finish_readiness": after["out"]["finish_readiness"]}

    def submit_photo(self, path: str | Path, step_id: str | None = None, force: bool = False) -> Feedback:
        """Check one photo against a step (default: the current one) and store it. Response carries batch_delta."""
        self._check_open()
        before = self._snapshot()
        fb = self._submit_photo(path, step_id, force)
        fb.batch_delta = self._delta(before)
        return fb

    def _submit_photo(self, path, step_id, force) -> Feedback:
        path = Path(path)
        s = self.spec.step(step_id) if step_id else self.current()
        if s is None:
            s = self._best_step_for(None)  # flow finished: extra photo, put it where it fits
        if s.kind != "photo":
            raise ValueError(f"step '{s.id}' is a question, not a photo step")
        obs = self.pipeline.observe([path])[0]
        od = obs.model_dump() if hasattr(obs, "model_dump") else dict(vars(obs))
        ptype, issues = getattr(obs, "photo_type", None), list(getattr(obs, "quality_issues", []) or [])
        desc = getattr(obs, "description", "") or ""

        if not force and s.expect is not None and ptype not in s.expect:
            target = self._best_step_for(ptype, exclude=s.id)
            msg = s.wrong_subject.get(ptype)
            if target is not None and not (set(issues) & set(target.retake_on)):
                self.photos.append(Captured(path.name, path, target.id, True, obs))
                self.gaps.pop(target.id, None)
                self._recompute()
                text = (msg + " " if msg else "") + f"I saved it for '{target.title}'. Now: {s.render(self._facts)}"
                return Feedback(step_id=s.id, status="moved", message=text.strip(), moved_to=target.id,
                                observation=od, next_step=self._next_view())
            self.photos.append(Captured(path.name, path, s.id, False, obs, "wrong_subject"))
            text = msg or f"This looks like something else{': ' + desc if desc else ''}. I need: {s.title}. Retake?"
            return Feedback(step_id=s.id, status="retake", message=text, can_force=True, observation=od,
                            next_step=self.step_view(s))

        blocking = [i for i in issues if i in s.retake_on]
        if not force and blocking:
            self.photos.append(Captured(path.name, path, s.id, False, obs, "quality"))
            return Feedback(step_id=s.id, status="retake", can_force=True, observation=od,
                            message=f"Please retake: {_issues_text(blocking)}.", next_step=self.step_view(s))

        self.photos.append(Captured(path.name, path, s.id, True, obs))
        self.gaps.pop(s.id, None)
        self._recompute()
        warnings = [f"Note: {_issues_text([i])}." for i in issues if i in s.warn_on or (force and i in s.retake_on)]
        acc = self.accepted(s.id)
        missing = self._missing(s, acc)
        warnings += self._missing(s, acc, optional=True)
        if not missing:
            nxt = self._next_view()
            text = "Got it." + (f" Next: {nxt['prompt']}" if nxt else " That's everything for this part.")
            return Feedback(step_id=s.id, status="done", message=text, warnings=warnings, observation=od,
                            next_step=nxt)
        if self.tries(s.id) >= s.max_tries:
            self.gaps[s.id] = missing
            nxt = self._next_view()
            text = f"Still missing: {missing[0]} I've noted it for the office instead of guessing." + (
                f" Next: {nxt['prompt']}" if nxt else "")
            return Feedback(step_id=s.id, status="done_with_gaps", message=text, warnings=warnings,
                            missing=missing, observation=od, next_step=nxt)
        return Feedback(step_id=s.id, status="need_more", message=missing[0], warnings=warnings, missing=missing,
                        observation=od, next_step=self.step_view(s))

    def _best_step_for(self, ptype, exclude: str | None = None) -> Optional[Step]:
        """First open photo step that expects this photo type (used for photos taken at the 'wrong' step)."""
        for s in self.spec.steps:
            if s.kind != "photo" or s.id == exclude:
                continue
            if ptype is not None and (s.expect is None or ptype not in s.expect):
                continue
            if self.step_status(s) in ("todo", "inactive") and all_hold(s.when, self._facts):
                return s
        if ptype is None:  # flow is finished: attach to the last photo step
            return [s for s in self.spec.steps if s.kind == "photo"][-1]
        return None

    def _next_view(self) -> Optional[dict]:
        cur = self.current()
        return self.step_view(cur) if cur else None

    def answer(self, step_id: str, value) -> dict:
        self._check_open()
        before = self._snapshot()
        s = self.spec.step(step_id)
        if s.kind != "question":
            raise ValueError(f"step '{step_id}' is not a question")
        self.answers[step_id] = self._parse_answer(s, value)
        self.skipped.pop(step_id, None)
        self._recompute()
        conflicts = [c for c in self._conflicts if c.step_id == step_id]
        return {"step_id": step_id, "value": self.answers[step_id],
                "conflicts": [self._conflict_text(c) for c in conflicts], "next_step": self._next_view(),
                "batch_delta": self._delta(before)}

    @staticmethod
    def _parse_answer(s: Step, value):
        t, opts = s.answer.get("type", "text"), s.answer.get("options") or []
        if t == "multi":
            vals = value if isinstance(value, list) else [v.strip() for v in str(value).split(",") if v.strip()]
            bad = [v for v in vals if v not in opts]
            if bad:
                raise ValueError(f"unknown option(s) {bad}; choose from {opts}")
            return vals
        if t == "choice":
            v = str(value).strip()
            if v not in opts:  # voice answers like "two meters" / "2 Zähler": match the leading number
                m = re.search(r"\d+", v)
                v = next((o for o in opts if m and o.split()[0] == m.group()), v)
            if v not in opts:
                raise ValueError(f"'{value}' is not one of {opts}")
            return v
        if t == "int":
            m = re.search(r"\d+", str(value))
            if not m:
                raise ValueError(f"'{value}' is not a number")
            return int(m.group())
        v = str(value).strip()
        if not v:
            raise ValueError("empty answer")
        return v

    def skip(self, step_id: str | None = None, reason: str | None = None) -> dict:
        """'Can't find it' / 'No label': the step is left for a human, never filled by guessing."""
        self._check_open()
        s = self.spec.step(step_id) if step_id else self.current()
        if s is None:
            raise ValueError("nothing to skip")
        before = self._snapshot()
        self.skipped[s.id] = reason or s.skip_label or "Skipped on site"
        return {"step_id": s.id, "reason": self.skipped[s.id], "next_step": self._next_view(),
                "batch_delta": self._delta(before)}

    def reopen(self, step_id: str) -> dict:
        """Undo a skip / gap so more photos can be added to that step before confirming."""
        self._check_open()
        self.skipped.pop(step_id, None)
        self.gaps.pop(step_id, None)
        self.answers.pop(step_id, None)
        self._recompute()
        return self.state()

    # ------------------------------------------------------------------ result
    def _conflict_text(self, c: Conflict) -> str:
        return (f"Conflict on '{c.fact}': photos show {c.photo_value!r}, consultant said {c.answer_value!r}. "
                f"Not resolved automatically.")

    def summary(self) -> dict:
        """Run the normal part pipeline over all accepted photos + answers. Same output contract as all-at-once."""
        acc = self.accepted()
        ctx = VisitContext(checklist_items=self.checklist, photos=[p.path for p in acc])
        out = self.pipeline.evaluate(ctx, [p.obs for p in acc], self._facts, self._sources)
        title_of = {i.id: i.title for i in self.checklist}
        ids_of: dict[str, list[str]] = {}
        for i in self.checklist:
            ids_of.setdefault(i.title, []).append(i.id)
        items: dict[str, ItemResult] = {}
        for r in out.items:
            items.setdefault(r.item_id, r)
        flags: list[Flag] = list(out.flags)

        def ensure(title) -> list[ItemResult]:
            res = []
            for iid in ids_of.get(title, []):
                if iid not in items:
                    items[iid] = ItemResult(item_id=iid, status="missing", source_agent=self.part)
                res.append(items[iid])
            return res

        for s in self.spec.steps:
            if s.kind == "question" and s.id in self.answers:
                ev = Evidence(type="user", quote=f"{s.render(self._facts)} -> {self.answers[s.id]}",
                              source_agent=f"guided.{self.part}")
                from_answer = bool(set(self._answer_facts(s, self.answers[s.id])) & self._answered_facts)
                for r in ensure_titles(ensure, s.items):
                    r.evidence = [*r.evidence, ev]
                    if from_answer and r.status == "filled":   # the consultant said it on site: green, not yellow
                        r.review_state = "confirmed_by_user"
            if s.id in self.skipped:
                reason = self.skipped[s.id]
                for r in ensure_titles(ensure, s.items):
                    if r.status == "missing":
                        r.status, r.value = "needs_human", None
                        r.note = f"Skipped on site ({s.title}): {reason}. Needs a human check."
                flags.append(Flag(level="medium", text=f"Skipped on site: {s.title} ({reason}).",
                                  item_ids=[i for t in s.items for i in ids_of.get(t, [])]))
            if s.id in self.gaps:
                flags.append(Flag(level="low", text=f"{s.title}: closed with gaps. " + " ".join(self.gaps[s.id]),
                                  item_ids=[i for t in s.items for i in ids_of.get(t, [])]))

        for c in self._conflicts:
            s = self.spec.step(c.step_id)
            ev = [Evidence(type="photo", file=ref["file"], region=ref.get("region"), box=ref.get("box"),
                           quote=ref.get("note"), source_agent=self.part) for ref in c.photo_files]
            ev.append(Evidence(type="user", quote=f"{s.render(self._facts)} -> {self.answers[s.id]}",
                               source_agent=f"guided.{self.part}"))
            ids = [i for t in s.items for i in ids_of.get(t, [])]
            for r in ensure_titles(ensure, s.items):
                r.status, r.value, r.confidence = "conflict", None, 0.0
                r.note = self._conflict_text(c)
                r.evidence = [*r.evidence, *ev]
            flags.append(Flag(level="high", text=self._conflict_text(c), item_ids=ids, evidence=ev))

        items = {r.item_id: r for r in confidence_gate(list(items.values()))}
        open_items = sorted({title_of.get(r.item_id, r.item_id) for r in items.values() if r.status != "filled"})
        return {"session_id": self.id, "part": self.part, "confirmed": self.confirmed,
                "finish_readiness": finish_readiness(items, self.checklist, flags, only_item_ids=set(items)),
                "items": {k: v.model_dump() for k, v in items.items()},
                "flags": [f.model_dump() for f in flags],
                "open_items": open_items,
                "photos": [{"file": p.file, "step_id": p.step_id, "accepted": p.accepted, "reason": p.reason}
                           for p in self.photos],
                "answers": dict(self.answers), "skipped": dict(self.skipped),
                "steps": [self.step_view(s) for s in self.spec.steps]}

    def confirm(self) -> dict:
        self._check_open()
        out = self.summary()
        self.confirmed = True
        out["confirmed"] = True
        return out


def ensure_titles(ensure, titles: list[str]) -> list[ItemResult]:
    return [r for t in titles for r in ensure(t)]
