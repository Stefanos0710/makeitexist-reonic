"""Offline tests for the voice agent's decision layer (no OpenAI key: facts are written by hand)."""
import os

os.environ["VOICE_OFFLINE"] = "1"

from copilot.agents.base import VisitContext  # noqa: E402
from copilot.agents.voice import agent as voice  # noqa: E402
from copilot.agents.voice.extract import build_segments, chunks  # noqa: E402
from copilot.agents.voice.schema import TranscriptFact  # noqa: E402
from copilot.checklist import flatten, load_checklist  # noqa: E402
from copilot.crosscheck import merge  # noqa: E402
from copilot.schema import Evidence, ItemResult  # noqa: E402

ITEMS = flatten(load_checklist("data/checklist.example.en.json"))
TRANSCRIPT = {"meetingName": "test", "segments": [
    {"timeSeconds": 0, "speaker": "Consultant", "text": "Guten Tag, schön dass es geklappt hat."},
    {"timeSeconds": 12, "speaker": "Homeowner", "text": "Wir wohnen seit 2009 hier, das Haus gehört uns."},
    {"timeSeconds": 30, "speaker": "Homeowner", "text": "Warmwasser macht so ein kleiner Durchlauferhitzer unter der Spüle."},
    {"timeSeconds": 45, "speaker": "Homeowner", "text": "Ein anderes Angebot haben wir noch nicht, nein."},
    {"timeSeconds": 60, "speaker": "Homeowner", "text": "Denkmalschutz? Ich glaube nicht, da müsste ich nachschauen."},
    {"timeSeconds": 75, "speaker": "Homeowner", "text": "Am liebsten so schnell wie möglich."},
    {"timeSeconds": 90, "speaker": "Homeowner", "text": "Eigentlich lieber in vier bis sechs Monaten, nach dem Winter."},
]}


def fact(key, values, idx, quote, certainty="explicit", role="customer", corrects=False, note=""):
    return TranscriptFact(item_key=key, values=values, segment_indices=idx, quote=quote, speaker_role=role,
                          certainty=certainty, corrects_earlier=corrects, note=note)


def ids(title):
    return [i.id for i in ITEMS if i.title == title]


def decide(facts, notes=None):
    ctx = VisitContext(checklist_items=ITEMS, transcript=TRANSCRIPT, voice_notes=notes or [])
    out = voice.decide(ctx, build_segments(ctx.transcript, ctx.voice_notes), facts)
    return out, {i.item_id: i for i in out.items}


def test_explicit_fact_fills_item_with_segment_and_verbatim_quote():
    out, by = decide([fact("ownership", ["Owner and primary residence"], [1], "das Haus gehört uns")])
    r = by[ids("Ownership")[0]]
    assert r.value == "Owner and primary residence" and r.status == "filled" and r.confidence >= 0.9
    assert r.evidence[0].type == "transcript" and r.evidence[0].segment == 1
    assert r.evidence[0].quote == "das Haus gehört uns"


def test_evidence_points_at_the_segment_with_the_quote_not_the_question_before_it():
    out, by = decide([fact("competing_offer", ["No"], [2, 3], "Ein anderes Angebot haben wir noch nicht")])
    assert by[ids("Competing offer received?")[0]].evidence[0].segment == 3


def test_hallucinated_quote_is_discarded_not_used():
    out, by = decide([fact("competing_offer", ["Yes"], [3], "wir haben schon ein Angebot von Firma X")])
    assert not by
    assert any("discarded" in f.text for f in out.flags)


def test_misnumbered_segment_is_repaired_by_searching_the_transcript():
    out, by = decide([fact("competing_offer", ["No"], [6], "Ein anderes Angebot haben wir noch nicht")])
    r = by[ids("Competing offer received?")[0]]
    assert r.value == "No" and r.evidence[0].segment == 3


def test_hedged_statement_is_needs_human_and_flagged():
    out, by = decide([fact("listed_building", ["No"], [4], "Ich glaube nicht", certainty="uncertain")])
    r = by[ids("Is the building listed (heritage protection)?")[0]]
    assert r.status == "needs_human" and r.value is None and "No" in r.note
    assert any("confirm before leaving" in f.text for f in out.flags)


def test_value_outside_options_is_not_forced_into_one():
    out, by = decide([fact("system_size", ["12 kWp"], [5], "so schnell wie möglich")])
    r = by[ids("Desired system size in kWp")[0]]
    assert r.status == "needs_human" and r.value is None


def test_self_correction_becomes_conflict_in_crosscheck_never_auto_resolved():
    out, _ = decide([fact("timeline", ["As soon as possible"], [5], "so schnell wie möglich"),
                     fact("timeline", ["In 4-6 months"], [6], "lieber in vier bis sechs Monaten")])
    flags = []
    merged = merge(out.items, ITEMS, flags)
    r = merged[ids("When should the project be carried out?")[0]]
    assert r.status == "conflict" and r.value is None and len(r.evidence) == 2
    assert flags


def test_explicit_self_correction_keeps_the_revision_and_notes_the_old_answer():
    out, by = decide([fact("timeline", ["As soon as possible"], [5], "so schnell wie möglich"),
                      fact("timeline", ["In 4-6 months"], [6], "lieber in vier bis sechs Monaten", corrects=True)])
    r = merge(out.items, ITEMS, [])[ids("When should the project be carried out?")[0]]
    assert r.status == "filled" and r.value == "In 4-6 months"
    assert "revised from 'As soon as possible' (segment 5)" in r.note


def test_roof_pitch_from_conversation_is_single_valued_with_source_note():
    out, by = decide([fact("roof_pitch", ["35°"], [6], "lieber in vier bis sechs Monaten", note="roofer's invoice")])
    r = by[ids("Roof pitch")[0]]
    assert r.value == "35°" and r.status == "filled" and "invoice" in r.note


def test_hot_water_transcript_vs_tank_photo_is_a_conflict():
    """Case 03 core: homeowner says instantaneous heater, a photo agent sees a storage tank."""
    out, _ = decide([fact("hot_water", ["Instantaneous water heater"], [2], "kleiner Durchlauferhitzer unter der Spüle")])
    hw = ids("How is hot water supplied?")[0]
    photo = ItemResult(item_id=hw, value=["Hot water storage tank"], status="filled", confidence=0.8,
                       source_agent="photo", evidence=[Evidence(type="photo", file="img_lzqddulzqddulzqd.jpg")])
    flags = []
    r = merge(out.items + [photo], ITEMS, flags)[hw]
    assert r.status == "conflict" and r.value is None
    assert {e.type for e in r.evidence} == {"transcript", "photo"}
    assert any("disagree" in f.text for f in flags)


def test_repeated_titles_fill_every_id_and_voice_notes_are_evidence():
    out, by = decide([fact("date_of_birth", ["1971-03-14"], [7], "geboren am 14.03.1971")],
                     notes=["Kunde geboren am 14.03.1971, Unterlagen folgen."])
    dob = ids("Customer's date of birth")
    assert len(dob) == 2 and all(by[i].value == "1971-03-14" for i in dob)
    assert by[dob[0]].evidence[0].type == "voice_note"


def test_simulated_call_turns_become_answer_notes():
    from copilot.agents.voice.simulate import turns_to_notes

    notes = turns_to_notes([{"role": "agent", "message": "Is the building listed?"},
                            {"role": "user", "message": "No, it's not listed."},
                            {"role": "agent", "message": "Got it."}])
    assert notes == ["Voice assistant call. Q: Is the building listed? A: No, it's not listed."]


def test_listed_building_yes_raises_high_flag():
    out, _ = decide([fact("listed_building", ["Yes"], [4], "Denkmalschutz")])
    assert any(f.level == "high" and "heritage" in f.text for f in out.flags)


def test_no_transcript_no_output_and_chunking_overlaps():
    assert voice.run(VisitContext(checklist_items=ITEMS)).items == []
    segs = build_segments({"segments": [{"speaker": "A", "text": f"s{i}"} for i in range(130)]}, [])
    ch = chunks(segs, size=60, overlap=4)
    assert ch[0][-1].index == 59 and ch[1][0].index == 56 and ch[-1][-1].index == 129
