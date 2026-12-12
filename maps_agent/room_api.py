"""POST /maps/room: photos (data URLs) of one room, or a floor plan -> the room model for the 3D room view.
POST /maps/facade-photo: the installer's own photo of the front of the house -> the facade look for the 3D house model (no Street View, no licence question).
Included by main.py and the copilot API."""
import asyncio
import base64
import re
from typing import Literal

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

from . import facade, room
from .contract import NoData

router = APIRouter()
MAX_BYTES = 8_000_000


class PhotoRequest(BaseModel):
    images: list[str] = Field(min_length=1, max_length=3)


class RoomRequest(BaseModel):
    images: list[str] = Field(min_length=1, max_length=room.MAX_IMAGES)   # "data:image/jpeg;base64,..." (the page shrinks them to <= 1280 px)
    kind: Literal["room", "plan"] = "room"


def decode(urls):
    """Trust boundary for uploads: only JPEG / PNG data URLs, checked by their magic bytes, bounded in size."""
    out = []
    for u in urls:
        m = re.match(r"^data:image/(?:jpeg|png);base64,(.+)$", u, re.S)
        b = base64.b64decode(m.group(1)) if m else b""
        if not b or len(b) > MAX_BYTES or not (b[:3] == b"\xff\xd8\xff" or b[:4] == b"\x89PNG"):
            raise NoData("Send JPEG or PNG images of at most 8 MB each")
        out.append(b)
    return out


@router.post("/maps/facade-photo")
async def maps_facade_photo(req: PhotoRequest):
    import httpx
    try:
        async with httpx.AsyncClient(timeout=120) as c:
            res = await asyncio.wait_for(facade.analyse(c, decode(req.images)), room.TIMEOUT_S)
        return {"source": "site_photo", "camera": None, "pano": None, **res, "license": "Facade look: estimated by an OpenAI vision model from the supplied photo, suggestion only"}
    except NoData as e:
        raise HTTPException(422, str(e))
    except asyncio.TimeoutError:
        raise HTTPException(504, f"Facade analysis timed out after {room.TIMEOUT_S} s")
    except Exception as e:  # noqa: BLE001
        raise HTTPException(502, f"Facade analysis failed: {type(e).__name__}: {str(e)[:160]}")


@router.post("/maps/room")
async def maps_room(req: RoomRequest):
    try:
        return await room.run(decode(req.images), req.kind == "plan")
    except NoData as e:
        raise HTTPException(422, str(e))
    except Exception as e:  # noqa: BLE001 - upstream failure: say so, never leak more than the message
        raise HTTPException(502, f"Room analysis failed: {type(e).__name__}: {str(e)[:160]}")
