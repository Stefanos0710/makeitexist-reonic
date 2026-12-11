"""Guided capture (step-by-step electrical mode), offline on the golden labels. No LLM, no photos needed."""
import os
from pathlib import Path

import pytest

os.environ["ELECTRICAL_OFFLINE"] = "1"

from copilot.agents.base import VisitContext  # noqa: E402
from copilot.agents.electrical import agent as electrical  # noqa: E402
from copilot.guided.session import GuidedSession, SessionLocked  # noqa: E402
from copilot.guided.spec import Step, list_parts, load_part  # noqa: E402
from copilot.review import confidence_gate  # noqa: E402

IMG = Path("data/images")
WOOD_MIXED_2M, MODERN, UNCLEAR, TOO_FAR = (
    "img_jjtt1yjjtt1yjjtt.jpg", "img_sevd9xsevd9xsevd.jpg", "img_299wuk299wuk299w.jpg", "img_rmd9u5rmd9u5rmd9.jpg")
OLD_SCREW = "img_hsizg1hsizg1hsiz.jpg"
FERRARIS, DIGITAL, SECOND, GLARE = (
    "img_a7y88la7y88la7y8.jpg", "img_r6syotr6syotr6sy.jpg", "img_7fn4l17fn4l17fn4.jpg", "img_dojgfxdojgfxdojg.jpg")
HAK_CLOSED, HAK_35A = "img_z587n9z587n9z587.jpg", "img_jqbxgmjqbxgmjqbx.jpg"
ROOF = "img_j2dsl7j2dsl7j2ds.jpg"


def new():
    return GuidedSession("electrical")


def photo(s, f, **kw):
    return s.submit_photo(IMG / f, **kw)


def by_title(s, out):
    t = {i.id: i.title for i in s.checklist}
    res = {}
    for iid, r in out["items"].items():
        res.setdefault(t[iid], r)
    return res


def flags(out):
    return " | ".join(f["text"] for f in out["flags"]).lower()


# ------------------------------------------------------------------ spec
def test_all_parts_load_and_unknown_keys_rejected():
    assert "electrical" in list_parts()
    for p in list_parts():
        assert load_part(p).steps
    with pytest.raises(ValueError):
        Step.from_dict({"id": "x", "kind": "photo", "title": "t", "prompt": "p", "typo_key": 1})


def test_first_step_is_cabinet_overview():
    s = new()
    st = s.state()
    assert st["current"]["id"] == "cabinet_overview"
    inactive = {v["id"] for v in st["steps"] if v["status"] == "inactive"}
    assert {"second_meter_closeup", "wall_space", "hak_label"} <= inactive   # branches closed until facts say so


# ------------------------------------------------------------------ per-step checks
def test_wrong_subject_asks_for_retake_and_is_not_used():
    s = new()
    fb = photo(s, ROOF)
    assert fb.status == "retake" and fb.can_force
    assert s.current().id == "cabinet_overview"
    assert s.accepted() == []


def test_bad_quality_asks_for_retake():
    s = new()
    fb = photo(s, TOO_FAR)
    assert fb.status == "retake" and "too far" in fb.message


def test_photo_for_a_later_step_is_moved_there():
    s = new()
    fb = photo(s, DIGITAL)
    assert fb.status == "moved" and fb.moved_to == "meter_closeup"
    assert s.current().id == "cabinet_overview"
    photo(s, MODERN)
    assert s.step_status(s.spec.step("meter_closeup")) == "done"


def test_done_moves_on_and_fuses_step_is_auto_done_from_cabinet_photo():
    s = new()
    fb = photo(s, MODERN)
    assert fb.status == "done" and fb.next_step["id"] == "meter_closeup"
    assert s.step_status(s.spec.step("fuses")) == "done"     # fuses already visible on the cabinet photo


def test_need_more_then_closed_with_gaps_after_max_tries():
    s = new()
    photo(s, MODERN)
    assert photo(s, GLARE).status == "retake"
    fb = photo(s, GLARE, force=True)                          # 'use anyway'
    assert fb.status == "need_more" and "reading" in fb.missing[0]
    fb = photo(s, GLARE, force=True)
    assert fb.status == "done_with_gaps" and fb.next_step["id"] == "hak"
    assert "closed with gaps" in flags(s.summary())


# ------------------------------------------------------------------ dynamic branching
def test_two_meters_and_screw_fuses_open_extra_steps():
    s = new()
    photo(s, WOOD_MIXED_2M)
    st = {v["id"]: v for v in s.state()["steps"]}
    assert st["second_meter_closeup"]["status"] == "todo"
    assert "2 meters" in st["second_meter_closeup"]["prompt"]
    assert st["wall_space"]["status"] == "todo"


def test_closed_hak_opens_label_step_but_readable_fuse_does_not():
    s = new()
    photo(s, HAK_CLOSED, step_id="hak")
    assert s.step_status(s.spec.step("hak_label")) == "todo"
    s2 = new()
    photo(s2, HAK_35A, step_id="hak")
    assert s2.step_status(s2.spec.step("hak_label")) == "inactive"


def test_meter_location_question_only_when_not_seen_on_photo():
    s = new()
    photo(s, OLD_SCREW)                                      # golden label says basement
    assert s.step_status(s.spec.step("q_meter_location")) == "inactive"
    s2 = new()
    assert s2.step_status(s2.spec.step("q_meter_location")) == "todo"


# ------------------------------------------------------------------ never invent
def test_skip_leaves_items_for_a_human_and_flags_it():
    s = new()
    photo(s, MODERN)
    photo(s, DIGITAL)
    s.skip("hak", "Can't find the service connection box")
    out = s.summary()
    hak = by_title(s, out)["Photo of the service connection box"]
    assert hak["status"] == "needs_human" and hak["value"] is None
    assert "skipped on site" in flags(out)


def test_answer_contradicting_photo_is_a_conflict_not_resolved():
    s = new()
    photo(s, WOOD_MIXED_2M)                                  # photo: 2 meters
    r = s.answer("q_meter_count", "1")
    assert r["conflicts"]
    out = s.summary()
    merge = by_title(s, out)["Meters need merging?"]
    assert merge["status"] == "conflict" and merge["value"] is None
    types = {e["type"] for e in merge["evidence"]}
    assert {"photo", "user"} <= types                        # both candidates shown
    assert any(f["level"] == "high" and "conflict" in f["text"].lower() for f in out["flags"])


def test_answer_fills_gap_when_photos_say_nothing():
    s = new()
    s.answer("q_meter_location", "garage")
    out = s.summary()
    loc = by_title(s, out)["Meter location"]
    assert loc["value"] == "garage" and any(e["type"] == "user" for e in loc["evidence"])


def test_planned_heat_pump_with_small_fuse_is_flagged():
    s = new()
    photo(s, HAK_35A, step_id="hak")
    s.answer("q_planned_loads", ["Heat pump"])
    assert "heat pump planned with a 35 a main fuse" in flags(s.summary())


# ------------------------------------------------------------------ answers
@pytest.mark.parametrize("raw,expected", [("2", "2"), ("2 Zähler", "2"), ("two meters, 2", "2"), ("3", "3 or more")])
def test_voice_like_answers_are_matched(raw, expected):
    s = new()
    assert s.answer("q_meter_count", raw)["value"] == expected


def test_invalid_answers_rejected():
    s = new()
    with pytest.raises(ValueError):
        s.answer("q_meter_count", "many")
    with pytest.raises(ValueError):
        s.answer("q_planned_loads", ["Pool"])
    with pytest.raises(ValueError):
        s.answer("cabinet_overview", "x")                    # not a question


# ------------------------------------------------------------------ same pipeline as all-at-once
@pytest.mark.parametrize("files", [[MODERN, DIGITAL, HAK_35A], [WOOD_MIXED_2M, FERRARIS, SECOND, HAK_CLOSED]])
def test_guided_result_equals_all_at_once_on_same_photos(files):
    s = new()
    for f in files:
        photo(s, f, force=True)
    guided = s.summary()["items"]
    ctx = VisitContext(checklist_items=s.checklist, photos=[IMG / f for f in files])
    once = {r.item_id: r for r in reversed(confidence_gate(electrical.run(ctx).items))}
    for iid, r in once.items():
        assert guided[iid]["value"] == r.value and guided[iid]["status"] == r.status


# ------------------------------------------------------------------ confirm
def test_more_photos_until_confirm_then_locked():
    s = new()
    photo(s, MODERN)
    s.skip("meter_closeup", "later")
    s.reopen("meter_closeup")                                # changed my mind: add the photo after all
    assert s.current().id == "meter_closeup"
    photo(s, DIGITAL)
    out = s.confirm()
    assert out["confirmed"]
    with pytest.raises(SessionLocked):
        photo(s, HAK_35A)


def test_full_flow_reaches_the_end():
    s = new()
    for f in (MODERN, DIGITAL, HAK_35A):
        photo(s, f)
    s.answer("q_meter_count", "1")
    s.answer("q_meter_location", "hallway")
    s.answer("q_planned_loads", ["Neither"])
    st = s.state()
    assert st["current"] is None
    assert st["progress"]["done"] == st["progress"]["total"]


# ------------------------------------------------------------------ API
def test_api_end_to_end(tmp_path, monkeypatch):
    from fastapi.testclient import TestClient

    import copilot.guided.api as api
    monkeypatch.setattr(api, "UPLOAD_DIR", tmp_path)
    c = TestClient(api.app)
    assert "electrical" in c.get("/api/guided/parts").json()
    sid = c.post("/api/guided/sessions", json={"part": "electrical"}).json()["session_id"]

    def up(name, **form):
        return c.post(f"/api/guided/sessions/{sid}/photos", files={"file": (name, b"fake-jpeg", "image/jpeg")},
                      data=form).json()

    assert up(ROOF)["status"] == "retake"
    assert up(MODERN)["status"] == "done"
    assert up(DIGITAL)["next_step"]["id"] == "hak"
    assert c.post(f"/api/guided/sessions/{sid}/skip", json={"reason": "no access"}).json()["step_id"] == "hak"
    r = c.post(f"/api/guided/sessions/{sid}/answers", json={"step_id": "q_meter_count", "value": "1"})
    assert r.status_code == 200
    assert c.post(f"/api/guided/sessions/{sid}/answers", json={"step_id": "q_meter_count", "value": "x"}).status_code == 422
    summ = c.get(f"/api/guided/sessions/{sid}/summary").json()
    assert "Photo of the service connection box" in summ["open_items"]
    assert c.post(f"/api/guided/sessions/{sid}/confirm").json()["confirmed"]
    assert c.post(f"/api/guided/sessions/{sid}/skip", json={}).status_code == 409
    assert c.get("/api/guided/sessions/nope").status_code == 404


# ------------------------------------------------------------------ docs/DEMO_WORKFLOW_SPEC.md alignment
def test_confidence_gate_leaves_low_confidence_answers_empty():
    s = new()
    photo(s, MODERN)
    photo(s, DIGITAL)                                        # digital meter rule: confidence 0.6
    change = by_title(s, s.summary())["Meter change needed?"]
    assert change["status"] == "needs_human" and change["value"] is None
    assert "Not sure enough to pre-fill" in change["note"] and "Top candidates: No" in change["note"]


def test_ai_items_are_yellow_and_answers_are_green():
    s = new()
    photo(s, OLD_SCREW)
    s.answer("q_meter_count", "1")                           # photo says 1 too: no new info, stays AI
    out = by_title(s, s.summary())
    assert out["Meter cabinet replacement"]["review_state"] == "ai_estimate"
    s2 = new()
    s2.answer("q_meter_location", "garage")
    assert by_title(s2, s2.summary())["Meter location"]["review_state"] == "confirmed_by_user"


def test_every_action_returns_a_batch_delta():
    s = new()
    fb = photo(s, ROOF)
    assert fb.batch_delta["rejected_photos"][0]["file"] == ROOF
    assert fb.batch_delta["affected_item_ids"] == []
    fb = photo(s, OLD_SCREW)
    d = fb.batch_delta
    callout = [f for f in d["new_flags"] if f.get("code") == "outdated_cabinet"]   # spec beat 5
    assert d["affected_item_ids"] and callout and "wooden board" in callout[0]["explanation"]
    assert callout[0]["append_note"]["text"]
    assert d["batch_id"].endswith("-2")
    photo(s, WOOD_MIXED_2M, step_id="cabinet_overview", force=True)
    r = s.answer("q_meter_count", "1")
    assert r["batch_delta"]["new_conflicts"]


def test_finish_readiness_lists_what_blocks():
    s = new()
    photo(s, MODERN)
    s.skip("meter_closeup", "locked")
    fr = s.summary()["finish_readiness"]
    assert fr["ready"] is False
    reasons = " ".join(r for b in fr["blocking_sections"] for r in b["reasons"])
    assert "needs a human check" in reasons
