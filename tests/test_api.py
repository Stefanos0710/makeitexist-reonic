"""Project Store API (copilot/api/app.py): the storyboard's electrical beats 4 + 5 end to end, offline."""
import json

from fastapi.testclient import TestClient

from copilot.api.app import app

c = TestClient(app)
GLARE, SHARP, OLD_CABINET = "img_dojgfxdojgfxdojg.jpg", "img_r6syotr6syotr6sy.jpg", "img_hsizg1hsizg1hsiz.jpg"


def _ingest(pid, *photos, replaces=""):
    r = c.post(f"/api/projects/{pid}/ingest", data={"demo_photos": json.dumps(list(photos)), "replaces": replaces})
    assert r.status_code == 200, r.text
    return r.json()


def _items(state, title):
    return [i for i in state["checklist"]["items"] if i["title"] == title]


def test_retake_then_outdated_cabinet_then_finish_gate():
    pid = c.post("/api/projects", json={"name": "Family Weber", "mode": "offline"}).json()["id"]

    r = _ingest(pid, GLARE)                                           # beat 4: glare -> retake toast
    d = r["batch_delta"]
    assert d["toast_kind"] == "retake" and d["rejected_photos"][0]["file"] == GLARE
    assert all(i["status"] == "needs_human" for i in _items(r, "Meter number"))

    r = _ingest(pid, SHARP, replaces=GLARE)                           # retake replaces the blurry photo
    assert r["photos"] == [SHARP] and r["batch_delta"]["toast_kind"] == "review"
    assert not any(f["code"] == "retake_photo" for f in r["checklist"]["flags"])

    mn = _items(r, "Meter number")[0]                                 # beat 4b: human types the number
    s = c.post(f"/api/projects/{pid}/items/review", json={"action": "override", "item_id": mn["id"],
                                                          "value": "1EMH00483128"}).json()
    assert {(i["value"], i["review_state"]) for i in _items(s, "Meter number")} == {("1EMH00483128", "corrected_by_user")}

    r = _ingest(pid, OLD_CABINET)                                     # beat 5: outdated cabinet callout
    d = r["batch_delta"]
    assert d["toast_kind"] == "alert"
    f = next(f for f in d["new_flags"] if f["code"] == "outdated_cabinet")
    assert f["explanation"] and f["append_note"]["item_title"] == "More information about the building"
    assert _items(r, "Meter number")[0]["value"] == "1EMH00483128"   # a new batch never overwrites the human

    c.post(f"/api/projects/{pid}/items/review", json={"action": "append_note", "note_item_id": f["append_note"]["item_id"],
                                                      "note_text": f["append_note"]["text"]})
    c.post(f"/api/projects/{pid}/items/review", json={"action": "acknowledge_flag", "flag_key": f["key"]})
    rep = _items(r, "Meter cabinet replacement")[0]
    s = c.post(f"/api/projects/{pid}/items/review", json={"action": "confirm", "item_id": rep["id"]}).json()
    rep = _items(s, "Meter cabinet replacement")[0]
    assert rep["value"] == "Yes" and rep["review_state"] == "confirmed_by_user" and OLD_CABINET in rep["acknowledged_evidence_refs"]
    assert "outdated" in _items(s, "More information about the building")[0]["value"]
    assert next(x for x in s["checklist"]["flags"] if x["code"] == "outdated_cabinet")["acknowledged"]

    fin = c.post(f"/api/projects/{pid}/finish").json()
    assert fin["finished"] is False and fin["blocking_sections"]          # heat pump etc. still missing
    reasons = " ".join(r for b in fin["blocking_sections"] for r in b["reasons"])
    assert "outdated" not in reasons                                       # acknowledged flag no longer blocks
    m = c.get(f"/api/projects/{pid}/export").json()["metrics"]
    assert m["human_verified_pct"] > 0


def test_bad_photo_names_are_refused():
    pid = c.post("/api/projects", json={"mode": "offline"}).json()["id"]
    assert c.post(f"/api/projects/{pid}/ingest", data={"demo_photos": json.dumps(["../.env"])}).status_code == 400
    assert c.get("/api/photos/..%2F.env").status_code in (400, 404)


def test_bulk_upload_of_demo_photos_keeps_their_labels():
    """Beat 6 offline: photos picked from data/images in the file picker are recognised by name + bytes."""
    pid = c.post("/api/projects", json={"name": "Bulk", "mode": "offline"}).json()["id"]
    names = ["img_lzqddulzqddulzqd.jpg", "img_jqbxgmjqbxgmjqbx.jpg", "img_5cq8xi5cq8xi5cq8.jpg"]
    files = [("files", (n, open(f"data/images/{n}", "rb").read(), "image/jpeg")) for n in names]
    r = c.post(f"/api/projects/{pid}/ingest", files=files)
    assert r.status_code == 200, r.text
    d = r.json()["batch_delta"]
    assert d["source"] == "photos_bulk" and d["photos"] == names and d["affected_item_ids"]
    assert any(i["value"] for i in _items(r.json(), "How is hot water supplied?"))


def test_unified_address_roof3d_and_mia_flow(monkeypatch):
    """End-to-end check for Maps address pin, Roof 3D insights, voice notes, Mia Q/A, and project list."""
    pid = c.post("/api/projects", json={"name": "Unified Demo", "mode": "offline"}).json()["id"]
    assert any(p["id"] == pid for p in c.get("/api/projects").json())

    # 1. Address pin triggers Maps/site_geo agent + dossier summary
    from maps_agent import dossier

    original = dossier.build_dossier
    calls = []

    async def count_fetch(address):
        calls.append(address)
        return await original(address)

    monkeypatch.setattr(dossier, "build_dossier", count_fetch)
    addr = c.post(f"/api/projects/{pid}/address", json={"address": "Prinzregentenstraße 60, 81675 München"})
    assert addr.status_code == 200, addr.text
    aj = addr.json()
    assert aj["batch_delta"]["source"] == "address"
    assert aj["batch_delta"]["affected_item_ids"]
    assert aj["site_dossier"]["roof_form"] == "Hip roof"
    assert c.get(f"/api/projects/{pid}/dossier").status_code == 200
    assert c.get(f"/api/projects/{pid}/view3d?mode=model").status_code == 200
    assert calls == ["Prinzregentenstraße 60, 81675 München"]
    # No "Missing photo:" medium noise before photos are taken
    assert not any("Missing photo:" in f["text"] for f in aj["checklist"]["flags"])
    # Overriding listed_building to "No" automatically resolves the listed_building alert
    listed_item = _items(aj, "Is the building listed (heritage protection)?")[0]
    listed_after = c.post(
        f"/api/projects/{pid}/items/review",
        json={"action": "override", "item_id": listed_item["id"], "value": "No"},
    ).json()
    assert all(
        f["acknowledged"] for f in listed_after["checklist"]["flags"] if f["code"] == "listed_building"
    )

    # 2. Roof close-up photo populates both Tile type and Roof 3D sub-insights
    r = _ingest(pid, "img_n3dyrxn3dyrxn3dy.jpg")
    ri = r["roof_insights"]
    assert ri["tile_value"] == "Beaver tail"
    assert ri["mossiness"]["value"] in ("Clean", "Light moss", "Heavy moss")
    assert ri["roof_condition"]["value"] in ("Excellent", "Good", "Mediocre", "Poor")

    # Confirming mossiness updates review_state cleanly, and dismissing clears AI result completely
    rr = c.post(f"/api/projects/{pid}/roof/review", json={"field": "mossiness", "action": "confirm"}).json()
    assert rr["roof_insights"]["mossiness"]["review_state"] == "confirmed_by_user"
    rd = c.post(f"/api/projects/{pid}/roof/review", json={"field": "mossiness", "action": "dismiss"}).json()
    assert rd["roof_insights"]["mossiness"]["value"] is None and rd["roof_insights"]["mossiness"]["review_state"] is None

    tile_id = r["roof_insights"]["tile_item_id"]
    td = c.post(f"/api/projects/{pid}/items/review", json={"action": "dismiss", "item_id": tile_id}).json()
    tile_after = next(i for i in td["checklist"]["items"] if i["id"] == tile_id)
    assert tile_after["value"] is None and tile_after["status"] == "missing" and tile_after["confidence"] == 0.0

    # 3. Voice note & Mia flow work seamlessly in offline mode too
    mia = c.get(f"/api/projects/{pid}/mia")
    assert mia.status_code == 200 and mia.json()["questions"]
    ans = c.post(
        f"/api/projects/{pid}/mia/answer",
        json={"question": mia.json()["questions"][0], "answer": "Owner-occupied"},
    )
    assert ans.status_code == 200 and ans.json()["voice_notes"]

    # 4. Maps 3D viewer assets are reachable
    assert c.get("/viewer3d.js").status_code == 200
    assert c.get("/maps-viewer").status_code == 200


def test_generated_test_photos_work_offline():
    """eval/synthetic photos: in the demo tray (marked generated) and labelled offline (beat 4b meter number)."""
    photos = c.get("/api/demo-photos").json()
    syn = [p for p in photos if p["generated"]]
    assert syn and all(p["file"].startswith("syn_") for p in syn)
    pid = c.post("/api/projects", json={"name": "Test", "mode": "offline"}).json()["id"]
    r = _ingest(pid, "syn_meter_digital_readable.jpg")
    assert {i["value"] for i in _items(r, "Meter number")} == {"1EMH0012345678"}
