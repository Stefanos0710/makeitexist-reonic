"""Bundled photo fixtures for repeatable product demos."""

from pathlib import Path

from copilot.agents.photo_sorter.schema import PhotoSort
from copilot.agents.roof.schema import RoofObservation

PUBLIC_DEMO_DIR = Path(__file__).resolve().parents[1] / "fixtures" / "demo_photos"
BEAVER_TAIL_DEMO = PUBLIC_DEMO_DIR / "demo_beaver_tail_light_moss.jpg"
BEAVER_TAIL_DESCRIPTION = "Beaver-tail tiles · light moss"
BEAVER_TAIL_CATEGORY = "roof_tile"


def _is_beaver_tail_demo(path: Path) -> bool:
    return path.name == BEAVER_TAIL_DEMO.name and path.resolve() == BEAVER_TAIL_DEMO


def beaver_tail_sort(path: Path) -> PhotoSort | None:
    if _is_beaver_tail_demo(path):
        return PhotoSort(
            file=path.name,
            category=BEAVER_TAIL_CATEGORY,
            description=BEAVER_TAIL_DESCRIPTION,
            confidence=0.95,
        )
    return None


def beaver_tail_observation(path: Path) -> RoofObservation | None:
    if _is_beaver_tail_demo(path):
        return RoofObservation(
            file=path.name,
            photo_type=BEAVER_TAIL_CATEGORY,
            tile_type="Beaver tail",
            tile_confidence=0.95,
            top_tile_candidates=["Beaver tail"],
            mossiness="Light moss",
            mossiness_confidence=0.90,
            roof_condition="Good",
            condition_confidence=0.85,
            description="Rounded beaver-tail tiles with light moss in the seams and no visible broken tiles.",
            confidence=0.95,
        )
    return None
