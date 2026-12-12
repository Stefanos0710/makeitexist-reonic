import type {
  CardDecision,
  ConfirmDecisionsResponse,
  DemoPreset,
  HealthResponse,
  RoofTileAnalysisResponse,
} from "./types";

const API_BASE = "";

export async function fetchHealth(): Promise<HealthResponse> {
  const res = await fetch(`${API_BASE}/api/health`);
  if (!res.ok) {
    throw new Error(`Health check failed (${res.status})`);
  }
  return res.json();
}

export async function fetchPresets(): Promise<DemoPreset[]> {
  const res = await fetch(`${API_BASE}/api/roof-tile/presets`);
  if (!res.ok) {
    throw new Error(`Failed to load presets (${res.status})`);
  }
  return res.json();
}

export async function analyzeRoofTiles(params: {
  photoFile?: File | null;
  transcript?: string;
  presetId?: string | null;
}): Promise<RoofTileAnalysisResponse> {
  const form = new FormData();
  if (params.photoFile) {
    form.append("photo", params.photoFile);
  }
  if (params.transcript && params.transcript.trim()) {
    form.append("transcript", params.transcript.trim());
  }
  if (params.presetId) {
    form.append("preset_id", params.presetId);
  }

  const res = await fetch(`${API_BASE}/api/roof-tile/analyze`, {
    method: "POST",
    body: form,
  });

  if (!res.ok) {
    let detail = `Analysis failed (${res.status})`;
    try {
      const errBody = await res.json();
      if (errBody?.detail) detail = String(errBody.detail);
    } catch {
      // ignore json parse failure
    }
    throw new Error(detail);
  }
  return res.json();
}

export async function confirmDecisions(
  analysis: RoofTileAnalysisResponse,
  decisions: CardDecision[]
): Promise<ConfirmDecisionsResponse> {
  const res = await fetch(`${API_BASE}/api/roof-tile/confirm`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ analysis, decisions }),
  });

  if (!res.ok) {
    let detail = `Confirmation failed (${res.status})`;
    try {
      const errBody = await res.json();
      if (errBody?.detail) detail = String(errBody.detail);
    } catch {
      // ignore
    }
    throw new Error(detail);
  }
  return res.json();
}
