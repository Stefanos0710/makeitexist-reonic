import type {
  RoofHealth,
  RoofPreset,
  RoofTileAnalysisResponse,
} from "../components/roof/roofTypes";

export async function fetchRoofHealth(): Promise<RoofHealth | null> {
  try {
    const res = await fetch("/api/health");
    if (!res.ok) return null;
    return (await res.json()) as RoofHealth;
  } catch {
    return null;
  }
}

export async function fetchRoofPresets(): Promise<RoofPreset[]> {
  try {
    const res = await fetch("/api/roof-tile/presets");
    if (!res.ok) return [];
    return (await res.json()) as RoofPreset[];
  } catch {
    return [];
  }
}

export async function analyzeRoofLive(params: {
  file?: File | null;
  presetId?: string | null;
  transcript?: string | null;
}): Promise<RoofTileAnalysisResponse> {
  const form = new FormData();
  if (params.file) {
    form.append("photo", params.file);
  }
  if (params.presetId) {
    form.append("preset_id", params.presetId);
  }
  if (params.transcript && params.transcript.trim()) {
    form.append("transcript", params.transcript.trim());
  }

  const res = await fetch("/api/roof-tile/analyze", {
    method: "POST",
    body: form,
  });

  if (!res.ok) {
    let detail = `HTTP ${res.status}`;
    try {
      const data = await res.json();
      if (data?.detail) detail = String(data.detail);
    } catch {
      // ignore non-JSON body
    }
    throw new Error(detail);
  }

  return (await res.json()) as RoofTileAnalysisResponse;
}
