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
    return " | ".join(f.text for f in flags).lower()


def test_old_house_cabinet_needs_replacement_and_fuse_not_guessed():
    items, flags, _ = visit(OLD_CABINET, FERRARIS_CLOSEUP, HAK_CLOSED, ROOF)
    rep = items["Meter cabinet replacement"]
    assert rep.value == "Yes" and rep.status == "filled"
    assert any(e.file == OLD_CABINET for e in rep.evidence)          # evidence points at the photo
    assert items["Meter change needed?"].value == "Yes"              # Ferraris meter
    assert items["Meters need merging?"].value == "No"
    assert items["Photo of the service connection box"].value  # slot filled with the closed box photo
    t = flag_text(flags)
    assert "wooden board" in t and "screw-in fuses" in t
    assert "closed cover" in t and "not guessed" in t               # Reonic: flag, don't invent
    assert not any(ROOF == e.file for r in items.values() for e in r.evidence)


def test_modern_house_no_replacement_but_small_main_fuse():
    items, flags, _ = visit(MODERN, DIGITAL_CLOSEUP, HAK_35A)
    assert items["Meter cabinet replacement"].value == "No"
    assert items["Meter change needed?"].value == "No"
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
    assert "2 meters" in t and "reflection" in t and "not readable" in t


def test_unclear_cabinet_is_not_sure_and_missing_photos_flagged():
    items, flags, _ = visit(UNCLEAR)
    rep = items["Meter cabinet replacement"]
    assert rep.value == "Not sure" and rep.status == "needs_human"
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
    """The online path sends the image + schema to OpenAI and keeps our file name (mocked, no network)."""
    from types import SimpleNamespace

    from copilot.agents.electrical import vision
    from copilot.agents.electrical.schema import ElectricalObservation

    sent = {}

    class FakeCompletions:
        def parse(self, **kw):
            sent.update(kw)
            parsed = ElectricalObservation(file="model-made-this-up.jpg", photo_type="meter_closeup")
            return SimpleNamespace(choices=[SimpleNamespace(message=SimpleNamespace(parsed=parsed))])

    class FakeClient:
        chat = SimpleNamespace(completions=FakeCompletions())

    import copilot.tracing as tracing
    monkeypatch.setattr(tracing.openai, "OpenAI", lambda: FakeClient())
    from PIL import Image
    img = tmp_path / DIGITAL_CLOSEUP
    Image.new("RGB", (8, 8)).save(img)                  # works without the (uncommitted) Reonic photos
    obs = vision.observe_photo(img)
    assert obs.file == DIGITAL_CLOSEUP
    assert sent["response_format"] is ElectricalObservation
    content = sent["messages"][1]["content"]
    assert content[1]["image_url"]["url"].startswith("data:image/jpeg;base64,")
