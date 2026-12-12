import type { SectionId } from "./api/copilotApi";

export const sectionSummaries: Record<SectionId, string> = {
  address: "Property and map details",
  customer: "Goals, timing and preferences",
  roof: "Roof faces, materials and condition",
  electrical: "Cabinet, meters and registration",
  heating: "Current equipment and hot water",
  placement: "Unit locations and installation route",
};

interface FieldPresentation {
  label: string;
  hint?: string;
}

// Display copy. The checklist and evidence routing keep the source field titles.
const FIELD_COPY: Record<string, FieldPresentation> = {
  "Desired system size in kWp": { label: "Desired PV size", hint: "Customer’s target in kWp" },
  "Does the customer want smart energy management?": { label: "Smart energy management", hint: "Ask whether the customer wants it" },
  "When should the project be carried out?": { label: "Installation timeline", hint: "Customer’s preferred date range" },
  "Competing offer received?": { label: "Competing offer", hint: "Has the customer received another quote?" },
  "Is the building listed (heritage protection)?": { label: "Heritage protection", hint: "Check whether the building is listed" },
  "More information about the building": { label: "Building notes" },
  "Photos of the roof surfaces": { label: "Roof photos", hint: "Document faces to use or avoid" },
  "Photo of a roof tile": { label: "Tile close-up", hint: "Show the tile shape and surface" },
  "Existing PV system (incl. balcony solar)": { label: "Existing PV", hint: "Include balcony solar" },
  "Details of the existing system (kWp, inverter type, year installed)": { label: "Existing PV details", hint: "System size, inverter and installation year" },
  "Photos of the meter cabinet": { label: "Meter cabinet photo", hint: "Show the whole cabinet" },
  "Photo of meter 1.8.0 (readable meter number and reading)": { label: "Meter photo · 1.8.0", hint: "Import reading and meter number" },
  "Photo of meter 2.8.0 (readable meter number and reading)": { label: "Meter photo · 2.8.0", hint: "Feed-in reading and meter number" },
  "Photo of the service connection box": { label: "Service connection photo", hint: "Photograph the box with its cover closed" },
  "Photo or file of the power of attorney": { label: "Power of attorney", hint: "Grid registration document" },
  "If meters are merged: both meter numbers": { label: "Meter numbers for merge", hint: "Record both meter numbers" },
  "Option for reduced grid fees (§ 14a EnWG)": { label: "Reduced grid fees", hint: "§ 14a EnWG option" },
  "Connection to the control box": { label: "Control box connection" },
  "How is hot water supplied?": { label: "Hot water supply", hint: "Storage tank or instantaneous heater" },
  "Is there a solar thermal system?": { label: "Solar thermal system", hint: "Check for hot-water collectors" },
  "Photos of the solar thermal system": { label: "Solar thermal photos", hint: "Show the collectors from outside" },
  "More information about the hot water": { label: "Hot water notes" },
  "Photos of the current heating system": { label: "Heating system photos", hint: "System overview and a readable nameplate" },
  "What are the dimensions of the narrowest and lowest passage on the way to the room where the new heat pump's indoor unit will stand?": {
    label: "Access dimensions",
    hint: "Measure the narrowest width and lowest height along the route",
  },
  "Location of the new heat pump's indoor unit": { label: "Indoor unit location", hint: "Show the space for the new unit" },
  "Heat pump location outdoors": { label: "Outdoor unit location", hint: "Include the immediate surroundings" },
  "How far is the heat pump's location from neighbouring buildings?": { label: "Distance to neighbours", hint: "Measure from the proposed outdoor unit location" },
  "More information about the outdoor area": { label: "Outdoor placement notes" },
};

export function fieldPresentation(title: string): FieldPresentation {
  return FIELD_COPY[title] ?? { label: title };
}

export function photoPartLabel(title: string) {
  if (title === "Nameplate of the current heating system") return "Nameplate";
  if (title === "Current heating system") return "System overview";
  if (title === "Roof surfaces to cover") return "Faces to use";
  if (title === "Roof surfaces not to cover") return "Faces to avoid";
  return title;
}
