"""room: model JSON is cleaned at the trust boundary, two looks are merged with ghosts for the unconfirmed, uploads are checked, failures give no value."""
import asyncio
import base64
import copy

import pytest
from fastapi.testclient import TestClient

import main
from maps_agent import facade, room, room_api
from maps_agent.contract import NoData

SOFA = {"kind": "sofa", "label": "grey sofa", "x": 1.5, "z": 3.0, "w": 2.0, "d": 0.9, "h": 0.85, "y": 0, "facing": "back", "color": "#aaa9a6", "accent": None}
TV = {"kind": "tv", "label": "tv", "x": 4.0, "z": 0.3, "w": 1.2, "d": 0.08, "h": 0.7, "y": 0.6, "facing": "front", "color": "#111111", "accent": None}
LOOK = {"visible": True, "confidence": 0.8, "unseen": "front wall",
        "room": {"type": "living", "w": 5.0, "d": 4.0, "h": 2.5, "floor": {"material": "plank", "color": "#b08050"}, "wall_color": "#e0e0e0", "ceiling_color": "#ffffff",
                 "openings": [{"wall": "right", "kind": "window", "at": 2.0, "w": 1.4, "h": 1.3, "sill": 0.9, "color": "#ffffff"}], "items": [SOFA, TV]}}


def look(**over):
    return {**copy.deepcopy(LOOK), **over}


def test_clean_keeps_only_valid_bounded_values():
    bad = look(room={**LOOK["room"], "items": [{**SOFA, "kind": "spaceship"}, {**SOFA, "w": None}, {**SOFA, "x": 99, "color": "red"}],
                     "openings": [{"wall": "roof", "kind": "window", "at": 1, "w": 1}, {"wall": "back", "kind": "door", "at": 4.5, "w": 0.9}]})
    r = room._clean(bad, False)["rooms"][0]
    assert [i["x"] for i in r["items"]] == [5.0] and r["items"][0]["color"] is None      # unknown kind and missing size dropped; x clamped into the room; bad colour -> none
    assert [o["wall"] for o in r["openings"]] == ["back"]
    assert room._clean(look(visible=False), False) is None and room._clean(look(room={"w": None, "d": 3}), False) is None and room._clean("x", False) is None


def test_two_looks_agree_or_leave_ghosts():
    m = room.merge([look(), look()])
    r = m["rooms"][0]
    assert m["stats"] == {"items": 2, "agreed": 2, "rooms": 1} and r["agreed"] and all(i["agreed"] for i in r["items"] + r["openings"])
    other = look(room={**LOOK["room"], "w": 5.2, "items": [{**SOFA, "x": 1.6}, {**SOFA, "kind": "bed", "x": 4.0, "z": 3.5}]})   # TV missing, a bed the first look did not see
    m = room.merge([look(), other])
    by = {i["kind"]: i for i in m["rooms"][0]["items"]}
    assert by["sofa"]["agreed"] and abs(by["sofa"]["x"] - 1.55) < 0.01                  # matched: averaged
    assert not by["tv"]["agreed"] and not by["bed"]["agreed"]                          # seen by one look only: kept, marked
    far = look(room={**LOOK["room"], "w": 9.0})
    assert room.merge([look(), far])["rooms"][0]["agreed"] is False                     # sizes differ by more than 30 %: flagged, not trusted


def test_one_look_is_all_ghosts_and_no_look_is_none():
    m = room.merge([look(), {}])
    assert m["stats"]["agreed"] == 0 and not m["rooms"][0]["agreed"] and not any(i["agreed"] for i in m["rooms"][0]["items"])
    assert room.merge([{}, {"visible": False}]) is None


def test_plan_rooms_are_matched_by_overlap():
    plan = {"visible": True, "confidence": 0.9, "scale": "printed", "rooms": [
        {"type": "living", "name": "Wohnen", "x": 0, "z": 0, "w": 5, "d": 4, "openings": [{"wall": "back", "kind": "window", "at": 2.5, "w": 1.6}]},
        {"type": "kitchen", "name": "Kueche", "x": 5, "z": 0, "w": 3, "d": 4, "openings": []}]}
    moved = copy.deepcopy(plan)
    moved["rooms"][1].update(x=7, z=6)                                                   # the second look puts the kitchen somewhere else
    m = room.merge([plan, moved], plan=True)
    assert [r["agreed"] for r in m["rooms"][:1]] == [True] and m["stats"]["rooms"] == 3 and sum(r["agreed"] for r in m["rooms"]) == 1
    assert all(r["items"] == [] for r in m["rooms"])                                     # a plan has no furniture


def test_empty_answer_or_timeout_gives_no_room(monkeypatch):
    async def empty(client, content, model=None, effort=None):
        return {}
    monkeypatch.setattr(room, "ask_json", empty)
    monkeypatch.setenv("OPENAI_API_KEY", "sk-test")
    with pytest.raises(NoData):
        asyncio.run(room.analyse(None, [b"\xff\xd8\xff"]))
    with pytest.raises(NoData):
        asyncio.run(room.analyse(None, []))
    async def slow(*a, **k):
        await asyncio.sleep(5)
    monkeypatch.setattr(room, "analyse", slow)
    monkeypatch.setattr(room, "TIMEOUT_S", 0.05)
    with pytest.raises(NoData, match="timed out"):
        asyncio.run(room.run([b"\xff\xd8\xff"]))


def test_upload_check_and_route(monkeypatch):
    jpg = "data:image/jpeg;base64," + base64.b64encode(b"\xff\xd8\xff" + b"0" * 20).decode()
    assert room_api.decode([jpg]) == [b"\xff\xd8\xff" + b"0" * 20]
    for bad in ("data:image/jpeg;base64," + base64.b64encode(b"<script>").decode(), "http://x/y.jpg", "data:text/html;base64,AAAA"):
        with pytest.raises(NoData):
            room_api.decode([bad])
    c = TestClient(main.app)
    seen = {}

    async def fake(images, plan=False):
        seen["n"], seen["plan"] = len(images), plan
        return {"kind": "plan" if plan else "room", "answer": {"rooms": []}}
    monkeypatch.setattr(room, "run", fake)
    assert c.post("/maps/room", json={"images": [jpg], "kind": "plan"}).json()["kind"] == "plan" and seen == {"n": 1, "plan": True}
    assert c.post("/maps/room", json={"images": ["nope"]}).status_code == 422            # not an image: refused before any model call
    assert c.post("/maps/room", json={"images": [jpg] * 5}).status_code == 422           # more than 4 images


def test_facade_photo_route(monkeypatch):
    jpg = "data:image/jpeg;base64," + base64.b64encode(b"\xff\xd8\xff" + b"0" * 20).decode()

    async def fake(client, images, model=None):
        return {"answer": {"wall": {"material": "render"}}, "answers": [], "model": "m"}
    monkeypatch.setattr(facade, "analyse", fake)
    c = TestClient(main.app)
    j = c.post("/maps/facade-photo", json={"images": [jpg]}).json()
    assert j["source"] == "site_photo" and j["camera"] is None and j["answer"]["wall"]["material"] == "render"

    async def none(client, images, model=None):
        raise NoData("not recognisable")
    monkeypatch.setattr(facade, "analyse", none)
    assert c.post("/maps/facade-photo", json={"images": [jpg]}).status_code == 422      # no house in the photo: no look, not a guess
    assert c.post("/maps/facade-photo", json={"images": ["x"]}).status_code == 422
