"""Maps-Agent. Start: uvicorn main:app --reload  ->  http://127.0.0.1:8000"""
import json
from pathlib import Path

from fastapi import FastAPI
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field

from maps_agent.contract import ROOT, fid
from maps_agent.dossier import build_dossier
from maps_agent.room_api import router as room_router

app = FastAPI(title="Maps-Agent (Pre-Visit-Dossier)")
app.include_router(room_router)

# The checklist items the Maps agent pre-fills (order = display order)
ITEM_ORDER = ("95a7efc3", "c492d8da", "a2aa5384", "bd6aa2b7", "f2e029d6", "e38f2040", "faf31360",
              "1aa2942f", "6c27d96c", "0c08e347", "b4da743f", "9e18fc3f", "d9a11fbf", "1de0a7b5",
              "aaa8f15f", "b3d365c5", "ba7ef50f", "f730f804", "4a8e978c")


def _titles():
    p = Path(ROOT / "checklist_map.json")
    t = {k: v["title"] for k, v in json.loads(p.read_text("utf-8")).get("all_parts", {}).items()} if p.exists() else {}
    return {"c492d8da": "More information about the building", "ba7ef50f": "More information about the outdoor area",
            "f730f804": "Details of the existing system (kWp, inverter type, year installed)", **t}  # free-text items have no title in the map


class DossierRequest(BaseModel):
    address: str = Field(min_length=3, max_length=200)


@app.get("/")
def index():
    return FileResponse(ROOT / "web" / "index.html")


@app.get("/viewer3d.js")
def viewer3d():
    return FileResponse(ROOT / "web" / "viewer3d.js", media_type="text/javascript")


@app.post("/maps/dossier")
async def dossier(req: DossierRequest):
    d = await build_dossier(req.address.strip())
    titles, order = _titles(), {fid(k): n for n, k in enumerate(ITEM_ORDER)}
    for i in d["items"]:  # display title only in the API response, not in the contract
        i["title"] = titles.get(i["item_id"][:8], i["item_id"])
    d["items"] = sorted((i for i in d["items"] if i["item_id"] in order), key=lambda i: order[i["item_id"]])
    return d
