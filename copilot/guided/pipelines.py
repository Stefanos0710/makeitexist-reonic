"""Adapters from a guided part to the SAME pipeline the all-at-once mode uses (vision -> aggregate -> YAML rules).
Guided mode adds no judging logic of its own. To guide a new part (roof, heating): write its pipeline in
copilot/agents/<part>/ and register an adapter here, then add copilot/guided/parts/<part>.yaml."""
from __future__ import annotations

from pathlib import Path
from typing import Protocol

from copilot.agents.base import AgentOutput, VisitContext


class Pipeline(Protocol):
    def observe(self, photos: list[Path]) -> list: ...                 # one observation per photo (has photo_type,
                                                                        # quality_issues, description)
    def facts(self, obs: list) -> tuple[dict, dict[str, list[str]]]: ...  # visit facts + photos behind each fact
    def evaluate(self, ctx: VisitContext, obs: list, facts: dict, sources: dict) -> AgentOutput: ...


class ElectricalPipeline:
    def observe(self, photos):
        from copilot.agents.electrical.vision import observe_all
        return observe_all(photos)

    def facts(self, obs):
        from copilot.agents.electrical.aggregate import aggregate
        return aggregate(obs)

    def evaluate(self, ctx, obs, facts, sources):
        from copilot.agents.electrical.agent import fill_direct
        from copilot.rules.engine import evaluate
        decided = evaluate("electrical", facts, ctx, sources)
        return AgentOutput(items=decided.items + fill_direct(ctx, obs, facts), flags=decided.flags)


PIPELINES: dict[str, Pipeline] = {"electrical": ElectricalPipeline()}
