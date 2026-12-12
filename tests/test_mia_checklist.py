"""Mia covers the whole checklist: question bank, topic grouping, conditions, call answers -> checklist items."""
from pathlib import Path

import pytest

from copilot.agents.voice import assistant, call_answers
from copilot.agents.voice.questions import QUESTIONS, TOPICS, bank_for, spoken
from copilot.checklist import flatten, load_checklist
from copilot.crosscheck import merge
from copilot.schema import ChecklistOutput, ItemResult

CL = Path("data/checklist.example.en.json")
pytestmark = pytest.mark.skipif(not CL.exists(), reason="checklist data not set up (scripts/setup_data.py)")


@pytest.fixture(scope="module")
def items():
    return flatten(load_checklist(CL))


def by_title(items, title):
    return [i for i in items if i.title == title]


def test_bank_covers_every_spoken_item(items):
    bank = bank_for(items)
    spoken_titles = {i.title for i in items if spoken(i)}
    assert set(bank) == spoken_titles
    assert len(bank) == 32    # 33 non-photo titles minus the photo-quality tick list (installer ticks it, nobody says it)
    assert all(t in QUESTIONS for t in bank)      # every one has a curated EN + DE question
    assert all(q.de and q.en and q.topic in TOPICS for q in bank.values())
    assert "Photo quality check" not in bank and not any(i.type == "Image" for i in items if i.title in bank)


def test_bank_in_topic_order(items):
    topics = [q.topic for q in bank_for(items).values()]
    assert topics == sorted(topics, key=TOPICS.index)


def all_open(items):
    return ChecklistOutput(items=merge([], items, []), flags=[])


def test_open_questions_grouped_no_cap(items):
    groups = assistant.open_by_topic(all_open(items), items)
    names = [t for t, _ in groups]
    assert names == [t for t in TOPICS if t in names]           # spoken order
    qs = assistant.open_questions(all_open(items), items)
    assert len(qs) > 8                                            # the old cap of 8 is gone
    assert len(qs) == len(set(qs))                               # repeated titles asked once
    assert not any("Please take a photo" in q for q in qs)       # photos are not asked by voice
    v = assistant.dynamic_variables(all_open(items), items, "test")
    assert v["open_questions"].startswith("## Customer wishes")
    assert "topics_overview" in v and int(v["n_open"]) == len(qs)


def test_conflicts_first(items):
    t = by_title(items, "Tile type")[0]
    res = merge([ItemResult(item_id=t.id, value="Pantile", status="filled", source_agent="roof"),
                 ItemResult(item_id=t.id, value="Beaver tail", status="filled", source_agent="mia")], items, [])
    groups = assistant.open_by_topic(ChecklistOutput(items=res, flags=[]), items)
    assert groups[0][0] == "Two answers to settle" and "Tile type" in groups[0][1][0] and "CONFLICT" in groups[0][1][0]


def test_skip_if_follow_up_dropped(items):
    pv = by_title(items, "Existing PV system (incl. balcony solar)")[0]
    res = merge([ItemResult(item_id=pv.id, value="No", status="filled", source_agent="voice")], items, [])
    qs = assistant.open_questions(ChecklistOutput(items=res, flags=[]), items)
    assert not any(q.startswith("Details of the existing system") for q in qs)


TURNS = [
    {"role": "agent", "message": "Can scaffolding go up around the house?"},
    {"role": "user", "message": "Yes, no problem, there's space all around."},
    {"role": "agent", "message": "What kind of roof tiles are on the house?"},
    {"role": "user", "message": "They're Frankfurt pan tiles, the concrete ones."},
    {"role": "agent", "message": "Where is the electricity meter?"},
    {"role": "user", "message": "Down in the basement, next to the stairs."},
    {"role": "agent", "message": "What's the meter number?"},
    {"role": "user", "message": "No idea, honestly."},
]


def test_answers_map_to_items_with_verbatim_quotes(items):
    ans = call_answers.CallAnswers(answers=[
        call_answers.CallAnswer(title="Can scaffolding be put up?", value=["Yes"], quote="Yes, no problem"),
        call_answers.CallAnswer(title="Tile type", value=["Frankfurt pan tile"], quote="They're Frankfurt pan tiles"),
        call_answers.CallAnswer(title="Meter location", value=["Basement, next to the stairs"],
                                quote="Down in the basement, next to the stairs."),
        call_answers.CallAnswer(title="Meter number", value=[], quote="", unknown=True),
        call_answers.CallAnswer(title="Property type", value=["Barn"], quote="it's a barn"),   # never said -> dropped
    ])
    res, unknown = call_answers.to_results(ans, TURNS, items)
    got = {next(i.title for i in items if i.id == r.item_id): r for r in res}
    assert got["Can scaffolding be put up?"].value == "Yes" and got["Tile type"].value == "Frankfurt pan tile"
    assert got["Meter location"].value.startswith("Basement")
    assert "Property type" not in got                                   # invented quote rejected
    assert unknown == ["Meter number"]                                   # stays open
    assert all(r.source_agent == "mia" and r.evidence[0].type == "voice_note" for r in res)
    # a title in two blocks is stored on both items (meter location exists for PV and heat pump)
    assert sum(1 for r in res if r.item_id in {i.id for i in by_title(items, "Meter location")}) == 2


def test_unmatched_option_needs_human(items):
    ans = call_answers.CallAnswers(answers=[call_answers.CallAnswer(
        title="Tile type", value=["slate"], quote="They're Frankfurt pan tiles")])
    res, _ = call_answers.to_results(ans, TURNS, items)
    assert res and res[0].status == "needs_human" and res[0].value is None


def test_voice_scope_left_to_voice_agent(items):
    ans = call_answers.CallAnswers(answers=[call_answers.CallAnswer(
        title="Ownership", value=["Owner only"], quote="Yes, no problem")])
    res, _ = call_answers.to_results(ans, TURNS, items)
    assert res == []                      # voice-scope items go through the voice agent (voice notes), not twice


def test_human_correction_still_wins(items):
    t = by_title(items, "Tile type")[0]
    merged = merge([ItemResult(item_id=t.id, value="Pantile", status="filled", source_agent="mia"),
                    ItemResult(item_id=t.id, value="Beaver tail", status="filled", source_agent="user")], items, [])
    assert merged[t.id].value == "Beaver tail"
