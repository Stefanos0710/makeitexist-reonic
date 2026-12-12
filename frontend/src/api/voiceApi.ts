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

export interface PullResult {
  conversation_id: string;
  items: ChecklistItemData[];
  unanswered: string[];
  turns: number;
}

export class VoiceApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

/** Pull a finished call in. ElevenLabs needs a few seconds after hang-up (HTTP 202): retry until it's ready. */
export async function pullAgentCall(visit = VOICE_VISIT_DEFAULT, conversationId?: string): Promise<PullResult> {
  for (let attempt = 0; attempt < 8; attempt++) {
    const r = await fetch("/api/voice/pull", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ visit, conversation_id: conversationId ?? null }),
    });
    if (r.status === 202) {
      await new Promise((ok) => setTimeout(ok, 3000));
      continue;
    }
    if (!r.ok) {
      let detail = r.statusText;
      try {
        detail = (await r.json()).detail ?? detail;
      } catch {
        /* keep statusText */
      }
      throw new VoiceApiError(r.status, String(detail));
    }
    return r.json() as Promise<PullResult>;
  }
  throw new VoiceApiError(504, "The call is still being processed — try “Pull in last call” in a moment.");
}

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

/** Consultant voice note -> ElevenLabs Scribe -> voice agent -> changed checklist rows (evidence "Voice note"). */
export async function uploadVoiceNote(audio: Blob, visit = VOICE_VISIT_DEFAULT): Promise<{ text: string; items: ChecklistItemData[] }> {
  const form = new FormData();
  form.append("visit", visit);
  form.append("audio", audio, `note.${audio.type.includes("mp4") ? "m4a" : audio.type.includes("ogg") ? "ogg" : "webm"}`);
  const r = await fetch("/api/voice/note", { method: "POST", body: form });
  if (!r.ok) {
    let detail = r.statusText;
    try {
      detail = (await r.json()).detail ?? detail;
    } catch {
      /* keep statusText */
    }
    throw new VoiceApiError(r.status, String(detail));
  }
  return r.json();
}

/** Typed note (noisy place): same path as a voice note, evidence "Typed note". */
export async function sendTextNote(text: string, visit = VOICE_VISIT_DEFAULT): Promise<{ text: string; items: ChecklistItemData[] }> {
  const r = await fetch("/api/voice/text", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ visit, text }),
  });
  if (!r.ok) {
    let detail = r.statusText;
    try {
      detail = (await r.json()).detail ?? detail;
    } catch {
      /* keep statusText */
    }
    throw new VoiceApiError(r.status, String(detail));
  }
  return r.json();
}
