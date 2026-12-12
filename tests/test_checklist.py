from copilot.agents.base import VisitContext
from copilot.checklist import flatten, load_checklist
from copilot.crosscheck import merge
from copilot.rules.engine import evaluate
from copilot.schema import ItemResult

CL = flatten(load_checklist("data/checklist.example.en.json"))


def test_flatten_has_fillable_items():
    types = {i.type for i in CL}
    assert {"Radio", "Checkbox", "Freetext", "Image"} <= types
    assert all(i.type not in {"Signature", "Title"} for i in CL)


def test_rule_engine_old_cabinet():
    ctx = VisitContext(checklist_items=CL)
    out = evaluate("electrical", {"fuse_type": "screw", "board_material": "wood", "hak_photo": False,
                                  "outdated": True, "outdated_reasons": "wooden board, screw-in fuses"}, ctx)
    vals = [i.value for i in out.items]
    assert vals == ["Yes"]
    callout = next(f for f in out.flags if f.code == "outdated_cabinet")       # spec beat 5: one red callout
    assert callout.level == "high" and "screw-in fuses" in callout.explanation
    note_item = next(i for i in CL if i.title == "More information about the building")
    assert callout.append_note.item_id == note_item.id and "outdated" in callout.append_note.text
    assert any("service connection box" in f.text for f in out.flags)


def test_confidence_gate_below_70_is_not_preselected():
    """Spec section 2: < 0.70 -> empty value, needs_human, top-2 candidates named."""
    ctx = VisitContext(checklist_items=CL)
    out = evaluate("electrical", {"has_ferraris": False}, ctx)          # digital meter rule: 'No' at 0.6
    r = out.items[0]
    assert r.value is None and r.status == "needs_human" and "No / Yes" in r.note


def test_conflict_detected():
    iid = next(i.id for i in CL if i.title == "How is hot water supplied?")
    merged = merge([
        ItemResult(item_id=iid, value=["Hot water storage tank"], status="filled", confidence=0.8, source_agent="photo_sorter"),
        ItemResult(item_id=iid, value=["Instantaneous water heater"], status="filled", confidence=0.6, source_agent="voice"),
    ], CL, flags := [])
    assert merged[iid].status == "conflict"
    assert merged[iid].value is None  # never auto-resolved
    assert flags and "human decision" in flags[0].text


def test_user_override_wins():
    iid = next(i.id for i in CL if i.title == "Tile type")
    merged = merge([
        ItemResult(item_id=iid, value="Pantile", status="filled", confidence=0.9, source_agent="roof"),
        ItemResult(item_id=iid, value="Beaver tail", status="filled", confidence=1.0, source_agent="user"),
    ], CL)
    assert merged[iid].value == "Beaver tail"
