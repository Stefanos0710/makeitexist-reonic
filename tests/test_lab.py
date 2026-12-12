"""Agent Lab smoke test: the page loads and an offline run returns every pipeline step."""
from fastapi.testclient import TestClient

from copilot.lab.app import app

c = TestClient(app)


def test_offline_run_shows_every_step():
    assert "Agent Lab" in c.get("/").text
    case = next(x for x in c.get("/api/cases").json() if x["name"].startswith("case_02"))
    d = c.post("/api/run", json={"photos": case["photos"], "mode": "offline"}).json()
    assert d["sorter"] and d["vision"] and d["facts"]["outdated"] is True and d["rules"]
    assert any(f["code"] == "outdated_cabinet" and f["explanation"] and f["append_note"] for f in d["flags"])
    assert any(i["mine"] and i["review_state"] == "ai_estimate" for i in d["items"])


def test_bad_names_are_refused():
    assert c.get("/img/..%2F.env").status_code in (400, 404)
    assert c.post("/api/run", json={"photos": ["../.env"], "mode": "offline"}).status_code == 400
