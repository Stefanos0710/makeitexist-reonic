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


def test_review_state_yellow_for_ai_green_for_user_override():
    from copilot.schema import ItemResult

    ctx = orchestrator.load_case("eval/cases/case_02_old_house_electrical")
    by_title = {i.title: i.id for i in ctx.checklist_items}
    loc = by_title["Meter location"]
    ctx.user_overrides[loc] = ItemResult(item_id=loc, value="Garage", status="filled", confidence=1.0)
    out = orchestrator.run(ctx)
    assert out.items[loc].value == "Garage" and out.items[loc].review_state == "confirmed_by_user"
    ai = [r for iid, r in out.items.items() if r.status == "filled" and iid != loc]
    assert ai and all(r.review_state == "ai_estimate" for r in ai)
    assert all(r.review_state is None for r in out.items.values() if r.status == "missing")


def test_new_conflicting_evidence_reopens_a_reviewed_answer():
    from copilot.crosscheck import merge
    from copilot.schema import Evidence, ItemResult

    ctx = orchestrator.load_case("eval/cases/case_02_old_house_electrical")
    item = next(i for i in ctx.checklist_items if i.title == "Meter location")
    reviewed = ItemResult(item_id=item.id, value="Garage", status="filled", confidence=1.0,
                          source_agent="user", review_state="corrected_by_user",
                          acknowledged_evidence_refs=["old.jpg"])
    answer = ItemResult(item_id=item.id, value="Basement", status="filled", confidence=0.9,
                        source_agent="electrical", evidence=[Evidence(type="photo", file="old.jpg")])

    assert merge([reviewed, answer], [item])[item.id].value == "Garage"
    newer = answer.model_copy(update={"evidence": [Evidence(type="photo", file="new.jpg")]})
    assert merge([reviewed, newer], [item])[item.id].status == "conflict"
