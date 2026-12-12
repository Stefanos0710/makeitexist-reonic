import { isHumanVerified, type ApiItem, type ProjectState, type SectionId } from "./api/copilotApi";

export const sectionPrompts: Record<SectionId, string> = {
  address: "Confirm the property address, then review what Maps found.",
  customer: "Ask what the customer wants to install and when.",
  roof: "Photograph the roof faces and a clear tile from a safe vantage point.",
  electrical: "Find the meter cabinet and capture the cabinet and readable meter details.",
  heating: "Find the current heater and photograph the system and nameplate.",
  placement: "Document the proposed indoor and outdoor locations and the route between them.",
};

export const roofFields = ["mossiness", "roof_condition"] as const;
export type RoofField = typeof roofFields[number];
export const roofFieldNames: Record<RoofField, string> = { mossiness: "Mossiness", roof_condition: "Roof condition" };
export const roofFieldOptions: Record<RoofField, string[]> = {
  mossiness: ["Clean", "Light moss", "Heavy moss"],
  roof_condition: ["Excellent", "Good", "Mediocre", "Poor"],
};

export function fileParts(item: ApiItem) {
  return typeof item.value === "object" && item.value && !Array.isArray(item.value) ? item.value : {};
}

export function completeItem(item: ApiItem) {
  if (item.type === "Image" && item.status === "missing" && item.required_parts.length === 0 && item.required) return true;
  return item.status === "filled" && isHumanVerified(item)
    && item.required_parts.every((part) => Boolean(fileParts(item)[part]?.length));
}

function itemPriority(item: ApiItem) {
  return Number(item.status === "conflict") * 8 + Number(item.added_by_lena) * 4
    + Number(item.status !== "missing") * 2 + Number(item.required);
}

export function visitSections(project: ProjectState) {
  return project.sections.map((section) => {
    const byTitle = new Map<string, ApiItem>();
    for (const item of project.checklist.items) {
      if (item.section !== section.id) continue;
      const previous = byTitle.get(item.title);
      if (!previous || itemPriority(item) > itemPriority(previous)) byTitle.set(item.title, item);
    }
    const items = [...byTitle.values()].sort((a, b) => Number(completeItem(a)) - Number(completeItem(b)));
    const sectionFlags = project.checklist.flags.filter((flag) => flag.section === section.id);
    const flags = sectionFlags.filter((flag) => !flag.acknowledged);
    const relevant = items.filter((item) => item.required || item.status !== "missing" || project.follow_ups.includes(item.id));
    const observations = section.id === "roof"
      ? roofFields.filter((field) => project.roof_insights[field].review_state) : [];
    const critical = sectionFlags.filter((flag) => flag.level === "high");
    const done = relevant.filter(completeItem).length
      + observations.filter((field) => ["confirmed_by_user", "corrected_by_user"].includes(project.roof_insights[field].review_state ?? "")).length
      + critical.filter((flag) => flag.acknowledged).length
      + Number(section.id === "address" && Boolean(project.metadata.address));
    const total = relevant.length + observations.length + critical.length + Number(section.id === "address");
    const pending = [
      ...(section.id === "address" && !project.metadata.address ? ["address"] : []),
      ...relevant.filter((item) => !completeItem(item)).map((item) => item.id),
      ...observations.filter((field) => project.roof_insights[field].review_state === "ai_estimate" ||
        project.roof_insights[field].review_state === "needs_human"),
      ...critical.filter((flag) => !flag.acknowledged).map((flag) => flag.key),
    ];
    return {
      ...section, items, flags, done, total, pending, complete: total === done,
      deferred: pending.filter((key) => project.follow_ups.includes(key)).length,
      lena: items.filter((item) => item.added_by_lena).length,
    };
  });
}

export type VisitSection = ReturnType<typeof visitSections>[number];

export function photoSection(category: string | undefined, project: ProjectState): SectionId | null {
  if (!category) return null;
  let section: SectionId | null = null;
  if (category === "solar_thermal") section = project.metadata.visit_type === "pv" ? "roof" : "heating";
  else if (/^roof|^existing_pv/.test(category)) section = "roof";
  else if (/meter|connection_box|electrical|wallbox|power_of_attorney/.test(category)) section = "electrical";
  else if (/^hp_|^wall_penetration|^passage/.test(category)) section = "placement";
  else if (/heating|hot_water/.test(category)) section = "heating";
  return project.sections.some((candidate) => candidate.id === section) ? section : null;
}
