from __future__ import annotations

from dataclasses import dataclass, field
from pathlib import Path

from copilot.checklist import FlatItem
from copilot.schema import Flag, ItemResult, PhotoLabel


@dataclass
class VisitContext:
    """Everything known about one site visit. Passed to every agent."""
    checklist_items: list[FlatItem]
    photos: list[Path] = field(default_factory=list)
    transcript: dict | None = None          # Reonic format: {meetingName, segments:[{timeSeconds,speaker,text}]}
    voice_notes: list[str] = field(default_factory=list)
    address: str | None = None
    photo_labels: list[PhotoLabel] = field(default_factory=list)  # filled by photo_sorter, read by others
    user_overrides: dict[str, ItemResult] = field(default_factory=dict)
    site_dossier: dict | None = None
    evidence_first: bool = False
    customer_answers: list[ItemResult] = field(default_factory=list)


@dataclass
class AgentOutput:
    items: list[ItemResult] = field(default_factory=list)
    flags: list[Flag] = field(default_factory=list)
