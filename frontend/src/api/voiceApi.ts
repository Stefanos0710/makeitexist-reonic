// Voice agent API (copilot/agents/voice/api.py, port 8001; proxied by vite at /api/voice and /app/static).
import type { ChecklistItemData } from "../types/visit";

export const VOICE_VISIT_DEFAULT = "transcript-1";

async function j<T>(res: Response): Promise<T> {
  if (!res.ok) throw new Error((await res.text()) || res.statusText);
  return res.json() as Promise<T>;
}

export interface VoiceAnalysis {
  visit: string;
  items: ChecklistItemData[];
  flags: { level: string; text: string }[];
}

export const analyzeTranscript = (visit = VOICE_VISIT_DEFAULT) =>
  fetch("/api/voice/analyze", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ visit }),
  }).then((r) => j<VoiceAnalysis>(r));

export const miaLink = (visit = VOICE_VISIT_DEFAULT) =>
  fetch(`/api/voice/mia?visit=${encodeURIComponent(visit)}&back=${encodeURIComponent(location.origin + location.pathname)}`)
    .then((r) => j<{ url: string; open_questions?: string }>(r));

export const pullAgentCall = (visit = VOICE_VISIT_DEFAULT, conversationId?: string) =>
  fetch("/api/voice/pull", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ visit, conversation_id: conversationId ?? null }),
  }).then((r) => j<{ conversation_id: string; items: ChecklistItemData[]; unanswered: string[]; turns: number }>(r));

export interface HouseLinks {
  video: string;
  video_fullscreen: string;
  before_after: string | null;
  model3d: string;
}

export const houseLinks = (visit = VOICE_VISIT_DEFAULT) =>
  fetch(`/api/voice/house?visit=${encodeURIComponent(visit)}`).then((r) => j<HouseLinks>(r));

export interface VoiceSession {
  agent_id: string;
  name: string;
  variables: Record<string, string>;
  open?: string;
}

export const voiceSession = (visit = VOICE_VISIT_DEFAULT) =>
  fetch(`/api/voice/session?visit=${encodeURIComponent(visit)}`).then((r) => j<VoiceSession>(r));
