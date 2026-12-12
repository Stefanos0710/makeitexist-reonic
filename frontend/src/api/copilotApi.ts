import type { ConflictChoice, ReviewStatus } from "../design-system";

export interface Evidence {
  type: "photo" | "transcript" | "voice_note" | "geo" | "rule" | "user";
  file?: string | null;
  segment?: number | null;
  quote?: string | null;
  source_agent?: string | null;
  region?: string | null;
  box?: number[] | null;
}

export interface SourceAnswer {
  value: string | string[];
  source_agent?: string | null;
  tentative?: boolean;
  evidence: Evidence[];
}

export type VisitType = "pv" | "heat_pump" | "both";
export type SectionId = "address" | "customer" | "roof" | "electrical" | "heating" | "placement";
export const visitTypeNames: Record<VisitType, string> = { pv: "Solar PV", heat_pump: "Heat Pump", both: "Solar PV + Heat Pump" };

export interface ApiItem {
  id: string;
  title: string;
  type: "Radio" | "Checkbox" | "Freetext" | "Image" | string;
  block: string;
  segment: string;
  section: SectionId;
  added_by_lena: boolean;
  required_parts: string[];
  required: boolean;
  version: string;
  options: string[];
  parts: Record<string, string>;
  value: string | string[] | Record<string, string[]> | null;
  status: "filled" | "missing" | "conflict" | "needs_human";
  review_state: "ai_estimate" | "confirmed_by_user" | "corrected_by_user" | null;
  confidence: number;
  note?: string | null;
  source_agent?: string | null;
  evidence: Evidence[];
  candidates?: SourceAnswer[];
  acknowledged_evidence_refs: string[];
}

export interface ApiFlag {
  key: string;
  section: SectionId;
  level: "high" | "medium" | "low";
  code?: string | null;
  text: string;
  explanation?: string | null;
  item_ids: string[];
  item_titles: string[];
  evidence: Evidence[];
  append_note?: { item_id: string; item_title: string; text: string } | null;
  acknowledged: boolean;
}

export interface RoofSubInsight {
  value: string | null;
  review_state: "ai_estimate" | "confirmed_by_user" | "corrected_by_user" | "needs_human" | "conflict" | null;
  confidence: number;
  reason: string;
  evidence?: Evidence[];
}

export interface RoofInsights {
  tile_item_id: string | null;
  tile_value: string | null;
  asbestos_suspected: boolean;
  defects: string[];
  obstacles: string[];
  mossiness: RoofSubInsight;
  roof_condition: RoofSubInsight;
}

export interface RoofFaceSummary {
  id: number;
  direction: string;
  azimuth_deg?: number | null;
  pitch_deg: number;
  area_m2: number;
  eave_m?: number | null;
  rafter_m?: number | null;
  pv_n?: number;
  obstacles?: number;
  sun_kwh_kw?: number | null;
}

export interface SiteDossierSummary {
  address: string;
  mode: string;
  formatted?: string | null;
  lat?: number | null;
  lng?: number | null;
  max_panels?: number | null;
  panel_kwp?: number | null;
  max_area_m2?: number | null;
  total_roof_area_m2?: number | null;
  south_share_pct?: number | null;
  sunshine_hours_yr?: number | null;
  roof_form?: string | null;
  building_height_m?: number | null;
  eave_height_m?: number | null;
  ridge_height_m?: number | null;
  footprint_m2?: number | null;
  storeys?: number | null;
  nearest_neighbour_m?: number | null;
  obstacles_count?: number;
  openings_count?: number;
  trees_count?: number;
  faces?: RoofFaceSummary[];
  grid_operator?: string | null;
  listed_building?: boolean;
  has_3d_viewer?: boolean;
  has_roof3d?: boolean;
  has_lod2?: boolean;
}

export interface FinishReadiness {
  ready: boolean;
  blocking_sections: {
    segment: string;
    item_ids: string[];
    reasons: string[];
    blockers: { item_id: string; reason: string; flag_key?: string | null; part_id?: string | null }[];
  }[];
}

export interface PhotoLabel {
  file: string;
  category: string;
  description: string;
  quality_issues: string[];
}

export interface ProjectState {
  id: string;
  revision: number;
  metadata: {
    name: string;
    mode: "offline" | "live";
    address: string;
    phone: string;
    visit_type: VisitType;
  };
  finished: boolean;
  submitted_at: string | null;
  sections: { id: SectionId; title: string }[];
  follow_ups: string[];
  excluded_parts: string[];
  lena_pending: string[];
  photos: string[];
  photo_labels: PhotoLabel[];
  voice_notes: string[];
  transcript_label?: string | null;
  roof_insights: RoofInsights;
  review_batches: BatchDelta[];
  site_dossier?: SiteDossierSummary | null;
  checklist: {
    items: ApiItem[];
    flags: ApiFlag[];
  };
  finish_readiness: FinishReadiness;
}

export interface BatchDelta {
  batch_id: string;
  source: string;
  photos: string[];
  toast_kind: "review" | "retake" | "alert" | "conflict";
  toast_title: string;
  toast_subtitle: string;
  affected_item_ids: string[];
  new_flags: ApiFlag[];
  rejected_photos: { file: string; reason: string; flag_key: string; quality_issues: string[] }[];
  new_conflicts: string[];
  review_roof?: boolean;
  finish_readiness: FinishReadiness;
}

export interface UploadResult extends ProjectState {
  batch_delta: BatchDelta | null;
  upload: { accepted: string[]; rejected: { file: string; reason: string }[] };
  transcript_notice?: string;
}

export interface ProjectSummary {
  id: string;
  visit_type: VisitType;
  lena_pending: number;
  submitted_at: string | null;
  name: string;
  address: string;
  mode: "offline" | "live";
  finished: boolean;
  filled: number;
  verified: number;
  review?: number;
  total: number;
  conflicts: number;
}

export interface SystemStatus {
  openai_configured: boolean;
  maps_live: boolean;
  elevenlabs_configured: boolean;
  mia_configured: boolean;
  guide_live: boolean;
  default_mode: "offline" | "live";
}

export interface DemoPhoto {
  file: string;
  category: string;
  description: string;
}

export interface DemoAddress {
  address: string;
  fixture: boolean;
}

export interface DemoTranscript {
  id: string;
  title: string;
  segments: number;
  preview: string;
}

export interface MiaState {
  questions: string[];
  dynamic_variables: {
    open_questions: string;
    visit_name: string;
    n_open: string;
    context_notes: string;
  };
  agent_id: string | null;
  live_enabled: boolean;
}

export interface LenaOpenItem {
  id: string;
  title: string;
  type: string;
  options: string[];
  status: string;
  note?: string | null;
}

export interface LenaSession {
  name: string;
  questions: string[];
  open_items: LenaOpenItem[];
  open: string;
  variables: Record<string, string>;
  agent_id?: string | null;
  live_enabled: boolean;
}

export class RequestError extends Error {
  constructor(message: string, readonly status: number, readonly addressSuggestion?: string) {
    super(message);
  }
}

export class ProjectVersionError extends Error {
  constructor() {
    super("The server is running an older version of the visit API. Restart the API from this checkout and try again.");
  }
}

async function reqJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  if (!res.ok) {
    let msg = res.statusText || `HTTP ${res.status}`;
    let addressSuggestion: string | undefined;
    try {
      const detail = (await res.json())?.detail;
      if (typeof detail === "string") msg = detail;
      else if (typeof detail?.message === "string") {
        msg = detail.message;
        if (typeof detail.address_suggestion === "string") addressSuggestion = detail.address_suggestion;
      }
    } catch {
      // ignore non-json error body
    }
    throw new RequestError(msg, res.status, addressSuggestion);
  }
  return res.json() as Promise<T>;
}

async function reqProject(url: string, init?: RequestInit): Promise<ProjectState> {
  const project = await reqJson<ProjectState | null>(url, init);
  if (!project || typeof project.revision !== "number" || !project.metadata?.visit_type
    || !Array.isArray(project.sections) || !project.roof_insights
    || !Array.isArray(project.follow_ups) || !Array.isArray(project.review_batches)
    || !Array.isArray(project.checklist?.items) || !Array.isArray(project.checklist?.flags)) {
    throw new ProjectVersionError();
  }
  return project;
}

const JSON_HDR = { "Content-Type": "application/json" };

export const copilotApi = {
  systemStatus: () => reqJson<SystemStatus>("/api/system-status"),
  listProjects: () => reqJson<ProjectSummary[]>("/api/projects"),
  createProject: (name: string, opts?: { address?: string; mode?: "offline" | "live"; visit_type?: VisitType }) =>
    reqProject("/api/projects", {
      method: "POST",
      headers: JSON_HDR,
      body: JSON.stringify({ name, address: opts?.address ?? "", mode: opts?.mode, visit_type: opts?.visit_type }),
    }),
  getProject: (pid: string) => reqProject(`/api/projects/${pid}`),
  updateMetadata: (pid: string, body: { name?: string; phone?: string; visit_type?: VisitType }) =>
    reqJson<ProjectState>(`/api/projects/${pid}/metadata`, {
      method: "PATCH",
      headers: JSON_HDR,
      body: JSON.stringify(body),
    }),
  setAddress: (pid: string, address: string, manual = false) =>
    reqJson<ProjectState & { batch_delta: BatchDelta }>(`/api/projects/${pid}/address`, {
      method: "POST",
      headers: JSON_HDR,
      body: JSON.stringify({ address, manual }),
    }),
  ingest: (
    pid: string,
    opts: {
      files?: File[];
      demo?: string[];
      replaces?: string;
      voice_note?: string;
      transcript_preset?: string;
      target?: { itemId: string; partId: string };
    }
  ) => {
    const fd = new FormData();
    (opts.files ?? []).forEach((f) => fd.append("files", f));
    fd.append("demo_photos", JSON.stringify(opts.demo ?? []));
    if (opts.replaces) fd.append("replaces", opts.replaces);
    if (opts.voice_note) fd.append("voice_note", opts.voice_note);
    if (opts.transcript_preset) fd.append("transcript_preset", opts.transcript_preset);
    if (opts.target) {
      fd.append("target_item_id", opts.target.itemId);
      fd.append("target_part_id", opts.target.partId);
    }
    return reqJson<UploadResult>(`/api/projects/${pid}/ingest`, {
      method: "POST",
      body: fd,
    });
  },
  ingestVoice: (
    pid: string,
    opts: { voice_note?: string; transcript_preset?: string; transcript_json?: string; audio?: File }
  ) => {
    const fd = new FormData();
    if (opts.voice_note) fd.append("voice_note", opts.voice_note);
    if (opts.transcript_preset) fd.append("transcript_preset", opts.transcript_preset);
    if (opts.transcript_json) fd.append("transcript_json", opts.transcript_json);
    if (opts.audio) fd.append("audio", opts.audio);
    return reqJson<ProjectState & { batch_delta: BatchDelta }>(`/api/projects/${pid}/voice`, {
      method: "POST",
      body: fd,
    });
  },
  getMia: (pid: string) => reqJson<MiaState>(`/api/projects/${pid}/mia`),
  getLenaSession: (pid: string) => reqJson<LenaSession>(`/api/projects/${pid}/lena/session`),
  pullLena: (
    pid: string,
    body: {
      conversation_id?: string;
      item_ids?: string[];
      turns?: { role: string; message: string }[];
      answers?: { item_id?: string; question: string; answer: string }[];
    }
  ) =>
    reqJson<(ProjectState & { batch_delta: BatchDelta }) | { pending: true; conversation_id: string }>(
      `/api/projects/${pid}/lena/pull`,
      {
        method: "POST",
        headers: JSON_HDR,
        body: JSON.stringify(body),
      }
    ),
  answerMia: (pid: string, body: { question?: string; answer?: string; conversation_id?: string }) =>
    reqJson<ProjectState & { batch_delta: BatchDelta }>(`/api/projects/${pid}/mia/answer`, {
      method: "POST",
      headers: JSON_HDR,
      body: JSON.stringify(body),
    }),
  reviewRoofSub: (
    pid: string,
    body: {
      field: "mossiness" | "roof_condition";
      action: "confirm" | "override" | "dismiss" | "flag_conflict";
      value?: string;
      expected?: RoofSubInsight;
    }
  ) =>
    reqJson<ProjectState>(`/api/projects/${pid}/roof/review`, {
      method: "POST",
      headers: JSON_HDR,
      body: JSON.stringify(body),
    }),
  reviewItem: (pid: string, body: Record<string, unknown>) =>
    reqJson<ProjectState>(`/api/projects/${pid}/items/review`, {
      method: "POST",
      headers: JSON_HDR,
      body: JSON.stringify(body),
    }),
  confirmItems: (pid: string, items: ApiItem[]) =>
    reqJson<ProjectState>(`/api/projects/${pid}/items/confirm`, {
      method: "POST",
      headers: JSON_HDR,
      body: JSON.stringify(items.map((item) => ({
        action: "confirm", item_id: item.id, expected_version: item.version,
      }))),
    }),
  keepEstimates: (pid: string, batchId: string) =>
    reqJson<ProjectState>(`/api/projects/${pid}/review-queue/${batchId}/keep`, { method: "POST" }),
  discardRejectedPhoto: (pid: string, file: string) =>
    reqJson<ProjectState>(`/api/projects/${pid}/rejected-photos/${encodeURIComponent(file)}`, { method: "DELETE" }),
  followUp: (pid: string, key: string, deferred: boolean) =>
    reqJson<ProjectState>(`/api/projects/${pid}/follow-up`, {
      method: "POST", headers: JSON_HDR, body: JSON.stringify({ key, deferred }),
    }),
  linkPhotoEvidence: (pid: string, itemId: string, file: string) =>
    reqJson<ProjectState>(`/api/projects/${pid}/photo-assignment`, {
      method: "POST", headers: JSON_HDR,
      body: JSON.stringify({ item_id: itemId, file }),
    }),
  finishProject: (pid: string) =>
    reqJson<ProjectState>(`/api/projects/${pid}/finish`, {
      method: "POST",
    }),
  exportProject: (pid: string) => reqJson<Record<string, unknown>>(`/api/projects/${pid}/export`),
  demoPhotos: () => reqJson<DemoPhoto[]>("/api/demo-photos"),
  demoAddresses: () => reqJson<DemoAddress[]>("/api/demo-addresses"),
  demoTranscripts: () => reqJson<DemoTranscript[]>("/api/demo-transcripts"),
};

export const photoUrl = (file: string) => `/api/photos/${encodeURIComponent(file)}`;

export function toReviewStatus(it: ApiItem): ReviewStatus {
  if (it.status === "conflict") return "conflict";
  if (it.status === "missing") return "missing";
  if (it.status === "needs_human") return "needs_review";
  if (it.review_state === "confirmed_by_user" || it.review_state === "corrected_by_user") {
    return "human_confirmed";
  }
  const fromTranscript =
    it.added_by_lena || it.source_agent === "voice" ||
    it.evidence.some((e) => e.type === "transcript" || e.type === "voice_note");
  return fromTranscript ? "transcript_preliminary" : "ai_preliminary";
}

export function isHumanVerified(it: ApiItem): boolean {
  return it.review_state === "confirmed_by_user" || it.review_state === "corrected_by_user";
}

export function valueText(it: ApiItem): string {
  if (it.type === "Image" && it.status !== "filled") return "";
  const v = it.value;
  if (v == null || v === "") return "";
  if (typeof v === "string") return v;
  if (Array.isArray(v)) return v.join(", ");
  const n = Object.values(v).reduce((acc, files) => acc + files.length, 0);
  return n ? `${n} photo${n === 1 ? "" : "s"} attached` : "";
}

export function photosOf(it: ApiItem): string[] {
  if (it.type === "Image" && it.status !== "filled") return [];
  const v = it.value;
  if (v && typeof v === "object" && !Array.isArray(v)) {
    return [...new Set(Object.values(v).flat())];
  }
  return [];
}

/** Deduplicates identical fields that repeat across PV & Heat pump grid blocks in checklist_items */
export function uniqueByTitle(items: ApiItem[]): ApiItem[] {
  const seen = new Set<string>();
  return items.filter((i) => (seen.has(i.title) ? false : (seen.add(i.title), true)));
}

/** Extract a crisp 1-tap suggestion from confidence-gated AI/Maps notes when item.value is null */
export function extractSuggestion(it: ApiItem): string | undefined {
  if (it.value != null && it.value !== "") return undefined;
  const note = it.note ?? "";
  const cand = /AI candidate:\s*'([^']+)'/i.exec(note) || /Map suggestion:\s*'([^']+)'/i.exec(note);
  if (cand) return cand[1].replace(/\n+/g, " · ").slice(0, 80);
  const kwp = /at most about ([0-9.]+\s*kWp)/i.exec(note);
  if (kwp) return `~${kwp[1]}`;
  return undefined;
}

/** Parse crosscheck or roof multi-source disagreement strings into visual side-by-side VS cards */
export function parseConflictChoices(it: ApiItem): [ConflictChoice, ConflictChoice] | undefined {
  if (it.status !== "conflict") return undefined;
  const note = it.note ?? "";

  // Case A: crosscheck format -> "electrical says 'A'; voice says 'B'"
  const out: ConflictChoice[] = [];
  const re = /(\w+) says (\[[^\]]*\]|'[^']*'|"[^"]*")/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(note))) {
    let val = m[2];
    val = val.startsWith("[") ? val.slice(1, -1).replace(/'/g, "") : val.slice(1, -1);
    const src = m[1];
    out.push({
      sourceLabel:
        src === "lena" ? "Lena"
          : src === "voice" || src === "transcript"
          ? "Transcript"
          : src === "site_geo" || src === "geo"
          ? "Maps"
          : src === "roof"
          ? "Roof AI"
          : src === "electrical"
          ? "Electrical AI"
          : "Photo AI",
      sourceType:
        src === "lena" || src === "voice" || src === "transcript"
          ? "transcript"
          : src === "site_geo" || src === "geo"
          ? "maps"
          : "photo",
      value: val,
    });
  }
  if (out.length >= 2) {
    const lena = out.find((choice) => choice.sourceLabel === "Lena");
    return [out[0], out[0].sourceLabel !== "Lena" && lena ? lena : out[1]];
  }

  // Case B: roof agent format -> "Photo shows 'X' (90%), but voice note mentions 'Y'"
  const rm = /Photo shows '([^']+)'[^,]*,\s*but voice note mentions '([^']+)'/i.exec(note);
  if (rm) {
    return [
      { sourceLabel: "Photo AI", sourceType: "photo", value: rm[1] },
      { sourceLabel: "Voice Note", sourceType: "transcript", value: rm[2] },
    ];
  }

  return undefined;
}
