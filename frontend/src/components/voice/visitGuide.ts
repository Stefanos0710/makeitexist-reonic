import { isHumanVerified, type ApiFlag, type ApiItem, type ProjectState, type SectionId } from "../../api/copilotApi";
import { completeItem, hasDifferentAnswers, roofFieldNames, roofFields, visitSections, type RoofField, type VisitSection } from "../../visitWorkflow";
import { fieldPresentation } from "../../visitPresentation";

export interface GuideStep {
  kind: "welcome" | "address" | "question" | "photo" | "review" | "alert" | "complete";
  key: string;
  section?: SectionId;
  title: string;
  prompt: string;
  items?: ApiItem[];
  roof?: RoofField[];
  retakeOf?: string;
  flag?: ApiFlag;
}

export interface GuideAction {
  action: "start_guidance" | "next_section" | "open_section" | "open_camera" | "take_photo" | "close_camera"
    | "acknowledge_alert" | "save_alert_note" | "confirm_findings" | "defer_current_step"
    | "set_address" | "accept_address_suggestion" | "set_current_answer";
  section?: string;
  value?: string;
}

/** Photo files already attached per part of an Image item (part id -> files). */
function photoParts(item: ApiItem): Record<string, string[] | undefined> {
  return typeof item.value === "object" && item.value && !Array.isArray(item.value) ? item.value as Record<string, string[]> : {};
}

export function nextGuideStep(project: ProjectState, section?: VisitSection): GuideStep {
  if (!section) {
    const remaining = visitSections(project).some((entry) => nextGuideStep(project, entry).kind !== "complete");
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
    if (bad) return { kind: "photo", key: item.id, section: id,
      title: "Retake the photo", prompt: "This photo is not usable. Hold the phone steady, avoid glare, and try again.",
      retakeOf: bad.file, items: [item] };
  }
  const retake = section.flags.find((flag) => flag.code === "retake_photo" && open(flag.key)
    && (section.items.some((item) => flag.item_ids.includes(item.id) && open(item.id) && !completeItem(item))
      || sectionPhotos.some((item) => flag.item_ids.includes(item.id) && open(item.id))));
  if (retake) return {
    kind: "photo", key: retake.key, section: id, title: "Retake the photo",
    prompt: [...new Set([retake.text, retake.explanation].filter(Boolean))].join(" "),
    retakeOf: retake.evidence.find((evidence) => evidence.file)?.file ?? undefined,
    items: project.checklist.items.filter((item) => retake.item_ids.includes(item.id)).slice(0, 1),   // photo items aren't in section.items
  };
  const alert = section.flags.find((flag) => flag.level === "high" && flag.code !== "retake_photo" && open(flag.key));
  if (alert) return {
    kind: "alert", key: alert.key, section: id, title: "Review this alert", flag: alert,
    prompt: [alert.text, alert.explanation, alert.append_note
      ? `Should I save this finding in ${alert.append_note.item_title} for the engineer?`
      : "Would you like to acknowledge this alert?"].filter(Boolean).join(" "),
  };
  // Photo tasks are not in section.items any more (the hub shows photos as evidence), so read them from the checklist.
  // A photo task is open while one of its parts has no photo (required parts first; tasks need not be "required").
  const missingPart = (candidate: ApiItem) => {
    const files = photoParts(candidate);
    const parts = candidate.required_parts.length ? candidate.required_parts : Object.keys(candidate.parts ?? {});
    return parts.find((partId) => !files[partId]?.length);
  };
  const photoItem = project.checklist.items.find((candidate) => candidate.section === id && candidate.type === "Image"
    && open(candidate.id) && candidate.status !== "filled" && missingPart(candidate) !== undefined);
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
  if (photoItem) {
    const part = missingPart(photoItem);
    const title = part ? photoItem.parts[part] : photoItem.title;
    return { kind: "photo", key: part ?? photoItem.id, section: id, title, prompt: `Take a clear photo of ${title.toLowerCase()}.`, items: [photoItem] };
  }
  const uncertainRoof = id === "roof" ? roofFields.find((field) => open(field)
    && ["needs_human", "conflict"].includes(project.roof_insights[field].review_state ?? "")) : undefined;
  if (uncertainRoof) return {
    kind: "question", key: uncertainRoof, section: id, title: roofFieldNames[uncertainRoof],
    prompt: `Check the roof evidence. What should we record for ${roofFieldNames[uncertainRoof].toLowerCase()}?`, roof: [uncertainRoof],
  };
  const item = unresolved.find((candidate) => candidate.required || candidate.status === "needs_human");
  if (id === "address" && !project.metadata.address && open("address")) return {
    kind: "address", key: "address", section: id, title: "Property address",
    prompt: "What is the full property address, including the house number and city?",
  };
  if (item) return { kind: "question", key: item.id, section: id, title: item.title,
    prompt: `${item.title.endsWith("?") ? item.title : `What should we record for ${item.title.toLowerCase()}?`} Not sure? Say "I don't know" and we'll follow up later.`, items: [item] };
  return { kind: "complete", key: `done-${id}`, section: id, title: "Continue the visit",
    prompt: section.complete ? "This section is complete." : "The remaining items are marked for follow-up." };
}

export function nextGuideSection(project: ProjectState, after: SectionId | null = null) {
  const sections = visitSections(project);
  const index = sections.findIndex(({ id }) => id === after);
  const ordered = [...sections.slice(index + 1), ...sections.slice(0, Math.max(index, 0))];
  return ordered.find((section) => nextGuideStep(project, section).kind !== "complete");
}

const normalize = (text: string) => text.toLowerCase().replace(/[.!?]+$/, "").trim();
const yes = /^(?:yes|(?:yes[, ]+)?that(?:['’]s| is) (?:right|correct)|lgtm|looks good|all good|correct|confirm(?: all)?|ok(?:ay)?|ja|passt|bestätigen)$/i;
const camera = /^(?:open (?:the )?camera|camera|retake(?: (?:the |that )?photo)?|kamera(?: öffnen)?|neu aufnehmen)$/i;
const shutter = /^(?:take (?:a |the )?(?:photo|picture)(?: now)?|capture(?: (?:it|now))?|shutter|auslösen|foto(?: machen)?)$/i;
const closeCamera = /^(?:close (?:the )?camera|cancel(?: (?:the )?(?:photo|camera))?|kamera schließen|abbrechen)$/i;
const saveAlertNote = /^(?:yes[, ]+)?(?:please )?(?:add|save|record|put) (?:it|that|this|the (?:note|warning|finding))(?: (?:in|to) (?:the )?(?:technical details|notes?))?(?: please)?$|^notiz speichern$/i;
const acknowledgeAlert = /^(?:acknowledge(?: (?:it|this|the alert))?|verstanden|hinweis bestätigen)$/i;
const help = /\b(?:what (?:should|do) (?:i|we) do(?: next)?|what(?:['’]s| is) (?:next|the (?:first|next) step)|where (?:do|should) (?:i|we) (?:start|begin)|what should (?:i|we) (?:photograph|capture)|was (?:soll ich|kommt) als nächstes)\b/i;
const defer = /^(?:follow[- ]?up(?: later)?|skip(?: (?:it|this|for now))?|later|defer|später|überspringen|i (?:do ?n['’]?t|do not) know|(?:i )?do ?n['’]?t know|not sure|no idea|unknown|unsure|n\/?a|pass|i (?:can['’]?t|cannot)(?: do (?:it|that))?|can['’]?t|cannot|not possible|no access|(?:it'?s |the room is )?locked|keine ahnung|(?:ich )?weiß (?:es )?nicht|(?:ich )?weiss (?:es )?nicht|unbekannt|geht nicht|kann ich nicht|abgeschlossen)$/i;
const next = /^(?:next section|weiter zum nächsten abschnitt|nächster abschnitt)$/i;
const start = /^(?:start(?: (?:the |my |this )?(?:visit|section|guidance))?|guide (?:my visit|this section|me(?: through (?:the |my )?visit)?)|i(?:['’]m| am) ready|let['’]?s start|next(?: step)?|continue|weiter|nächster schritt|besuch starten|abschnitt starten)$/i;

export type GuideReply =
  | { kind: "confirm" | "camera" | "shutter" | "close_camera" | "defer" | "next" | "start" | "save_alert_note" | "acknowledge_alert" }
  | { kind: "navigate"; section: SectionId | null }
  | { kind: "view"; view: "projects" | "settings" | "export" | "follow_up" | "customer_answers" | "model" | "close" | "photo_section" | "stay" }
  | { kind: "submit" | "download" | "end" }
  | { kind: "field"; action: "confirm" | "dismiss" | "flag_conflict" | "defer" | "reopen" | "show" | "evidence"; item: ApiItem }
  | { kind: "link_photo"; photo: number; item: ApiItem }
  | { kind: "metadata"; field: "name" | "phone" | "visit_type"; value: string }
  | { kind: "address"; value: string }
  | { kind: "accept_address_suggestion" }
  | { kind: "edits"; edits: { item: ApiItem; value?: string | string[] }[] }
  | { kind: "roof"; field: RoofField; value: string }
  | { kind: "roof_action"; field: RoofField; action: "confirm" | "flag_conflict" | "defer" | "reopen" | "show" | "evidence" }
  | { kind: "unknown" };

const aliases: Record<string, string[]> = {
  "Meter number": ["meter id", "zählernummer", "number"],
  "Meter location": ["location", "zählerstandort"],
  "Meter cabinet replacement": ["cabinet replacement", "replacement", "cabinet"],
  "Tile type": ["roof tile type", "tile", "ziegeltyp"],
  "Roof pitch": ["pitch", "dachneigung"],
};

const addressNumbers: Record<string, number> = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19,
  twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90,
  eins: 1, zwei: 2, drei: 3, vier: 4, fünf: 5, sechs: 6, sieben: 7, acht: 8, neun: 9, zehn: 10,
};
const addressUnits = Object.keys(addressNumbers).filter((word) => addressNumbers[word] < 10).join("|");
const addressTens = Object.keys(addressNumbers).filter((word) => addressNumbers[word] >= 20).join("|");
const addressNumeral = `(?:\\d+[a-z]?|(?:${addressTens})(?:[ -](?:${addressUnits}))?|${Object.keys(addressNumbers).join("|")})`;

function spokenAddress(raw: string) {
  const phrase = raw.trim().replace(/^(?:(?:the |my |the property )?address is|die adresse (?:ist|lautet))\s+/i, "")
    .replace(/[.!]+$/, "");
  if (phrase.endsWith("?")) return undefined;
  const digits = (_whole: string, number: string) => /\d/.test(number) ? number
    : String(number.toLowerCase().split(/[ -]/).reduce((sum, word) => sum + addressNumbers[word], 0));
  const withDigits = phrase
    .replace(new RegExp(`\\b(?:(?:house )?number|no\\.|hausnummer|nummer)\\s+(${addressNumeral})(?![\\p{L}\\p{N}])`, "giu"), digits)
    .replace(new RegExp(`(?<=\\p{L}\\s)(${addressNumeral})(?=\\s+in\\s+|\\s*,)`, "giu"), digits);
  const address = withDigits.replace(/(\d+[a-z]?)\s+in\s+/i, "$1, ");
  return /\p{L}.*\d+[a-z]?(?:\s*,\s*|\s+)\p{L}/iu.test(address) ? address : undefined;
}

function fieldNames(item: ApiItem) {
  return [...new Set([item.title.toLowerCase(), fieldPresentation(item.title).label.toLowerCase(), ...(aliases[item.title] ?? [])])];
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

function nameKey(label: string) {
  return normalize(label).replace(/[^\p{L}\p{N}]+/gu, " ").trim().replace(/^the /, "");
}

export function understandReply(raw: string, step: GuideStep, sectionItems: ApiItem[] = [], visitItems: ApiItem[] = []): GuideReply {
  const command = raw.trim().replace(/^(?:hey |hi )?lena[, ]+/i, "")
    .replace(/^(?:please|let['’]?s|(?:can|could|would) (?:you|we))\s+|,?\s+please[.!?]?$/gi, "");
  const text = normalize(command);
  const lastSentence = text.split(/[.!?]+\s+/).at(-1) ?? text;
  const destinations: Record<string, SectionId | null> = {
    address: "address", "address details": "address", "property details": "address", "property address": "address",
    customer: "customer", "customer requirements": "customer", roof: "roof", "roof existing solar": "roof",
    electrical: "electrical", "electrical grid": "electrical",
    heating: "heating", "existing heating hot water": "heating", placement: "placement", "heat pump placement": "placement",
    hub: null, home: null,
  };
  const destination = /^(?:go (?:back )?to|open|switch to) (?:the )?(.+?)(?: (?:section|page))?$/.exec(text)?.[1];
  if (destination && nameKey(destination) in destinations) return { kind: "navigate", section: destinations[nameKey(destination)] };
  const viewCommands: [RegExp, Extract<GuideReply, { kind: "view" }>["view"]][] = [
    [/^(?:open|go to|back to) (?:the )?projects$/, "projects"],
    [/^(?:open|show) (?:the )?(?:visit )?settings$/, "settings"],
    [/^(?:open|show) (?:the )?(?:engineer handoff|json export|export)$/, "export"],
    [/^(?:open|prepare) (?:the )?(?:customer )?follow[- ]up$/, "follow_up"],
    [/^(?:review|show) (?:the )?(?:customer answers|lena answers)$/, "customer_answers"],
    [/^(?:open|show) (?:the )?3d (?:model|preview)$/, "model"],
    [/^(?:close|go back)(?: (?:the |this )?(?:panel|sheet|dialog|preview))?$/, "close"],
    [/^(?:open|go to) (?:the )?(?:photo section|section for (?:this|the) photo)$/, "photo_section"],
    [/^stay here$/, "stay"],
  ];
  const view = viewCommands.find(([pattern]) => pattern.test(text))?.[1];
  if (view) return { kind: "view", view };
  if (/^(?:submit|finish) (?:this|the) visit$/.test(text)) return { kind: "submit" };
  if (/^(?:download|export) (?:the )?(?:json|checklist)$/.test(text)) return { kind: "download" };
  if (/^(?:stop|end|close) (?:the )?(?:lena|guidance|guide)$/.test(text)) return { kind: "end" };
  if (closeCamera.test(lastSentence)) return { kind: "close_camera" };
  if (shutter.test(lastSentence)) return { kind: "shutter" };
  if (camera.test(text)) return { kind: "camera" };
  if (help.test(text) || start.test(text) || (step.kind === "welcome" && text.split(/[.!?,]+\s*/).some((part) => start.test(part.trim())))) return { kind: "start" };
  if (defer.test(text)) return { kind: "defer" };
  if (next.test(text)) return { kind: "next" };
  if (/^(?:use|accept) (?:the )?suggested address$|^vorgeschlagene adresse verwenden$/i.test(text)) return { kind: "accept_address_suggestion" };
  if (step.kind === "alert") {
    if (acknowledgeAlert.test(text)) return { kind: "acknowledge_alert" };
    if (step.flag?.append_note && (saveAlertNote.test(text) || yes.test(text))) return { kind: "save_alert_note" };
    if (!step.flag?.append_note && yes.test(text)) return { kind: "acknowledge_alert" };
  }
  const matchItem = (label: string) => {
    const key = nameKey(label);
    const matches = (entries: ApiItem[]) => entries.filter(item => item.id === label || fieldNames(item).some(name => nameKey(name) === key));
    const inSection = matches(sectionItems);
    if (inSection.length) return inSection.length === 1 ? inSection[0] : undefined;
    const anywhere = matches(visitItems);
    return anywhere.length === 1 ? anywhere[0] : undefined;
  };
  const setField = /^(?:set|change|correct|update) (?:the )?(.+?)\s+to\s+(.+)$/i.exec(command);
  if (setField) {
    const [, label, value] = setField;
    const name = nameKey(label);
    const setting = name === "customer name" ? "name" : ["customer phone", "customer phone number"].includes(name)
      ? "phone" : name === "visit type" ? "visit_type" : null;
    if (setting && value.trim()) return { kind: "metadata", field: setting, value: value.trim().replace(/[.!?]+$/, "") };
    if (name === "property address" || name === "address") {
      const address = spokenAddress(value);
      return address ? { kind: "address", value: address } : { kind: "unknown" };
    }
    const roofField = roofFields.find(field => nameKey(roofFieldNames[field]) === name);
    if (roofField) return { kind: "roof", field: roofField, value };
    const item = matchItem(label);
    const answer = item && canonical(item, value);
    if (item && answer !== undefined) return { kind: "edits", edits: [{ item, value: answer }] };
    return { kind: "unknown" };
  }
  const link = /^link (?:visit )?photo (\d+) to (.+)$/i.exec(text);
  if (link) {
    const item = matchItem(link[2]);
    if (item) return { kind: "link_photo", photo: Number(link[1]), item };
  }
  const fieldCommands: [RegExp, Extract<GuideReply, { kind: "field" }>["action"]][] = [
    [/^show (?:me )?(?:the )?(?:photo|evidence) for (.+)$/, "evidence"],
    [/^(?:show|open) (?:the )?(?:field )?(.+)$/, "show"],
    [/^confirm (.+)$/, "confirm"],
    [/^(?:dismiss|discard) (?:the suggestion for )?(.+)$/, "dismiss"],
    [/^(?:flag|report) (?:a conflict (?:for|in) )?(.+)$/, "flag_conflict"],
    [/^(?:defer|follow up on|skip) (.+)$/, "defer"],
    [/^reopen (.+)$/, "reopen"],
  ];
  for (const [pattern, action] of fieldCommands) {
    const name = pattern.exec(text)?.[1];
    const item = name && matchItem(name);
    if (item) return { kind: "field", item, action };
    const field = name && roofFields.find(key => nameKey(roofFieldNames[key]) === nameKey(name));
    if (field && action !== "dismiss") return { kind: "roof_action", field, action };
  }
  if (step.kind === "address") {
    const address = spokenAddress(command);
    if (address) return { kind: "address", value: address };
  }
  if (step.kind === "review" && yes.test(text)) return { kind: "confirm" };
  const items = step.items ?? [];
  if (step.kind === "question" && items.length === 1) {
    const [item] = items;
    if ((item.status === "conflict" || hasDifferentAnswers(item)) && yes.test(text)) return { kind: "unknown" };
    if (/\?\s*$|^(?:what|where|why|how|can (?:you|we)|could (?:you|we)|let'?s|would you)\b/i.test(command)) return { kind: "unknown" };
    const value = canonical(item, command);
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
