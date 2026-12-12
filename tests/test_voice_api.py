"""Voice API (copilot/agents/voice/api.py) without network: ElevenLabs + the voice agent are stubbed."""
import os

import pytest

os.environ.setdefault("ELEVENLABS_API_KEY", "test-key")
os.environ.setdefault("ELEVENLABS_AGENT_ID", "agent_test")

fastapi = pytest.importorskip("fastapi")
from fastapi.testclient import TestClient  # noqa: E402

api = pytest.importorskip("copilot.agents.voice.api")


@pytest.fixture
def client(monkeypatch):
    monkeypatch.setattr(api, "_visits", lambda: {"v1": None})
    monkeypatch.setattr(api, "_transcript", lambda v: {"segments": []} if v == "v1" else (_ for _ in ()).throw(
        api.HTTPException(404, "unknown visit")))
    api._PULLED.clear()
    api._NOTES.clear()
    return TestClient(api.app)


def test_pull_rejects_bad_conversation_id(client):
    r = client.post("/api/voice/pull", json={"visit": "v1", "conversation_id": "../../user"})
    assert r.status_code == 400


def test_pull_unknown_visit_is_404_before_network(client, monkeypatch):
    monkeypatch.setattr(api.assistant, "conversation_done", lambda cid: pytest.fail("network called"))
    assert client.post("/api/voice/pull", json={"visit": "nope", "conversation_id": "conv_12345678"}).status_code == 404


def test_pull_pending_returns_202_and_caches_nothing(client, monkeypatch):
    monkeypatch.setattr(api.assistant, "conversation_done", lambda cid: False)
    r = client.post("/api/voice/pull", json={"visit": "v1", "conversation_id": "conv_12345678"})
    assert r.status_code == 202 and r.json()["pending"] is True
    assert not api._PULLED


def test_pull_imports_a_call_once(client, monkeypatch):
    calls = {"n": 0}
    monkeypatch.setattr(api.assistant, "conversation_done", lambda cid: True)

    def turns(cid):
        calls["n"] += 1
        return [{"role": "agent", "message": "Is the house listed?"}, {"role": "user", "message": "No."}]

    monkeypatch.setattr(api.assistant, "fetch_turns", turns)
    monkeypatch.setattr(api, "_analyse", lambda visit, notes: api.ChecklistOutput(items={}, flags=[]))
    monkeypatch.setattr(api.call_answers, "from_call", lambda t, items: ([], []))
    body = {"visit": "v1", "conversation_id": "conv_12345678"}
    first = client.post("/api/voice/pull", json=body).json()
    second = client.post("/api/voice/pull", json=body).json()
    assert first == second and calls["n"] == 1


def test_session_needs_agent_id(client, monkeypatch):
    monkeypatch.delenv("ELEVENLABS_AGENT_ID", raising=False)
    assert client.get("/api/voice/session?visit=v1").status_code == 503


def test_voice_note_returns_only_answers_from_the_note(client, monkeypatch, tmp_path):
    from copilot.schema import Evidence, ItemResult
    item = next(iter(api.BY_ID.values()))
    other = list(api.BY_ID.values())[1]
    monkeypatch.setattr(api, "ROOT", tmp_path)
    monkeypatch.setattr(api.voice, "transcribe", lambda path: "There is no competing offer for this house.")

    def analyse(visit, notes):
        if not notes:
            return api.ChecklistOutput(items={other.id: ItemResult(item_id=other.id, value="old wording", status="filled")}, flags=[])
        return api.ChecklistOutput(items={
            item.id: ItemResult(item_id=item.id, value="No", status="filled", evidence=[
                Evidence(type="voice_note", quote="no competing offer for this house")]),
            other.id: ItemResult(item_id=other.id, value="new wording", status="filled"),   # reworded, not from note
        }, flags=[])

    monkeypatch.setattr(api, "_analyse", analyse)
    r = client.post("/api/voice/note", data={"visit": "v1"}, files={"audio": ("n.webm", b"abc", "audio/webm")})
    assert r.status_code == 200
    labels = [i["label"] for i in r.json()["items"]]
    assert labels == [item.title] and r.json()["items"][0]["evidenceSummary"].startswith("Voice note")


def test_voice_note_rejects_empty_and_unknown_visit(client):
    assert client.post("/api/voice/note", data={"visit": "v1"}, files={"audio": ("n.webm", b"", "audio/webm")}).status_code == 400
    assert client.post("/api/voice/note", data={"visit": "nope"}, files={"audio": ("n.webm", b"x", "audio/webm")}).status_code == 404


def test_typed_note_same_path_with_typed_label(client, monkeypatch):
    from copilot.schema import Evidence, ItemResult
    item = next(iter(api.BY_ID.values()))

    def analyse(visit, notes):
        if not notes:
            return api.ChecklistOutput(items={}, flags=[])
        return api.ChecklistOutput(items={item.id: ItemResult(item_id=item.id, value="No", status="filled", evidence=[
            Evidence(type="voice_note", quote="no competing offer")])}, flags=[])

    monkeypatch.setattr(api, "_analyse", analyse)
    r = client.post("/api/voice/text", json={"visit": "v1", "text": "  There is   no competing offer.  "})
    assert r.status_code == 200
    body = r.json()
    assert body["text"] == "There is no competing offer."
    assert body["items"][0]["evidenceSummary"].startswith("Typed note")


def test_typed_note_rejects_empty_long_and_unknown_visit(client):
    assert client.post("/api/voice/text", json={"visit": "v1", "text": "   "}).status_code == 400
    assert client.post("/api/voice/text", json={"visit": "v1", "text": "x" * 2001}).status_code == 413
    assert client.post("/api/voice/text", json={"visit": "nope", "text": "hi"}).status_code == 404
