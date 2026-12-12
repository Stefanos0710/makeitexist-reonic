import React, { useEffect, useRef, useState } from "react";
import {
  Camera,
  CheckCircle,
  Microphone,
  MicrophoneSlash,
  PaperPlaneRight,
  PhoneCall,
  PhoneDisconnect,
  Warning,
} from "@phosphor-icons/react";
import { VoiceConversation } from "@elevenlabs/client";
import { Button, ReviewSheet } from "../../design-system";
import { copilotApi, type ProjectState } from "../../api/copilotApi";

/** One photo task from GET /api/projects/{pid}/guide/state (copilot/agents/voice/guide.py). */
export interface GuideSlot {
  item_id: string;
  part_id: string;
  title: string;
  stop_name: string;
  why: string;
  how: string;
  status: "open" | "retake" | "done";
  issues_text: string[];
  required?: boolean;
}
interface GuideState {
  slots: GuideSlot[];
  next: GuideSlot | null;
  route: string[];
  progress: { photos_done: number; photos_total: number; retakes: number; open_items: number };
  open_items: { title: string; status: string }[];
}
type Role = "sales" | "home";
type Lang = "en" | "de";
interface Line { who: "agent" | "user" | "app"; text: string }

/** Demo photos (the team's generated test photos — never Reonic photos) per slot: bad first, then good. */
export const DEMO_PHOTOS: Record<string, { bad?: string; good?: string }> = {
  "Photo of meter 1.8.0 (readable meter number and reading)": { bad: "syn_meter_thumb_over_display.jpg", good: "syn_meter_digital_readable.jpg" },
  "Photo of meter 2.8.0 (readable meter number and reading)": { good: "syn_meter_feed_in_2_8_0.jpg" },
  "Photos of the meter cabinet": { bad: "syn_cabinet_too_dark.jpg", good: "syn_cabinet_old_metal_no_rcd.jpg" },
  "Photo of the service connection box": { good: "syn_hak_3x63_readable.jpg" },
  "Photos of the current heating system": { good: "syn_oil_boiler_with_tank.jpg" },
  "Location of the new heat pump's indoor unit": { good: "syn_hp_indoor_with_tank.jpg" },
};

const j = async <T,>(r: Response): Promise<T> => {
  if (!r.ok) throw new Error((await r.text()) || r.statusText);
  return r.json() as Promise<T>;
};

interface GuideSheetProps {
  open: boolean;
  project: ProjectState;
  /** a photo for this slot was just uploaded and analysed (bump n each time) */
  photoEvent: { itemId: string; n: number } | null;
  onCompact: () => void;
  onLiveChange: (live: boolean) => void;
  onOpenCamera: (slot: GuideSlot) => void;
  onDemoPhoto: (slot: GuideSlot, file: string) => void;
  onProjectUpdate: (next: ProjectState) => void;
}

/**
 * LENA AS ON-SITE GUIDE: one live voice session that walks the salesperson or homeowner through the photo slots
 * (what / why / how), opens the camera, reacts to blurry or wrong photos, stores spoken facts as notes, and
 * summarises notes + gaps + next steps. Photos go through the team's normal /ingest pipeline.
 */
export const GuideSheet: React.FC<GuideSheetProps> = ({
  open, project, photoEvent, onCompact, onLiveChange, onOpenCamera, onDemoPhoto, onProjectUpdate,
}) => {
  const pid = project.id;
  const [role, setRole] = useState<Role>("sales");
  const [lang, setLang] = useState<Lang>(navigator.language?.toLowerCase().startsWith("de") ? "de" : "en");
  const [guide, setGuide] = useState<GuideState | null>(null);
  const [current, setCurrent] = useState<GuideSlot | null>(null);
  const [state, setState] = useState<"idle" | "connecting" | "live" | "ended" | "error">("idle");
  const [lines, setLines] = useState<Line[]>([]);
  const [speaking, setSpeaking] = useState(false);
  const [muted, setMuted] = useState(false);
  const [reply, setReply] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [summary, setSummary] = useState<{ summary: string; missing: string[]; next_steps: string[] } | null>(null);
  const conv = useRef<VoiceConversation | null>(null);
  const starting = useRef(false);
  const guideRef = useRef<GuideState | null>(null);
  guideRef.current = guide;

  const say = (who: Line["who"], text: string) => setLines((p): Line[] => [...p, { who, text }].slice(-6));

  const refresh = async () => {
    const g = await fetch(`/api/projects/${pid}/guide/state?role=${role}&lang=${lang}`).then((r) => j<GuideState>(r));
    setGuide(g);
    setCurrent((c) => (c ? g.slots.find((s) => s.item_id === c.item_id) ?? g.next : g.next));
    return g;
  };

  useEffect(() => {
    if (open) void refresh().catch(() => setError("Guide API not reachable — is the backend running?"));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, role, lang, project.revision]);

  // end the call if the screen goes away (mic + socket never stay open)
  useEffect(() => () => { void conv.current?.endSession(); conv.current = null; }, []);

  // a photo for a slot was analysed → tell Lena (messages starting with [app] are from the app, not the person)
  useEffect(() => {
    if (!photoEvent) return;
    (async () => {
      try {
        const r = await fetch(`/api/projects/${pid}/guide/slot/${encodeURIComponent(photoEvent.itemId)}?role=${role}&lang=${lang}`)
          .then((x) => j<GuideSlot & { message: string }>(x));
        say("app", r.message);
        setCurrent(r);
        await refresh();
        conv.current?.sendUserMessage(`[app] ${r.message}`);
      } catch {
        say("app", lang === "de" ? "Foto hochgeladen, Ergebnis kommt gleich." : "Photo uploaded — result coming.");
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [photoEvent?.n]);

  const progressText = (g: GuideState) =>
    JSON.stringify({
      next: g.next && { id: g.next.item_id, title: g.next.title, status: g.next.status, how: g.next.how },
      photos_done: g.progress.photos_done, photos_total: g.progress.photos_total, retakes: g.progress.retakes,
      open_photo_tasks: g.slots.filter((s) => s.status !== "done").slice(0, 8)
        .map((s) => `[${s.item_id}] ${s.title} (${s.stop_name}, ${s.status})`),
      open_information: g.open_items.slice(0, 8).map((i) => `${i.title} (${i.status})`),
    });

  const start = async () => {
    if (starting.current || conv.current) return;
    starting.current = true;
    setError(null);
    setLines([]);
    setSummary(null);
    setMuted(false);
    setState("connecting");
    try {
      const s = await fetch(`/api/projects/${pid}/guide/session?role=${role}&lang=${lang}`)
        .then((r) => j<{ agent_id: string; variables: Record<string, string> }>(r));
      const c = await VoiceConversation.startSession({
        agentId: s.agent_id,
        connectionType: "websocket",
        dynamicVariables: s.variables,
        ...(lang === "de" ? { overrides: { agent: { language: "de" } } } : {}),
        clientTools: {
          get_progress: async () => progressText(guideRef.current ?? (await refresh())),
          open_camera: async ({ item_id }: { item_id: string }) => {
            const g = guideRef.current ?? (await refresh());
            const slot = g.slots.find((x) => x.item_id === item_id) ?? g.next;
            if (!slot) return "No open photo task with that id. Call get_progress.";
            setCurrent(slot);
            onOpenCamera(slot);
            return `Camera is open for "${slot.title}". Wait for the [app] message with the photo result.`;
          },
          add_note: async ({ text }: { text: string }) => {
            say("app", (lang === "de" ? "Notiert: " : "Noted: ") + text);
            const next = await copilotApi.ingestVoice(pid, { voice_note: text });
            onProjectUpdate(next);
            const changed = next.batch_delta?.affected_item_ids?.length ?? 0;
            return changed ? `Saved. ${changed} checklist item(s) updated.` : "Saved as a note (no checklist field matched).";
          },
          summarize_notes: async () => {
            const r = await fetch(`/api/projects/${pid}/guide/summary`, {
              method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ role, lang }),
            }).then((x) => j<{ summary: string; missing: string[]; next_steps: string[] }>(x));
            setSummary(r);
            return JSON.stringify(r);
          },
        },
        onConnect: () => { setState("live"); onLiveChange(true); },
        onDisconnect: () => { conv.current = null; setState("ended"); onLiveChange(false); },
        onError: (m: unknown) => setError(String((m as { message?: string })?.message ?? m)),
        onModeChange: ({ mode }: { mode: string }) => setSpeaking(mode === "speaking"),
        onMessage: ({ message, source }: { message: string; source: string }) => {
          if (source !== "ai" && message.startsWith("[app]")) return;   // already shown as an app line
          say(source === "ai" ? "agent" : "user", message);
        },
      } as Parameters<typeof VoiceConversation.startSession>[0]);
      conv.current = c as VoiceConversation;
    } catch (e) {
      const denied = ["NotAllowedError", "PermissionDeniedError"].includes((e as { name?: string })?.name ?? "");
      setError(denied ? "Allow the microphone for this page and tap again." : `Could not start the guide: ${(e as Error).message}`);
      setState("error");
      conv.current = null;
    } finally {
      starting.current = false;
    }
  };

  const end = async () => {
    try { await conv.current?.endSession(); } finally { conv.current = null; setState("ended"); onLiveChange(false); }
  };

  const sendReply = () => {
    const t = reply.trim();
    if (!t || !conv.current) return;
    conv.current.sendUserMessage(t);
    say("user", t);
    setReply("");
  };

  const live = state === "live";
  const g = guide;
  const pct = g && g.progress.photos_total ? Math.round((100 * g.progress.photos_done) / g.progress.photos_total) : 0;
  const demo = current ? DEMO_PHOTOS[current.title] : undefined;
  const T = lang === "de"
    ? { title: "Mit Lena durchs Haus", start: "Rundgang starten", end: "Beenden", open: "Kamera öffnen", why: "Warum", how: "So geht's",
        sales: "Ich bin Vertrieb", home: "Ich bin Eigentümer", photos: "Fotos", retake: "Neu aufnehmen", done: "Erledigt", next: "Als Nächstes" }
    : { title: "Walk the house with Lena", start: "Start the walk-through", end: "End", open: "Open camera", why: "Why", how: "How",
        sales: "I'm the salesperson", home: "I'm the homeowner", photos: "Photos", retake: "Retake", done: "Done", next: "Next" };

  return (
    <ReviewSheet
      open={open}
      eyebrow={`Lena · ${lang === "de" ? "Deutsch" : "English"}${live ? (speaking ? " · speaking" : " · listening") : ""}`}
      title={T.title}
      subtitle={g ? `${T.photos} ${g.progress.photos_done}/${g.progress.photos_total} · ${g.route.join(" → ")}` : undefined}
      onCompactToToast={onCompact}
      footer={
        <div className="flex w-full flex-wrap items-center gap-2">
          {live ? (
            <>
              <Button variant="outline" leftIcon={muted ? <MicrophoneSlash size={18} weight="bold" /> : <Microphone size={18} weight="bold" />}
                onClick={() => { const m = !muted; setMuted(m); conv.current?.setMicMuted(m); }}>
                {muted ? "Unmute" : "Mute"}
              </Button>
              <Button variant="danger" className="ml-auto" leftIcon={<PhoneDisconnect size={18} weight="bold" />} onClick={end}>
                {T.end}
              </Button>
            </>
          ) : (
            <Button variant="primary" fullWidth leftIcon={<PhoneCall size={18} weight="bold" />} onClick={start} disabled={state === "connecting"}>
              {state === "connecting" ? "…" : T.start}
            </Button>
          )}
        </div>
      }
    >
      <div className="space-y-3 py-1">
        {!live && state !== "connecting" && (
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant={role === "sales" ? "primary" : "outline"} onClick={() => setRole("sales")}>{T.sales}</Button>
            <Button size="sm" variant={role === "home" ? "primary" : "outline"} onClick={() => setRole("home")}>{T.home}</Button>
            <span className="mx-1" />
            {(["en", "de"] as Lang[]).map((l) => (
              <Button key={l} size="sm" variant={lang === l ? "primary" : "outline"} onClick={() => setLang(l)}>
                {l === "en" ? "English" : "Deutsch"}
              </Button>
            ))}
          </div>
        )}

        {g && (
          <div className="flex items-center gap-3">
            <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-[#E6ECFF]">
              <div className="h-full rounded-full bg-[#16A34A] transition-all duration-500" style={{ width: `${pct}%` }} />
            </div>
            <span className="text-xs font-extrabold text-[#13288A]">{g.progress.photos_done}/{g.progress.photos_total}</span>
            {g.progress.retakes > 0 && <span className="text-xs font-extrabold text-[#DC2626]">{g.progress.retakes} {T.retake}</span>}
          </div>
        )}

        {current && (
          <div className={`space-y-2 rounded-2xl border-2 p-3 ${current.status === "retake" ? "border-[#F8B4B4] bg-[#FEE8E8]" : current.status === "done" ? "border-[#BBF7D0] bg-[#F0FDF4]" : "border-[#C7D4F5] bg-[#F2F5FC]"}`}>
            <div className="flex items-center gap-2 text-[#071B71]">
              {current.status === "retake" ? <Warning size={18} weight="bold" className="text-[#DC2626]" />
                : current.status === "done" ? <CheckCircle size={18} weight="bold" className="text-[#16A34A]" />
                : <Camera size={18} weight="bold" />}
              <span className="text-xs font-extrabold tracking-wide text-[#586A9C] uppercase">{T.next} · {current.stop_name}</span>
            </div>
            <p className="text-sm font-extrabold text-[#071B71]">{current.title}</p>
            {current.status === "retake" && current.issues_text.length > 0 && (
              <p className="text-xs font-extrabold text-[#991B1B]">{current.issues_text.join(", ")}</p>
            )}
            <p className="text-xs font-bold text-[#586A9C]"><b>{T.why}:</b> {current.why}</p>
            <p className="text-xs font-bold text-[#071B71]"><b>{T.how}:</b> {current.how}</p>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="primary" leftIcon={<Camera size={16} weight="bold" />} onClick={() => onOpenCamera(current)}>{T.open}</Button>
              {demo?.bad && <Button size="sm" variant="outline" onClick={() => onDemoPhoto(current, demo.bad!)}>Demo: bad photo</Button>}
              {demo?.good && <Button size="sm" variant="outline" onClick={() => onDemoPhoto(current, demo.good!)}>Demo: good photo</Button>}
            </div>
          </div>
        )}

        {g && (
          <div className="flex flex-wrap gap-1.5" aria-label="All photo tasks">
            {g.slots.map((sl) => (
              <button key={sl.item_id} type="button" onClick={() => setCurrent(sl)}
                className={`rounded-full border-2 px-2.5 py-1 text-[11px] font-extrabold transition ${
                  current?.item_id === sl.item_id ? "border-[#13288A] bg-[#13288A] text-white"
                    : sl.status === "done" ? "border-[#BBF7D0] bg-[#F0FDF4] text-[#166534]"
                    : sl.status === "retake" ? "border-[#F8B4B4] bg-[#FEE8E8] text-[#991B1B]"
                    : "border-[#C7D4F5] bg-white text-[#13288A]"}`}>
                {sl.status === "done" ? "✓ " : sl.status === "retake" ? "! " : ""}{sl.title.replace(/ \(readable meter number and reading\)/, "")}
              </button>
            ))}
          </div>
        )}

        <div className="space-y-2" aria-live="polite">
          {lines.map((l, i) => (
            <div key={i} className={`max-w-[90%] rounded-2xl border-2 px-3 py-2 text-sm font-bold ${
              l.who === "agent" ? "border-[#C7D4F5] bg-white text-[#071B71]"
                : l.who === "app" ? "mx-auto border-dashed border-[#C7D4F5] bg-[#F2F5FC] text-[#13288A] text-xs"
                : "ml-auto border-[#FFC043] bg-[#FFF6DC] text-[#071B71]"}`}>
              {l.who !== "app" && <span className="mb-0.5 block text-[10px] font-extrabold tracking-wide text-[#586A9C] uppercase">{l.who === "agent" ? "Lena" : "You"}</span>}
              {l.text}
            </div>
          ))}
        </div>

        {summary && (
          <div className="space-y-1.5 rounded-2xl border-2 border-[#C7D4F5] bg-white p-3 text-[#071B71]">
            <p className="text-xs font-extrabold tracking-wide text-[#586A9C] uppercase">{lang === "de" ? "Zusammenfassung" : "Summary"}</p>
            <p className="text-sm font-bold">{summary.summary}</p>
            {summary.next_steps.length > 0 && (
              <ul className="list-disc pl-5 text-xs font-bold">{summary.next_steps.map((s, i) => <li key={i}>{s}</li>)}</ul>
            )}
          </div>
        )}

        {live && (
          <div className="flex items-center gap-2">
            <label htmlFor="guide-reply" className="sr-only">Type instead of speaking</label>
            <input id="guide-reply" value={reply} maxLength={500}
              onChange={(e) => { setReply(e.target.value); conv.current?.sendUserActivity(); }}
              onKeyDown={(e) => e.key === "Enter" && sendReply()}
              placeholder={lang === "de" ? "Zu laut? Antwort tippen…" : "Too noisy? Type your answer…"}
              className="h-11 min-w-0 flex-1 rounded-xl border-2 border-[#C7D4F5] bg-white px-3 text-sm font-bold text-[#071B71] placeholder:text-[#586A9C] focus:border-[#13288A] focus:outline-none" />
            <Button size="sm" variant="primary" leftIcon={<PaperPlaneRight size={16} weight="bold" />} onClick={sendReply} disabled={!reply.trim()}>Send</Button>
          </div>
        )}

        {error && <p className="rounded-xl border-2 border-[#F8B4B4] bg-[#FEE8E8] px-3 py-2 text-xs font-extrabold text-[#991B1B]">{error}</p>}
      </div>
    </ReviewSheet>
  );
};
