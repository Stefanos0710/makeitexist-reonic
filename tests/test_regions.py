"""Regions: every flag / answer points at WHERE on the photo it came from, and annotate draws it.
Offline (golden labels incl. hand-drawn boxes); stand-in images because the Reonic photos are not in git."""
import os

os.environ["ELECTRICAL_OFFLINE"] = "1"

from PIL import Image  # noqa: E402

from copilot.agents.base import VisitContext  # noqa: E402
from copilot.agents.electrical import agent as electrical  # noqa: E402
from copilot.agents.electrical.schema import ElectricalObservation, Region  # noqa: E402
from copilot.agents.electrical.vision import observe_all  # noqa: E402
from copilot.annotate import annotate, collect  # noqa: E402
from copilot.checklist import flatten, load_checklist  # noqa: E402

CL = flatten(load_checklist("data/checklist.example.en.json"))
TITLE = {i.id: i.title for i in CL}
OLD_CABINET, HAK_CLOSED, GLARE, ROOF = ("img_1l7ird1l7ird1l7i.jpg", "img_z587n9z587n9z587.jpg",
                                        "img_dojgfxdojgfxdojg.jpg", "img_j2dsl7j2dsl7j2ds.jpg")


def _run(tmp_path, *files):
    photos = []
    for f in files:
        Image.new("RGB", (320, 180), "white").save(tmp_path / f)
        photos.append(tmp_path / f)
    out = electrical.run(VisitContext(checklist_items=CL, photos=photos))
    return photos, out


def _flag(out, words):
    return next(f for f in out.flags if words in f.text.lower())


def test_flags_point_at_the_region_they_come_from(tmp_path):
    _, out = _run(tmp_path, OLD_CABINET, HAK_CLOSED, GLARE, ROOF)
    callout = [e for e in _flag(out, "outdated").evidence if e.type == "photo"]
    assert {(e.file, e.region) for e in callout} == {(OLD_CABINET, "wooden_board"), (OLD_CABINET, "screw_fuses"),
                                                    (OLD_CABINET, "meter_cabinet")}   # board, fuses, full cabinet
    for words, region, file in [("closed cover", "closed_cover", HAK_CLOSED),
                                ("glare", "glare", GLARE)]:
        ev = [e for e in _flag(out, words).evidence if e.type == "photo"]
        assert [(e.file, e.region) for e in ev] == [(file, region)], words
        assert len(ev[0].box) == 4 and ev[0].box[0] < ev[0].box[2]
    dark = [e for e in _flag(out, "too dark").evidence if e.type == "photo"]
    assert dark[0].file == HAK_CLOSED and dark[0].box is None          # whole-photo problem: no box
    assert not any(e.file == ROOF for f in out.flags for e in f.evidence)


def test_annotate_marks_problems_red_and_irrelevant_photos(tmp_path):
    photos, out = _run(tmp_path, OLD_CABINET, HAK_CLOSED, ROOF)
    context, irrelevant = electrical.annotation_context(observe_all(photos))
    assert irrelevant == {ROOF}
    marks, notes = collect(out.items, out.flags, TITLE, context)
    kinds = {m.region: m.kind for m in marks[OLD_CABINET]}
    assert kinds["screw_fuses"] == kinds["wooden_board"] == "problem"   # behind the outdated-system callout
    assert kinds["meter_ferraris"] == "evidence"                       # backs 'Meter change needed? = Yes'
    assert any("too dark" in n.lower() for n in notes[HAK_CLOSED])
    written = annotate(photos, out.items, out.flags, tmp_path / "ann", TITLE, context, irrelevant)
    assert [p.name for p in written] == [p.stem + ".jpg" for p in photos]
    assert Image.open(written[0]).size[1] > 180                        # legend added under the photo


def test_bad_boxes_from_the_model_are_dropped_not_fatal():
    o = ElectricalObservation(file="a.jpg", photo_type="meter_closeup", regions=[
        {"label": "glare", "box": [0.6, 0.5, 0.2, 1.4]},   # swapped + out of range -> repaired
        {"label": "glare", "box": [0.1, 0.2]},              # wrong length -> dropped
        {"label": "water_meter", "box": [0, 0, 1, 1]},      # unknown label -> dropped
    ])
    assert o.regions == [Region(label="glare", box=[0.2, 0.5, 0.6, 1.0])]


def test_schema_is_valid_for_openai_structured_outputs():
    from openai.lib._pydantic import to_strict_json_schema
    s = to_strict_json_schema(ElectricalObservation)
    assert "regions" in s["required"] and "Region" in s["$defs"]
