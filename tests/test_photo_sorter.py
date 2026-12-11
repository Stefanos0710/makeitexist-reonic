"""Photo sorter (offline = data/images/LABELS.csv): categories, slots, routing, retake requests."""
import os

os.environ.update(SORTER_OFFLINE="1", ELECTRICAL_OFFLINE="1", ROOF_OFFLINE="1")

from pathlib import Path  # noqa: E402

from copilot.agents.base import VisitContext  # noqa: E402
from copilot.agents.photo_sorter import agent as sorter  # noqa: E402
from copilot.agents.photo_sorter.schema import PhotoSort  # noqa: E402
from copilot.checklist import flatten, load_checklist  # noqa: E402
from copilot.orchestrator import load_case, run  # noqa: E402

CL = flatten(load_checklist("data/checklist.example.en.json"))
TITLE = {i.id: i.title for i in CL}
IMG = Path("data/images")
CABINET, OIL_BOILER, GARDEN, ROOF = ("img_hsizg1hsizg1hsiz.jpg", "img_2lwd9u2lwd9u2lwd.jpg",
                                     "img_5cq8xi5cq8xi5cq8.jpg", "img_j2dsl7j2dsl7j2ds.jpg")


def test_labels_and_slots_for_a_mixed_visit():
    ctx = VisitContext(checklist_items=CL, photos=[IMG / f for f in (CABINET, OIL_BOILER, GARDEN, ROOF)])
    out = sorter.run(ctx)
    cat = {l.file: l.category for l in ctx.photo_labels}
    assert cat[CABINET] == "meter_cabinet_open" and cat[OIL_BOILER] == "heating_system"
    assert cat[GARDEN] == "hp_outdoor_location"
    filled = {TITLE[r.item_id]: r for r in out.items}
    # slots nobody else owns are filled by the sorter ...
    heating = filled["Photos of the current heating system"]
    assert list(heating.value.values()) == [[OIL_BOILER]] and heating.status == "filled"
    assert filled["Heat pump location outdoors"].value
    # ... the electrical / roof slots are left to their agents (no double answers -> no fake conflicts)
    assert "Photos of the meter cabinet" not in filled and "Photo of a roof tile" not in filled


def test_unusable_photo_gets_a_retake_flag(monkeypatch):
    monkeypatch.setattr(sorter, "sort_all", lambda photos, **kw: [
        PhotoSort(file=OIL_BOILER, category="heating_system", quality_issues=["blur"], confidence=0.8)])
    out = sorter.run(VisitContext(checklist_items=CL, photos=[IMG / OIL_BOILER]))
    f = out.flags[0]
    assert f.code == "retake_photo" and "too blurry" in f.text.lower() and f.evidence[0].file == OIL_BOILER


def test_pipeline_routes_photos_and_keeps_electrical_answers():
    ctx = load_case("eval/cases/case_04_gaps_and_bad_photos")
    out = run(ctx)
    assert {p.file for p in out.photos} >= {p.name for p in ctx.photos}       # every photo labelled
    by_title = {TITLE[k]: v for k, v in out.items.items()}
    assert by_title["Meter cabinet replacement"].value == "Yes"
    assert any(f.code == "outdated_cabinet" for f in out.flags)


def test_online_request_shape(monkeypatch, tmp_path):
    from types import SimpleNamespace

    import copilot.tracing as tracing
    from PIL import Image

    sent = {}

    class FakeResponses:
        def parse(self, **kw):
            sent.update(kw)
            return SimpleNamespace(output_parsed=PhotoSort(file="x", category="heating_system", confidence=0.9),
                                   status="completed")

    monkeypatch.setattr(tracing.openai, "OpenAI", lambda: SimpleNamespace(responses=FakeResponses()))
    img = tmp_path / OIL_BOILER
    Image.new("RGB", (8, 8)).save(img)
    s = sorter.sort_photo(img, model="m")
    assert s.file == OIL_BOILER and sent["text_format"] is PhotoSort and sent["model"] == "m"
    assert sent["input"][0]["content"][1]["detail"] == "low"
