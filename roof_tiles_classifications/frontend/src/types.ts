export type CardId = "tile_type" | "mossiness" | "roof_condition";

export type ChecklistStatus = "filled" | "missing" | "conflict" | "needs_human";

export type ReviewState =
  | "ai_estimate"
  | "confirmed_by_user"
  | "corrected_by_user"
  | "skipped_by_user"
  | "needs_retake"
  | "missing";

export type FlagLevel = "low" | "medium" | "high" | "critical";

export interface EvidenceItem {
  type: "photo" | "transcript" | "maps" | "user";
  ref: string;
  quote?: string | null;
}

export interface ChecklistItemResult {
  item_id: string;
  part_id?: string | null;
  item_key: string;
  title: string;
  value: string | string[] | null;
  status: ChecklistStatus;
  review_state: ReviewState;
  confidence: number;
  evidence: EvidenceItem[];
  note: string;
}

export interface PlannerFlag {
  id: string;
  level: FlagLevel;
  category:
    | "asbestos"
    | "damage"
    | "moss"
    | "conflict"
    | "photo_quality"
    | "missing_evidence";
  title: string;
  text: string;
}

export interface ConflictDetails {
  photo_value: string;
  transcript_value: string;
  transcript_quote?: string | null;
  transcript_speaker?: string | null;
  resolution_hint: string;
}

export interface InteractiveCard {
  card_id: CardId;
  item_id: string;
  title: string;
  subtitle: string;
  options: string[];
  ai_suggested_value: string | null;
  preselected_value: string | null;
  top_candidates: string[];
  confidence: number;
  can_one_tap_confirm: boolean;
  status: ChecklistStatus;
  review_state: ReviewState;
  reasoning: string;
  visual_cues: string[];
  evidence: EvidenceItem[];
  conflict?: ConflictDetails | null;
  missing_reason?: string | null;
}

export interface AsbestosAlert {
  triggered: boolean;
  confidence: number;
  title: string;
  message: string;
}

export interface PipelineTrace {
  model_vision: string;
  model_text: string;
  confidence_threshold: number;
  stages_executed: string[];
  latency_ms: number;
  gatekeeper?: Record<string, unknown> | null;
  tile_specialist?: Record<string, unknown> | null;
  condition_specialist?: Record<string, unknown> | null;
  transcript_extractor?: Record<string, unknown> | null;
}

export interface RoofTileAnalysisResponse {
  analysis_id: string;
  photo_filename?: string | null;
  gatekeeper_blocked: boolean;
  gatekeeper_message?: string | null;
  asbestos_alert: AsbestosAlert;
  cards: InteractiveCard[];
  checklist_items: ChecklistItemResult[];
  flags: PlannerFlag[];
  pipeline_trace: PipelineTrace;
}

export interface CardDecision {
  card_id: CardId;
  action: "confirm" | "override" | "skip" | "cant_tell";
  selected_value?: string | null;
}

export interface ConfirmDecisionsResponse {
  analysis_id: string;
  checklist_items: ChecklistItemResult[];
  flags: PlannerFlag[];
  summary_notes: string;
  confirmed_count: number;
  corrected_count: number;
  ai_estimate_count: number;
  needs_human_count: number;
}

export interface DemoPreset {
  id: string;
  label: string;
  badge: string;
  description: string;
  photo_filename?: string | null;
  photo_url?: string | null;
  transcript?: string | null;
  expected_highlight: string;
}

export interface HealthResponse {
  status: string;
  api_key_configured: boolean;
  vision_model: string;
  text_model: string;
  confidence_threshold: number;
}
