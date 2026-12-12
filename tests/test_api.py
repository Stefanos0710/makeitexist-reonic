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
    summary = next(p for p in c.get("/api/projects").json() if p["id"] == pid)
    assert summary["verified"] == 0
    assert summary["review"] > summary["filled"] + summary["conflicts"]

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
    # Correcting an answer leaves any independent safety alert open.
    listed_item = _items(aj, "Is the building listed (heritage protection)?")[0]
    listed_after = c.post(
        f"/api/projects/{pid}/items/review",
        json={"action": "override", "item_id": listed_item["id"], "value": "No"},
    ).json()
    assert all(
        not f["acknowledged"] for f in listed_after["checklist"]["flags"] if f["code"] == "listed_building"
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

    # 3. Voice note, Lena session & pull work seamlessly in offline mode too (without overwriting human answers)
    sess = c.get(f"/api/projects/{pid}/lena/session")
    assert sess.status_code == 200 and sess.json()["open_items"]
    own_item = next(i for i in sess.json()["open_items"] if i["title"] == "Ownership")
    pulled = c.post(
        f"/api/projects/{pid}/lena/pull",
        json={"answers": [{"item_id": own_item["id"], "question": "Ownership?", "answer": "Owner and primary residence"}]},
    )
    assert pulled.status_code == 200
    pj = pulled.json()
    assert pj["batch_delta"]["toast_title"].startswith("Lena")
    own_after = _items(pj, "Ownership")[0]
    assert own_after["value"] == "Owner and primary residence"
    assert own_after["review_state"] == "ai_estimate" and own_after["source_agent"] == "lena"
    assert own_after["added_by_lena"] and own_after["id"] in pj["lena_pending"]

    # 4. Maps 3D viewer assets are reachable
    assert c.get("/viewer3d.js").status_code == 200
    assert c.get("/maps-viewer").status_code == 200


def test_roof_insights_use_each_fields_best_usable_photo(monkeypatch, tmp_path):
    from PIL import Image

    import copilot.api.app as api
    from copilot.agents.roof import vision
    from copilot.agents.roof.schema import RoofObservation

    closeup, overview, blurry = "closeup.jpg", "panels.jpg", "blurry.jpg"
    observations = {
        closeup: RoofObservation(
            file=closeup, photo_type="roof_tile", confidence=0.95, quality_issues=["reflection"],
            tile_type="Pantile", tile_confidence=0.90, mossiness="Heavy moss", mossiness_confidence=0.88,
            roof_condition="Mediocre", condition_confidence=0.60, description="Moss visible along tile edges",
        ),
        overview: RoofObservation(
            file=overview, photo_type="existing_pv", roof_condition="Good", condition_confidence=0.86,
            description="Intact tiles around the panels",
        ),
        blurry: RoofObservation(
            file=blurry, photo_type="roof_tile", quality_issues=["blur"],
            mossiness="Clean", mossiness_confidence=0.99, roof_condition="Poor", condition_confidence=0.99,
        ),
    }
    for name in observations:
        Image.new("RGB", (32, 32)).save(tmp_path / name)
    monkeypatch.setattr(api, "IMAGES", tmp_path)
    monkeypatch.setattr(vision, "load_golden", lambda: observations)
    pid = c.post("/api/projects", json={"mode": "offline"}).json()["id"]

    state = _ingest(pid, closeup)
    insights = state["roof_insights"]
    assert insights["mossiness"]["value"] == "Heavy moss"
    assert insights["mossiness"]["review_state"] == "ai_estimate"
    assert insights["roof_condition"]["value"] is None
    assert insights["roof_condition"]["review_state"] == "needs_human"
    assert "Mediocre" in insights["roof_condition"]["reason"]
    assert state["batch_delta"]["review_roof"]

    state = _ingest(pid, overview)
    insights = state["roof_insights"]
    assert insights["mossiness"]["value"] == "Heavy moss"
    assert insights["roof_condition"] == {
        "value": "Good", "review_state": "ai_estimate", "confidence": 0.86,
        "reason": "Intact tiles around the panels",
        "evidence": [api.Evidence(type="photo", file=overview, source_agent="roof").model_dump()],
    }
    assert [batch["batch_id"] for batch in state["review_batches"] if batch["review_roof"]] == [
        state["batch_delta"]["batch_id"]
    ]

    after_blur = _ingest(pid, blurry)
    assert after_blur["batch_delta"]["toast_kind"] == "retake"
    assert after_blur["roof_insights"]["mossiness"] == insights["mossiness"]
    assert after_blur["roof_insights"]["roof_condition"] == insights["roof_condition"]


def test_generated_test_photos_work_offline():
    """eval/synthetic photos: in the demo tray (marked generated) and labelled offline (beat 4b meter number)."""
    photos = c.get("/api/demo-photos").json()
    syn = [p for p in photos if p["generated"]]
    assert syn and all(p["file"].startswith("syn_") for p in syn)
    pid = c.post("/api/projects", json={"name": "Test", "mode": "offline"}).json()["id"]
    r = _ingest(pid, "syn_meter_digital_readable.jpg")
    assert {i["value"] for i in _items(r, "Meter number")} == {"1EMH0012345678"}


def test_reopening_keeps_reviews_and_retakes_cannot_confirm_bad_evidence():
    pid = c.post("/api/projects", json={"name": "Review recovery", "mode": "offline"}).json()["id"]
    before = _ingest(pid, GLARE)
    reopened = c.get(f"/api/projects/{pid}").json()
    assert reopened["review_batches"][0]["rejected_photos"][0]["file"] == GLARE
    assert reopened["review_batches"][0]["batch_id"] == before["batch_delta"]["batch_id"]
    photo = _items(reopened, "Photo of meter 1.8.0 (readable meter number and reading)")[0]
    assert photo["status"] == "needs_human"
    assert any(e["file"] == GLARE for e in photo["evidence"])
    assert c.post(f"/api/projects/{pid}/items/review",
                  json={"item_id": photo["id"], "action": "confirm"}).status_code == 422

    sharp = _ingest(pid, SHARP, replaces=GLARE)
    assert all(not batch["rejected_photos"] for batch in sharp["review_batches"])
    repeated = _ingest(pid, GLARE)
    assert GLARE not in repeated["photos"]
    assert repeated["upload"]["rejected"][0]["file"] == GLARE


def test_pv_scope_keeps_roof_photos_as_optional_evidence():
    base = c.post("/api/projects", json={"mode": "offline", "visit_type": "pv"}).json()
    pid = base["id"]
    assert [s["id"] for s in base["sections"]] == ["address", "customer", "roof", "electrical"]
    assert not _items(base, "Scaffolding area")

    roof = _items(base, "Photos of the roof surfaces")[0]
    assert not roof["required"] and not roof["required_parts"]
    part = next(part_id for part_id, label in roof["parts"].items() if label == "Roof surfaces not to cover")
    photo = "img_6rqpx36rqpx36rqp.jpg"
    results = _ingest(pid, photo)
    assert photo in results["photos"]
    assert not any(b.get("part_id") for group in results["finish_readiness"]["blocking_sections"]
                   for b in group["blockers"])
    after = c.post(f"/api/projects/{pid}/photo-assignment",
                   json={"item_id": roof["id"], "part_id": part, "file": photo})
    assert after.status_code == 200, after.text
    assigned = after.json()
    assert _items(assigned, "Photos of the roof surfaces")[0]["value"][part] == [photo]
    assert not any(part == b.get("part_id") for group in assigned["finish_readiness"]["blocking_sections"]
                   for b in group["blockers"])
    pitch = _items(assigned, "Roof pitch")[0]
    evidence = c.post(f"/api/projects/{pid}/photo-assignment", json={"item_id": pitch["id"], "file": photo})
    assert evidence.status_code == 200, evidence.text
    linked = _items(evidence.json(), "Roof pitch")[0]
    assert linked["review_state"] == pitch["review_state"]
    assert photo in {entry["file"] for entry in linked["evidence"]}


def test_upload_valid_photos_alongside_rejected_files_and_transcript(monkeypatch, tmp_path):
    from pathlib import Path
    from copilot.agents.voice import extract

    monkeypatch.setattr(extract, "CACHE", tmp_path)
    pid = c.post("/api/projects", json={"mode": "offline"}).json()["id"]
    photo = "img_lzqddulzqddulzqd.jpg"
    transcript = Path("eval/cases/case_03_hot_water_conflict/transcript.json").read_bytes()
    picked = [
        ("files", ("broken.jpg", b"no pic", "image/jpeg")),
        ("files", ("broken.json", b"{", "application/json")),
        ("files", ("meeting.json", transcript, "application/json")),
        ("files", (photo, Path("data/images", photo).read_bytes(), "image/jpeg")),
    ]
    response = c.post(f"/api/projects/{pid}/ingest", files=picked)
    assert response.status_code == 200
    state = response.json()
    assert state["transcript_label"] == "meeting.json"
    assert state["transcript_notice"]
    assert state["photos"] == [photo]
    assert state["upload"]["accepted"] == [photo, "meeting.json"]
    assert {e["file"] for e in state["upload"]["rejected"]} == {"broken.jpg", "broken.json"}


def test_stale_edit_and_invalid_birth_date_are_refused():
    base = c.post("/api/projects", json={"mode": "offline"}).json()
    pid = base["id"]
    note = _items(base, "Other customer wishes")[0]
    birthday = _items(base, "Customer's date of birth")[0]
    review = f"/api/projects/{pid}/items/review"
    body = {"action": "override", "item_id": note["id"], "expected_version": note["version"]}
    assert c.post(review, json={**body, "value": "newer answer"}).status_code == 200
    assert c.post(review, json={**body, "value": "stale answer"}).status_code == 409
    assert c.post(review, json={"action": "dismiss", "item_id": note["id"]}).status_code == 422
    assert _items(c.get(f"/api/projects/{pid}").json(), note["title"])[0]["value"] == "newer answer"
    for value in ("ASAP", "1990-02-31", "2099-12-01"):
        assert c.post(review, json={"action": "override", "item_id": birthday["id"], "value": value}).status_code == 422
    assert c.post(review, json={"action": "override", "item_id": birthday["id"], "value": "1990-02-28"}).status_code == 200


def test_roof_overview_is_ingested_as_regular_photo_evidence():
    pid = c.post("/api/projects", json={"mode": "offline"}).json()["id"]
    filename = "img_6rqpx36rqpx36rqp.jpg"
    result = _ingest(pid, filename)
    assert result["photos"] == [filename]
    assert result["upload"]["accepted"] == [filename]
    assert any(filename in json.dumps(item["value"]) for item in _items(result, "Photos of the roof surfaces"))
    assert result["site_dossier"] is None


def test_address_lookup_failures_preserve_the_saved_address_and_can_be_retried(monkeypatch):
    from copilot.agents.site_geo import agent as site_geo
    from maps_agent import dossier

    monkeypatch.setattr(site_geo, "_LAST_DOSSIERS", {})
    pid = c.post("/api/projects", json={"mode": "offline"}).json()["id"]
    url = f"/api/projects/{pid}/address"
    saved = "Prinzregentenstraße 60, 81675 München"
    assert c.post(url, json={"address": saved}).status_code == 200

    unknown = c.post(url, json={"address": "zzzz-mobile-invalid 00000"})
    assert unknown.status_code == 422
    assert "Address not found" in unknown.json()["detail"]
    assert c.get(f"/api/projects/{pid}").json()["metadata"]["address"] == saved

    build_dossier = dossier.build_dossier
    attempts = 0

    async def intermittent_lookup(address):
        nonlocal attempts
        attempts += 1
        if attempts == 1:
            return {"geo": None, "geocode_status": "unavailable"}
        return await build_dossier(address)

    monkeypatch.setattr(dossier, "build_dossier", intermittent_lookup)
    replacement = "Werner-Heisenberg-Allee 25, 80939 München"
    unavailable = c.post(url, json={"address": replacement})
    assert unavailable.status_code == 503
    assert c.get(f"/api/projects/{pid}").json()["site_dossier"]["address"] == saved

    retried = c.post(url, json={"address": replacement})
    assert retried.status_code == 200
    assert retried.json()["metadata"]["address"] == replacement
    assert attempts == 2


def test_typed_addresses_can_match_a_fixture_or_be_saved_without_maps():
    pid = c.post("/api/projects", json={"mode": "offline"}).json()["id"]
    url = f"/api/projects/{pid}/address"
    address = "Prinzregentenstraße 60, 81675 München"

    typo = c.post(url, json={"address": "Prinzregentenstrase 60, 81675 Munchen"})
    assert typo.status_code == 422
    assert typo.json()["detail"]["address_suggestion"] == address
    assert c.get(f"/api/projects/{pid}").json()["metadata"]["address"] == ""

    typed = c.post(url, json={"address": "Prinzregentenstrasse 60 81675 Munchen"})
    assert typed.status_code == 200
    assert typed.json()["metadata"]["address"] == address

    different_building = "Prinzregentenstraße 66, 81675 München"
    wrong_number = c.post(url, json={"address": different_building})
    assert wrong_number.status_code == 422
    assert isinstance(wrong_number.json()["detail"], str)
    manual = c.post(url, json={"address": different_building, "manual": True})
    assert manual.status_code == 200
    assert manual.json()["metadata"]["address"] == different_building
    assert manual.json()["site_dossier"]["address"] == different_building
    dossier = c.get(f"/api/projects/{pid}/dossier").json()
    assert dossier["mode"] == "manual"
    assert dossier["items"] == []


def test_create_visit_analyzes_address_and_queues_findings():
    known_ids = {visit["id"] for visit in c.get("/api/projects").json()}
    body = {"name": "Address-first visit", "mode": "offline", "visit_type": "both"}
    address = "Prinzregentenstraße 60, 81675 München"
    typo = c.post("/api/projects", json={**body, "address": "Prinzregentenstrase 60, 81675 Munchen"})
    assert typo.status_code == 422
    assert typo.json()["detail"]["address_suggestion"] == address
    assert {visit["id"] for visit in c.get("/api/projects").json()} == known_ids

    response = c.post("/api/projects", json={**body, "address": address})
    assert response.status_code == 200, response.text
    created = response.json()
    assert created["metadata"]["address"] == address
    assert created["batch_delta"]["source"] == "address"
    assert created["review_batches"] and _items(created, "Roof pitch")[0]["status"] == "filled"
    assert c.get(f"/api/projects/{created['id']}").json()["site_dossier"]["address"] == address

    preview = c.get(f"/api/projects/{created['id']}/view3d?preview=1")
    assert preview.status_code == 200
    assert "showHousePreview" in preview.text and f"/api/projects/{created['id']}/dossier?preview=1" in preview.text
    assert "Drag to rotate" not in preview.text

    manual = c.post("/api/projects", json={**body, "address": "Testweg 123, 81675 München", "manual_address": True})
    assert manual.status_code == 200
    assert manual.json()["site_dossier"]["mode"] == "manual"


def test_house_preview_sends_one_house_and_versions_changed_geometry():
    from copilot.api.app import PROJECTS

    created = c.post("/api/projects", json={"mode": "offline"}).json()
    pid = created["id"]
    project = PROJECTS[pid]
    dossier = f"/api/projects/{pid}/dossier"
    viewer = f"/api/projects/{pid}/view3d?preview=1"
    assert c.get(f"{dossier}?preview=1").json()["sample"] is True   # no model yet: the example house
    raw = {"lod2_3d": {"target_id": "house", "ground_z": 520, "buildings": [{"id": "house"}, {"id": "neighbor"}]},
           "model3d": {"rgb": "large image"}, "facade": {"camera": {"heading": 90}, "answer": {"door": True}}}
    project.site_dossier = {"geo": {"lat": 48, "lng": 11}, "items": [], "raw": raw}
    compact = c.get(f"{dossier}?preview=1").json()
    assert compact["raw"]["lod2_3d"]["buildings"] == [{"id": "house"}]
    assert "sample" not in compact
    assert "model3d" not in compact["raw"]
    assert compact["raw"]["facade"] == raw["facade"]   # the facade read gives the preview its windows and doors
    assert c.get(dossier).json()["raw"] == raw
    assert next(visit for visit in c.get("/api/projects").json() if visit["id"] == pid)["has_house_preview"]
    page = c.get(viewer).text
    project.revision += 1
    assert c.get(viewer).text == page

    project.site_dossier = {**project.site_dossier, "raw": {**raw, "facade": {"camera": {"heading": 180}}}}
    assert c.get(viewer).text != page


def test_partial_map_match_requires_review_before_setting_the_address(monkeypatch):
    from maps_agent import dossier

    pid = c.post("/api/projects", json={"mode": "offline"}).json()["id"]
    suggested = "Marienplatz 8, 80331 München"

    async def partial_lookup(address):
        return {
            "geo": {"formatted": suggested},
            "raw": {"geocode": {"partial_match": True, "address_components": [{"types": ["street_number"]}]}},
        }

    monkeypatch.setattr(dossier, "build_dossier", partial_lookup)
    response = c.post(f"/api/projects/{pid}/address", json={"address": "Marienplaz 8 München"})
    assert response.status_code == 422
    assert response.json()["detail"]["address_suggestion"] == suggested
    assert c.get(f"/api/projects/{pid}").json()["metadata"]["address"] == ""
