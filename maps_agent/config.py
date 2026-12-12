"""Environment variables. Keys live only in .env or the environment (template: .env.example)."""
import os
from pathlib import Path

from dotenv import load_dotenv

from .contract import ROOT, NoData

load_dotenv(ROOT / ".env")


def mock():
    return os.getenv("MAPS_MOCK", "0") == "1"


def cache_enabled():
    return os.getenv("COPILOT_CACHE") == "1"


def timeout():
    return float(os.getenv("MODULE_TIMEOUT_S", "8"))


def buildings_dir():
    return Path(os.getenv("BUILDINGS_DIR") or ROOT / "data" / "buildings")


def grid_item_ids():
    return tuple(x.strip() for x in os.getenv("GRID_OPERATOR_ITEM_IDS", "").split(",") if x.strip())


def require_key(name):
    v = os.getenv(name, "").strip()
    if not v or v.startswith("YOUR_"):
        raise NoData(f"{name} is missing (.env only has the placeholder)")
    return v


def openai_model():
    """Aerial-image model: MAPS_VISION_MODEL (benchmarked, see README), else OPENAI_MODEL."""
    return os.getenv("MAPS_VISION_MODEL", "").strip() or require_key("OPENAI_MODEL")


def timeout_for(module):
    """MODULE_TIMEOUT_S, when set, applies to every module. Otherwise slow modules get more than the 8 s default: vision fetches an image and
    asks a model twice, the Bavarian WMS servers (heritage, priors) are sometimes slow."""
    if "MODULE_TIMEOUT_S" in os.environ:
        return timeout()
    return {"vision": 30.0, "heritage": 15.0, "priors": 15.0, "geocode": 15.0, "solar": 15.0, "model3d": 30.0,
            "parcel": 15.0, "buildings": 60.0, "facade": 90.0}.get(module, timeout())


def lod3d_dir():
    return Path(os.getenv("LOD3D_DIR") or ROOT / "data" / "lod2_3d")
