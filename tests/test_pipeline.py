"""End-to-end skeleton checks: orchestrator + crosscheck + one real agent, offline (no API key needed)."""
import os

os.environ["ELECTRICAL_OFFLINE"] = "1"

from copilot import orchestrator  # noqa: E402
from copilot.schema import ChecklistOutput  # noqa: E402


def test_case_runs_end_to_end_and_every_item_has_a_status():
    ctx = orchestrator.load_case("eval/cases/case_04_gaps_and_bad_photos")
    out = orchestrator.run(ctx)
    assert isinstance(out, ChecklistOutput)
    fillable = {i.id for i in ctx.checklist_items}
    assert set(out.items) == fillable                     # nothing silently dropped
    assert {r.status for r in out.items.values()} <= {"filled", "missing", "conflict", "needs_human"}
    assert out.flags and out.photos


def test_crashing_agent_becomes_a_flag_not_a_crash(monkeypatch):
    from copilot.agents.roof import agent as roof

    def boom(ctx):
        raise RuntimeError("model timeout")

    monkeypatch.setattr(roof, "run", boom)
    out = orchestrator.run(orchestrator.load_case("eval/cases/case_02_old_house_electrical"))
    assert any("failed" in f.text and "model timeout" in f.text for f in out.flags)
