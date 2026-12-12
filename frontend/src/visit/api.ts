/**
 * Client for the Project Store API (copilot/api/app.py, contract in
 * .agents/skills/reonic-ux-workflow/references/ui_and_api_contract.md).
 * Also maps the backend's schema states (copilot/schema.py) to the design system's ReviewStatus.
 */
import type { ReviewStatus } from "../design-system";

export interface Evidence {
  type: "photo" | "transcript" | "voice_note" | "geo" | "rule" | "user";
  file?: string | null;
  segment?: number | null;
  quote?: string | null;
  source_agent?: string | null;
  region?: string | null;
  box?: [number, number, number, number] | null;
}

export interface Item {
  id: string;
  title: string;
  type: string; // Radio | Checkbox | Freetext | Image ...
  block: string;
  segment: string;
  required: boolean;
  options: string[];
  parts: Record<string, string>;
  value: string | string[] | Record<string, string[]> | null;
  status: "filled" | "missing" | "conflict" | "needs_human";
  review_state: "ai_estimate" | "confirmed_by_user" | "corrected_by_user" | null;
  confidence: number;
  note: string | null;
  source_agent: string | null;
  evidence: Evidence[];
}

export interface Flag {
  key: string;
  level: "high" | "medium" | "low";
  code: string | null;
  text: string;
  explanation: string | null;
  item_ids: string[];
  item_titles: string[];
  evidence: Evidence[];
  append_note: { item_id: string; item_title: string; text: string } | null;
  acknowledged: boolean;
}

export interface PhotoLabel {
  file: string;
  category: string;
  description: string;
  quality_issues: string[];
}

export interface FinishReadiness {
  ready: boolean;
  blocking_sections: { segment: string; item_ids: string[]; reasons: string[] }[];
}

export interface ProjectState {
  id: string;
  metadata: { name: string; mode: "offline" | "live" };
  finished: boolean;
  photos: string[];
  photo_labels: PhotoLabel[];
  checklist: { items: Item[]; flags: Flag[] };
  finish_readiness: FinishReadiness;
}

export interface BatchDelta {
  batch_id: string;
  source: string;
  photos: string[];
  toast_kind: "review" | "retake" | "alert" | "conflict" | "guide_360";
  toast_title: string;
  toast_subtitle: string;
  affected_item_ids: string[];
  new_flags: Flag[];
  rejected_photos: { file: string; reason: string; flag_key: string; quality_issues: string[] }[];
  new_conflicts: string[];
  finish_readiness: FinishReadiness;
}

export interface DemoPhoto {
  file: string;
  category: string;
  description: string;
  generated?: boolean; // our own generated test photo (eval/synthetic), not Reonic data
}

async function json<T>(r: Response): Promise<T> {
  if (!r.ok) {
    let msg = r.statusText;
    try {
      msg = (await r.json()).detail ?? msg;
    } catch {
      /* not json */
    }
    throw new Error(msg);
  }
  return r.json() as Promise<T>;
}

const JSON_HEADERS = { "Content-Type": "application/json" };

export const api = {
  create: (name: string, mode?: "offline" | "live") =>
    fetch("/api/projects", { method: "POST", headers: JSON_HEADERS, body: JSON.stringify({ name, mode }) }).then(
      (r) => json<ProjectState>(r)
    ),
  ingest: (pid: string, opts: { files?: File[]; demo?: string[]; replaces?: string }) => {
    const fd = new FormData();
    (opts.files ?? []).forEach((f) => fd.append("files", f));
    fd.append("demo_photos", JSON.stringify(opts.demo ?? []));
    if (opts.replaces) fd.append("replaces", opts.replaces);
    return fetch(`/api/projects/${pid}/ingest`, { method: "POST", body: fd }).then((r) =>
      json<ProjectState & { batch_delta: BatchDelta }>(r)
    );
  },
  review: (pid: string, body: Record<string, unknown>) =>
    fetch(`/api/projects/${pid}/items/review`, { method: "POST", headers: JSON_HEADERS, body: JSON.stringify(body) }).then(
      (r) => json<ProjectState>(r)
    ),
  finish: (pid: string) =>
    fetch(`/api/projects/${pid}/finish`, { method: "POST" }).then((r) => json<FinishReadiness & { finished: boolean }>(r)),
  demoPhotos: () => fetch("/api/demo-photos").then((r) => json<DemoPhoto[]>(r)),
};

export const photoUrl = (file: string) => `/api/photos/${encodeURIComponent(file)}`;

/** copilot/schema.py status + review_state  ->  design-system ReviewStatus */
export function toReviewStatus(it: Item): ReviewStatus {
  if (it.status === "conflict") return "conflict";
  if (it.status === "missing") return "missing";
  if (it.status === "needs_human") return "needs_review";
  if (it.review_state === "confirmed_by_user" || it.review_state === "corrected_by_user") return "human_confirmed";
  return "ai_preliminary";
}

export function isHuman(it: Item) {
  return it.review_state === "confirmed_by_user" || it.review_state === "corrected_by_user";
}

export function valueText(it: Item): string {
  const v = it.value;
  if (v == null || v === "") return "";
  if (typeof v === "string") return v;
  if (Array.isArray(v)) return v.join(", ");
  const n = Object.values(v).reduce((a, f) => a + f.length, 0);
  return `${n} photo${n === 1 ? "" : "s"} attached`;
}

export function photosOf(it: Item): string[] {
  const v = it.value;
  if (v && typeof v === "object" && !Array.isArray(v)) return [...new Set(Object.values(v).flat())];
  return [];
}

/** One row per title: the same field repeats in PV and heat pump grid registration. */
export function uniqueByTitle(items: Item[]): Item[] {
  const seen = new Set<string>();
  return items.filter((i) => (seen.has(i.title) ? false : (seen.add(i.title), true)));
}

/** "Sources disagree, human decision needed: roof says 'A'; voice says 'B'" -> choices */
export function conflictChoices(it: Item): { source: string; value: string }[] {
  const out: { source: string; value: string }[] = [];
  const re = /(\w+) says (\[[^\]]*\]|'[^']*'|"[^"]*")/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(it.note ?? ""))) {
    let v = m[2];
    if (v.startsWith("[")) v = v.slice(1, -1).replace(/'/g, "");
    else v = v.slice(1, -1);
    out.push({ source: m[1], value: v });
  }
  return out;
}
