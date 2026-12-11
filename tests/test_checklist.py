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
    out = evaluate("electrical", {"fuse_type": "screw", "board_material": "wood", "hak_photo": False}, ctx)
    vals = [i.value for i in out.items]
    assert vals == ["Yes"]
    assert any(f.level == "high" for f in out.flags)
    assert any("service connection box" in f.text for f in out.flags)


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
