import { isHumanVerified, type ApiItem, type ProjectState, type SectionId } from "../../api/copilotApi";
import { completeItem, hasDifferentAnswers, roofFieldNames, roofFields, visitSections, type RoofField, type VisitSection } from "../../visitWorkflow";

export interface GuideStep {
  kind: "address" | "question" | "photo" | "review" | "alert" | "complete";
  key: string;
  section?: SectionId;
  title: string;
  prompt: string;
  items?: ApiItem[];
  roof?: RoofField[];
  retakeOf?: string;
}

/** Photo files already attached per part of an Image item (part id -> files). */
function photoParts(item: ApiItem): Record<string, string[] | undefined> {
  return typeof item.value === "object" && item.value && !Array.isArray(item.value) ? item.value as Record<string, string[]> : {};
}

export function nextGuideStep(project: ProjectState, section?: VisitSection): GuideStep {
  if (!section) {
    const remaining = visitSections(project).some((entry) => entry.pending.some((key) => !project.follow_ups.includes(key)));
    return { kind: "complete", key: "complete", title: remaining ? "Choose a section" : "Ready to submit",
      prompt: remaining ? "Choose a section from the Hub to keep going." : "You can review and submit from the Hub. Any follow-ups stay open." };
  }
  const id = section.id;
  const open = (key: string) => !project.follow_ups.includes(key);
  // retakes for photo tasks too (photo items are no longer in section.items)
  const sectionPhotos = project.checklist.items.filter((item) => item.section === id && item.type === "Image");
  // Quality labels can reject a targeted photo without creating a checklist flag.
  // Keep Lena on that attached photo until a usable replacement arrives.
  for (const item of sectionPhotos.filter((candidate) => open(candidate.id))) {
    const attached = Object.values(photoParts(item)).flatMap((files) => files ?? []);
    const bad = project.photo_labels.find((label) => attached.includes(label.file) && label.quality_issues.length > 0);
    if (bad) return { kind: "photo", key: `quality-${item.id}-${bad.file}`, section: id,
      title: "Retake the photo", prompt: "This photo is not usable. Hold the phone steady, avoid glare, and try again.",
      retakeOf: bad.file, items: [item] };
  }
  const retake = section.flags.find((flag) => flag.code === "retake_photo" && open(flag.key)
    && (section.items.some((item) => flag.item_ids.includes(item.id) && open(item.id) && !completeItem(item))
      || sectionPhotos.some((item) => flag.item_ids.includes(item.id) && open(item.id))));
  if (retake) return {
    kind: "photo", key: retake.key, section: id, title: "Retake the photo",
    prompt: retake.explanation || retake.text, retakeOf: retake.evidence.find((evidence) => evidence.file)?.file ?? undefined,
    items: project.checklist.items.filter((item) => retake.item_ids.includes(item.id)).slice(0, 1),   // photo items aren't in section.items
  };
  // Lena is a photo guide first: missing photos come right after retakes (like the original walk-through).
  // Photo tasks are not in section.items any more (the hub shows photos as evidence), so read them from the checklist.
  // A photo task is open while one of its parts has no photo (required parts first; tasks need not be "required").
  const missingPart = (candidate: ApiItem) => {
    const files = photoParts(candidate);
    const parts = candidate.required_parts.length ? candidate.required_parts : Object.keys(candidate.parts ?? {});
    return parts.find((partId) => !files[partId]?.length);
  };
  const photoItem = project.checklist.items.find((candidate) => candidate.section === id && candidate.type === "Image"
    && open(candidate.id) && candidate.status !== "filled" && missingPart(candidate) !== undefined);
  if (photoItem) {
    const part = missingPart(photoItem);
    const title = part ? photoItem.parts[part] : photoItem.title;
    return { kind: "photo", key: part ?? photoItem.id, section: id, title, prompt: `Take a clear photo of ${title.toLowerCase()}.`, items: [photoItem] };
  }
  const alert = section.flags.find((flag) => flag.level === "high" && flag.code !== "retake_photo" && open(flag.key));
  if (alert) return { kind: "alert", key: alert.key, section: id, title: "Review this alert", prompt: alert.text };
  const unresolved = section.items.filter((item) => !completeItem(item) && open(item.id));
  const conflict = unresolved.find((item) => item.status === "conflict" || hasDifferentAnswers(item));
  if (conflict) {
    const answers = [...new Set((conflict.candidates ?? []).map((answer) => [answer.value].flat().join(", ")))];
    return { kind: "question", key: conflict.id, section: id, title: conflict.title,
      prompt: answers.length > 1 ? `The sources disagree. Which answer should I record, ${answers.join(" or ")}?`
        : "This answer needs a correction. Tell me the value to record, or choose it on screen.", items: [conflict] };
  }
  const pending = unresolved.filter((item) => item.status === "filled" && !isHumanVerified(item));
  const batch = project.review_batches.find((candidate) => pending.some((item) => candidate.affected_item_ids.includes(item.id)));
  const items = (batch ? pending.filter((item) => batch.affected_item_ids.includes(item.id)) : pending).slice(0, 5);
  const roof = id === "roof" ? roofFields.filter((field) => project.roof_insights[field].review_state === "ai_estimate" && open(field)) : [];
  if (items.length || roof.length) return {
    kind: "review", key: [...items.map((item) => item.version), ...roof.map((field) => project.roof_insights[field].value)].join(":"),
    section: id, title: "Review the findings", prompt: "Confirm the shown answers, or tell me which field you want to correct.", items, roof,
  };
  const uncertainRoof = id === "roof" ? roofFields.find((field) => open(field)
    && ["needs_human", "conflict"].includes(project.roof_insights[field].review_state ?? "")) : undefined;
  if (uncertainRoof) return {
    kind: "question", key: uncertainRoof, section: id, title: roofFieldNames[uncertainRoof],
    prompt: `Check the roof evidence. What should we record for ${roofFieldNames[uncertainRoof].toLowerCase()}?`, roof: [uncertainRoof],
  };
  const item = unresolved.find((candidate) => candidate.required || candidate.status === "needs_human");
  // No address question from Lena: the address is set on the project screen (Pin Address), not by voice.
  if (item) return { kind: "question", key: item.id, section: id, title: item.title,
    prompt: `${item.title.endsWith("?") ? item.title : `What should we record for ${item.title.toLowerCase()}?`} Not sure? Say "I don't know" and we'll follow up later.`, items: [item] };
  return { kind: "complete", key: `done-${id}`, section: id, title: "Continue the visit",
    prompt: section.complete ? "This section is complete." : "The remaining items are marked for follow-up." };
}

const normalize = (text: string) => text.toLowerCase().replace(/[.!?]+$/, "").trim();
const yes = /^(?:yes|yes that'?s right|yes that is right|lgtm|looks good|all good|that'?s right|that's correct|correct|confirm(?: all)?|ok(?:ay)?|ja|passt|bestÃ¤tigen)$/i;
const camera = /^(?:open (?:the )?camera|take (?:a )?photo|camera|retake|kamera(?: Ã¶ffnen)?|foto(?: machen)?)$/i;
const defer = /^(?:follow[- ]?up(?: later)?|skip(?: (?:it|this|for now))?|later|defer|spÃ¤ter|Ã¼berspringen|i (?:do ?n['â€™]?t|do not) know|(?:i )?do ?n['â€™]?t know|not sure|no idea|unknown|unsure|n\/?a|pass|i (?:can['â€™]?t|cannot)(?: do (?:it|that))?|can['â€™]?t|cannot|not possible|no access|(?:it'?s |the room is )?locked|keine ahnung|(?:ich )?weiÃŸ (?:es )?nicht|(?:ich )?weiss (?:es )?nicht|unbekannt|geht nicht|kann ich nicht|abgeschlossen)$/i;
const next = /^(?:next(?: step)?|continue|weiter|nÃ¤chster schritt)$/i;

export type GuideReply =
  | { kind: "confirm" | "camera" | "defer" | "next" }
  | { kind: "address"; value: string }
  | { kind: "edits"; edits: { item: ApiItem; value?: string | string[] }[] }
  | { kind: "roof"; field: RoofField; value: string }
  | { kind: "unknown" };

const aliases: Record<string, string[]> = {
  "Meter number": ["meter id", "zÃ¤hlernummer", "number"],
  "Meter location": ["location", "zÃ¤hlerstandort"],
  "Meter cabinet replacement": ["cabinet replacement", "replacement", "cabinet"],
  "Tile type": ["roof tile type", "tile", "ziegeltyp"],
  "Roof pitch": ["pitch", "dachneigung"],
};

function fieldNames(item: ApiItem) {
  return [item.title.toLowerCase(), ...(aliases[item.title] ?? [])];
}

function canonical(item: ApiItem, text: string): string | string[] | undefined {
  const clean = text.trim().replace(/[.!?]+$/, "");
  if (!clean) return undefined;
  if (item.type === "Checkbox") {
    const listed = clean.split(/,|\band\b/i).map((part) => item.options.find((option) => normalize(option) === normalize(part)));
    return listed.every((option) => option !== undefined) ? listed as string[] : undefined;
  }
  if (item.type === "Radio") return item.options.find((option) => normalize(option) === normalize(clean));
  if (item.type === "Freetext") return clean;
  return undefined;
}

export function understandReply(raw: string, step: GuideStep, sectionItems: ApiItem[] = []): GuideReply {
  const text = normalize(raw);
  if (camera.test(text)) return { kind: "camera" };
  if (defer.test(text)) return { kind: "defer" };
  if (next.test(text)) return { kind: "next" };
  if (step.kind === "address" && /\d/.test(text) && raw.trim().split(/\s+/).length >= 3) {
    return { kind: "address", value: raw.trim().replace(/^(?:the )?address is\s+/i, "") };
  }
  if (step.kind === "review" && yes.test(text)) return { kind: "confirm" };
  const items = step.items ?? [];
  if (step.kind === "question" && items.length === 1) {
    const [item] = items;
    if ((item.status === "conflict" || hasDifferentAnswers(item)) && yes.test(text)) return { kind: "unknown" };
    const value = canonical(item, raw);
    if (value !== undefined) return { kind: "edits", edits: [{ item, value }] };
  }
  if (step.kind === "question" && step.roof?.length === 1) return { kind: "roof", field: step.roof[0], value: raw };
  if (step.kind === "review") {
    const available = [...items, ...sectionItems.filter((item) => !items.some((shown) => shown.id === item.id))];
    const clauses = raw.split(/\s+(?:but|however)\s+|;\s*/i);
    const edits: { item: ApiItem; value?: string | string[] }[] = [];
    for (const clause of clauses) {
      const phrase = clause.trim().replace(/[,.!?]+$/, "").replace(/^(?:and |the )/i, "");
      const normalized = normalize(phrase);
      const item = available.find((entry) => fieldNames(entry).some((name) =>
        normalized.startsWith(name + " ") || normalized.startsWith("set " + name + " ")));
      if (!item) return { kind: "unknown" };
      if (/\b(?:is right|is correct|looks good|is fine|stimmt|passt)$/i.test(normalized)) {
        if (!items.some((shown) => shown.id === item.id)) return { kind: "unknown" };
        edits.push({ item });
      } else {
        const name = fieldNames(item).find((candidate) => normalized.startsWith(candidate + " ") || normalized.startsWith("set " + candidate + " "));
        const start = normalized.startsWith("set ") ? 4 : 0;
        const candidate = phrase.slice(start + (name?.length ?? 0)).trim().replace(/^(?:is|to|should be|is in)\s+/i, "").replace(/^in\s+the\s+/i, "");
        const value = canonical(item, candidate);
        if (value === undefined) return { kind: "unknown" };
        edits.push({ item, value });
      }
    }
    if (edits.length) return { kind: "edits", edits };
  }
  return { kind: "unknown" };
}

/** The next section where a retake can help resolve an open answer. */
export function firstPhotoSection(project: ProjectState, after: SectionId | null = null): SectionId | null {
  const visit = visitSections(project);
  const index = visit.findIndex((section) => section.id === after);
  const order = [...visit.slice(index + 1), ...visit.slice(0, index + 1)];
  return order.find((section) => nextGuideStep(project, section).kind === "photo")?.id ?? null;
}
