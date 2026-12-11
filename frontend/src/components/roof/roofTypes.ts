export type CardId = "tile_type" | "mossiness" | "roof_condition";

export interface RoofPreset {
  id: string;
  label: string;
  badge?: string;
  description: string;
  photo_filename?: string | null;
  photo_url?: string | null;
  transcript?: string | null;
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
  ai_suggested_value?: string | null;
  preselected_value?: string | null;
  top_candidates: string[];
  confidence: number;
  can_one_tap_confirm: boolean;
  status: "filled" | "missing" | "conflict" | "needs_human";
  review_state: "ai_estimate" | "confirmed_by_user" | "corrected_by_user" | "needs_human";
  reasoning: string;
  visual_cues: string[];
  conflict?: ConflictDetails | null;
  missing_reason?: string | null;
}

export interface PlannerFlag {
  id: string;
  level: "high" | "medium" | "low";
  category: string;
  title: string;
  text: string;
}

export interface AsbestosAlert {
  triggered: boolean;
  confidence: number;
  title: string;
  message: string;
}

export interface RoofTileAnalysisResponse {
  analysis_id: string;
  photo_filename?: string | null;
  gatekeeper_blocked: boolean;
  gatekeeper_message?: string | null;
  asbestos_alert: AsbestosAlert;
  cards: InteractiveCard[];
  flags: PlannerFlag[];
  pipeline_trace: {
    model_vision: string;
    model_text: string;
    confidence_threshold: number;
    stages_executed: string[];
    latency_ms: number;
  };
}

export interface RoofHealth {
  status: string;
  api_key_configured: boolean;
  vision_model: string;
  text_model: string;
  confidence_threshold: number;
}
