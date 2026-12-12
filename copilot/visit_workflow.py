"""Section ownership for the guided project workflow."""
from typing import Literal

from copilot.checklist import FlatItem

VisitType = Literal["pv", "heat_pump", "both"]

SECTIONS = {
    "address": "Address",
    "customer": "Customer Requirements",
    "roof": "Roof & Existing Solar",
    "electrical": "Electrical & Grid",
    "heating": "Existing Heating & Hot Water",
    "placement": "Heat Pump Placement",
}

ADDRESS_ITEMS = {"Ownership", "Property type", "Is the building listed (heritage protection)?",
                 "More information about the building"}
ROOF_ITEMS = {"Existing PV system (incl. balcony solar)", "Details of the existing system (kWp, inverter type, year installed)"}
REMOVED_ITEMS = {"Can scaffolding be put up?", "Scaffolding area"}
AUTOMATIC_CHECK_ITEMS = {"Photo quality check"}


def section_for(item: FlatItem) -> str:
    if item.title in ADDRESS_ITEMS:
        return "address"
    if item.title in ROOF_ITEMS or item.segment == "PV: Roof planning":
        return "roof"
    if item.segment == "PV: Basic customer information":
        return "customer"
    if item.block == "Heat pump":
        if item.segment == "HP: Basic planning information" or item.title == "Photos of the current heating system":
            return "heating"
        return "placement"
    return "electrical"


def sections_for(visit_type: VisitType) -> dict[str, str]:
    return {key: title for key, title in SECTIONS.items()
            if (visit_type != "pv" or key not in {"heating", "placement"})
            and (visit_type != "heat_pump" or key != "roof")}


def checklist_for(items: list[FlatItem], visit_type: VisitType) -> list[FlatItem]:
    sections = sections_for(visit_type)
    return [
        item for item in items
        if item.title not in REMOVED_ITEMS
        and section_for(item) in sections
        and (visit_type != "pv" or not (
            item.block == "Step 1 - Grid operator registration" and item.segment == "Heat pump"
        ))
        and (visit_type != "heat_pump" or item.title not in {
            "Desired system size in kWp", "Does the customer want smart energy management?",
        })
        and (visit_type != "heat_pump" or not (
            item.block == "Step 1 - Grid operator registration" and item.segment == "PV system"
            and section_for(item) != "address" and item.title != "Photo of the service connection box"
        ))
    ]
