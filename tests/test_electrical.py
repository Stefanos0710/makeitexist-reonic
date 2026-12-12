"""Electrical agent, offline: golden observations -> aggregate -> YAML rules -> checklist items.
No LLM needed (ELECTRICAL_OFFLINE=1). Each test is a mini site visit with answers decided up front."""
import os
from pathlib import Path

import pytest

os.environ["ELECTRICAL_OFFLINE"] = "1"

from copilot.agents.base import VisitContext  # noqa: E402
from copilot.agents.electrical import agent as electrical  # noqa: E402
from copilot.checklist import flatten, load_checklist  # noqa: E402

CL = flatten(load_checklist("data/checklist.example.en.json"))
IMG = Path("data/images")
OLD_CABINET, WOOD_MIXED, MODERN, UNCLEAR = (
    "img_hsizg1hsizg1hsiz.jpg", "img_jjtt1yjjtt1yjjtt.jpg", "img_sevd9xsevd9xsevd.jpg", "img_299wuk299wuk299w.jpg")
FERRARIS_CLOSEUP, DIGITAL_CLOSEUP, GLARE = "img_a7y88la7y88la7y8.jpg", "img_r6syotr6syotr6sy.jpg", "img_dojgfxdojgfxdojg.jpg"
HAK_CLOSED, HAK_35A, HAK_UNREADABLE = "img_z587n9z587n9z587.jpg", "img_jqbxgmjqbxgmjqbx.jpg", "img_g9h527g9h527g9h5.jpg"
ROOF = "img_j2dsl7j2dsl7j2ds.jpg"  # not electrical, must be ignored


def visit(*files):
    ctx = VisitContext(checklist_items=CL, photos=[IMG / f for f in files])
    out = electrical.run(ctx)
    by_title = {}
    for r in out.items:
        title = next(i.title for i in CL if i.id == r.item_id)
        by_title.setdefault(title, r)
    return by_title, out.flags, ctx


def flag_text(flags):
    return " | ".join(f"{f.text} {f.explanation or ''}" for f in flags).lower()


def test_old_house_cabinet_needs_replacement_and_fuse_not_guessed():
    items, flags, _ = visit(OLD_CABINET, FERRARIS_CLOSEUP, HAK_CLOSED, ROOF)
    rep = items["Meter cabinet replacement"]
    assert rep.value == "Yes" and rep.status == "filled"
    assert any(e.file == OLD_CABINET for e in rep.evidence)          # evidence points at the photo
    assert items["Meter change needed?"].value == "Yes"              # Ferraris meter
    assert items["Meters need merging?"].value == "No"
    assert items["Photo of the service connection box"].value  # slot filled with the closed box photo
    t = flag_text(flags)
    callout = [f for f in flags if f.code == "outdated_cabinet"]      # spec beat 5: one red callout, reasons inside
    assert len(callout) == 1 and callout[0].level == "high"
    assert "wooden board" in t and "screw-in fuses" in t and "no rcd" in t   # AGENTS.md beat 5 reasons
    assert callout[0].append_note and "outdated" in callout[0].append_note.text
    assert "closed cover" in t and "not guessed" in t               # Reonic: flag, don't invent
    assert not any(ROOF == e.file for r in items.values() for e in r.evidence)


def test_modern_house_no_replacement_but_small_main_fuse():
    items, flags, _ = visit(MODERN, DIGITAL_CLOSEUP, HAK_35A)
    assert items["Meter cabinet replacement"].value == "No"
    change = items["Meter change needed?"]                           # digital meter: 'No' only at 0.6 -> gate
    assert change.value is None and change.status == "needs_human" and "No / Yes" in change.note
    m = items["Photo of meter 1.8.0 (readable meter number and reading)"]
    assert m.status == "filled" and list(m.value.values()) == [[DIGITAL_CLOSEUP]]
    t = flag_text(flags)
    assert "main fuse 35 a" in t
    assert "wooden" not in t


def test_two_meters_left_to_human_and_bad_photos_flagged():
    items, flags, _ = visit(WOOD_MIXED, GLARE, HAK_UNREADABLE)
    assert items["Meter cabinet replacement"].value == "Yes"
    merge = items["Meters need merging?"]
    assert merge.status == "needs_human" and merge.value is None    # not decided by the system
    m = items["Photo of meter 1.8.0 (readable meter number and reading)"]
    assert m.status == "needs_human"                                 # glare: reading unreadable
    q = items["Photo quality check"]
    assert "No distracting reflections" not in q.value and GLARE in q.note
    t = flag_text(flags)
    assert "2 meters" in t and "not readable" in t
    retake = [f for f in flags if f.code == "retake_photo"]          # spec beat 4: retake, pointing at the glare
    assert len(retake) == 1 and "glare" in retake[0].text.lower()
    assert retake[0].level == "high" and retake[0].explanation        # AGENTS.md: high + "?" text
    assert [(e.file, e.region) for e in retake[0].evidence] == [(GLARE, "glare")]
    num = items["Meter number"]
    assert num.status == "needs_human" and "retake" in num.note.lower()   # not 'missing': the photo exists


def test_unclear_cabinet_is_not_sure_and_missing_photos_flagged():
    items, flags, _ = visit(UNCLEAR)
    rep = items["Meter cabinet replacement"]
    assert rep.value is None and rep.status == "needs_human"         # 0.4 < gate: candidates, no pre-selection
    assert "Yes / No" in rep.note
    assert items["Photo of the service connection box"].status == "missing"
    assert items["Meter number"].status == "missing"
    assert "missing photo: service connection box" in flag_text(flags)


def test_no_electrical_photos_at_all():
    items, flags, _ = visit(ROOF)
    assert items["Meter cabinet replacement"].status == "missing"
    assert "missing photo: open meter cabinet" in flag_text(flags)


@pytest.mark.parametrize("title", ["Meter number", "Photo quality check", "Photo of meter 1.8.0 (readable meter number and reading)"])
def test_duplicate_titles_filled_in_every_block(title):
    ids = {i.id for i in CL if i.title == title}
    ctx = VisitContext(checklist_items=CL, photos=[IMG / OLD_CABINET, IMG / FERRARIS_CLOSEUP])
    got = {r.item_id for r in electrical.run(ctx).items}
    assert ids <= got


def test_vision_request_shape(monkeypatch, tmp_path):
    """The online path sends the image + schema to OpenAI (Responses API) and keeps our file name (mocked)."""
    from types import SimpleNamespace

    from copilot.agents.electrical import vision
    from copilot.agents.electrical.schema import ElectricalObservation

    sent = {}

    class FakeResponses:
        def parse(self, **kw):
            sent.update(kw)
            parsed = ElectricalObservation(file="model-made-this-up.jpg", photo_type="meter_closeup",
                                           regions=[{"label": "meter_display", "box": [0.3, 0.3, 0.7, 0.6]}])
            usage = SimpleNamespace(input_tokens=1200, output_tokens=300,
                                    output_tokens_details=SimpleNamespace(reasoning_tokens=100))
            return SimpleNamespace(output_parsed=parsed, usage=usage, status="completed")

    class FakeClient:
        responses = FakeResponses()

    import copilot.tracing as tracing
    monkeypatch.setattr(tracing.openai, "OpenAI", lambda: FakeClient())
    from PIL import Image
    img = tmp_path / DIGITAL_CLOSEUP
    Image.new("RGB", (8, 8)).save(img)                  # works without the (uncommitted) Reonic photos
    obs, meta = vision.call_vision(img, model="some-model")
    assert obs.file == DIGITAL_CLOSEUP and obs.regions[0].label == "meter_display"
    assert meta["model"] == "some-model" and meta["input_tokens"] == 1200 and meta["reasoning_tokens"] == 100
    assert sent["text_format"] is ElectricalObservation
    content = sent["input"][0]["content"]
    assert content[1]["type"] == "input_image" and content[1]["image_url"].startswith("data:image/jpeg;base64,")


def test_vision_failure_on_one_photo_becomes_a_flag(monkeypatch, tmp_path):
    from copilot.agents.electrical import vision
    from copilot.rules.engine import evaluate
    from copilot.agents.electrical.aggregate import aggregate
    from PIL import Image

    monkeypatch.setenv("OPENAI_API_KEY", "sk-test")
    monkeypatch.delenv("ELECTRICAL_OFFLINE", raising=False)
    monkeypatch.setattr(vision, "CACHE", tmp_path / "cache")

    def boom(path, model=None):
        raise TimeoutError("slow")
    monkeypatch.setattr(vision, "observe_photo", boom)
    img = tmp_path / "x.jpg"
    Image.new("RGB", (8, 8)).save(img)
    obs = vision.observe_all([img])
    assert vision.failed(obs[0])
    facts, src = aggregate(obs)
    out = evaluate("electrical", facts, VisitContext(checklist_items=CL), src)
    assert any("vision step failed" in f.text.lower() and f.evidence[-1].file == "x.jpg" for f in out.flags)


def test_sorter_quality_issues_count_too(monkeypatch):
    """Live run: our vision said 'blur', the sorter said 'reflection' on the glare photo. Either one counts."""
    from copilot.agents.electrical.schema import ElectricalObservation
    from copilot.schema import PhotoLabel

    monkeypatch.setattr(electrical, "observe_all", lambda photos, **kw: [ElectricalObservation(
        file=GLARE, photo_type="meter_closeup", meter_types=["digital"], quality_issues=["blur"])])
    ctx = VisitContext(checklist_items=CL, photos=[IMG / GLARE],
                       photo_labels=[PhotoLabel(file=GLARE, category="meter_reading", quality_issues=["reflection"])])
    retake = [f for f in electrical.run(ctx).flags if f.code == "retake_photo"]
    assert len(retake) == 1 and "glare" in retake[0].text.lower() and "blur" in retake[0].text
