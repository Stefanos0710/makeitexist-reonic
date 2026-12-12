import json
import sys
from pathlib import Path

import pytest
from jsonschema import Draft202012Validator

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

# Real contract schema; only the ItemAnswer sub-schema is validated.
_FULL = json.loads((ROOT / "schema" / "visit-result.schema.json").read_text("utf-8"))
SCHEMA = {"$schema": _FULL.get("$schema"), "$ref": "#/$defs/ItemAnswer", "$defs": _FULL["$defs"]}
validator = Draft202012Validator(SCHEMA)

DEMO = ["Marienplatz 8, 80331 München", "Prinzregentenstraße 60, 81675 München", "Werner-Heisenberg-Allee 25, 80939 München"]


@pytest.fixture(autouse=True)
def env(monkeypatch):
    """Default: mock mode, no keys. Tests override as needed."""
    monkeypatch.setenv("MAPS_MOCK", "1")
    monkeypatch.setenv("MODULE_TIMEOUT_S", "8")
    # tests run against an empty checklist_map (prefix ids, no partIds); tests set their own map when needed.
    from maps_agent import contract
    monkeypatch.setattr(contract, "_map", lambda: {})
    for k in ("GOOGLE_MAPS_API_KEY", "OPENAI_API_KEY", "OPENAI_MODEL", "MAPS_VISION_MODEL", "MASTR_API_KEY"):
        monkeypatch.delenv(k, raising=False)


def assert_valid(items):
    for i in items:
        errs = [e.message for e in validator.iter_errors(i)]
        assert not errs, f"{i['item_id']}: {errs}"
    ids = [i["item_id"] for i in items]
    assert len(ids) == len(set(ids)), f"doppelte item_ids: {ids}"


def by_id(items, short):
    return next(i for i in items if i["item_id"] == short)
