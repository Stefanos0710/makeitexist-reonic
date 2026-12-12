import React, { useEffect, useRef, useState } from "react";
import {
  Camera,
  CheckCircle,
  Microphone,
  MicrophoneSlash,
  PaperPlaneRight,
  PhoneCall,
  PhoneDisconnect,
  PlayCircle,
  Warning,
} from "@phosphor-icons/react";
import { VoiceConversation } from "@elevenlabs/client";
import { Button, ReviewSheet } from "../../design-system";
import type { ProjectState } from "../../api/copilotApi";

/** One photo task from GET /api/projects/{pid}/guide/state (copilot/agents/voice/guide.py). */
export interface GuideSlot {
  item_id: string;
  part_id: string;
  title: string;
  label?: string;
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
  "Scaffolding area": { bad: "syn_scaffolding_blurry.jpg", good: "syn_scaffolding_wall.jpg" },
  "Heat pump location outdoors": { good: "syn_hp_location_garden.jpg" },
  "Wall penetration, outside": { good: "syn_wall_outside.jpg" },
  "Photos of the roof surfaces": { bad: "syn_roof_blurry.jpg", good: "syn_roof_side.jpg" },
  "Photo of a roof tile": { good: "syn_roof_tile.jpg" },
  "Photos of the solar thermal system": { good: "syn_solar_thermal.jpg" },
  "Photos of the current heating system": { good: "syn_oil_boiler_with_tank.jpg" },
  "Location of the new heat pump's indoor unit": { good: "syn_hp_indoor_with_tank.jpg" },
  "Wall penetration, inside": { good: "syn_wall_inside.jpg" },
  "Photo of the service connection box": { good: "syn_hak_3x63_readable.jpg" },
  "Photos of the meter cabinet": { bad: "syn_cabinet_too_dark.jpg", good: "syn_cabinet_old_metal_no_rcd.jpg" },
  "Photo of meter 1.8.0 (readable meter number and reading)": { bad: "syn_meter_thumb_over_display.jpg", good: "syn_meter_digital_readable.jpg" },
  "Photo of meter 2.8.0 (readable meter number and reading)": { good: "syn_meter_feed_in_2_8_0.jpg" },
  "Photo or file of the power of attorney": { good: "syn_power_of_attorney.jpg" },
};

/** Lines the simulated homeowner (Roger, ElevenLabs voice) says in "Simulate a visit", in order. */
const SIM_LINES: Record<"en" | "de", { start: string; hak: string; bye: string }> = {
  en: { start: "I'm ready. Let's start outside, then the roof, then the basement.",
        hak: "Wait, what is the house connection box exactly? Should I open it?",
        bye: "That was everything, thanks for your help. Goodbye!" },
  de: { start: "Ich bin bereit. Fangen wir draußen an, dann das Dach, dann der Keller.",
        hak: "Moment, was ist eigentlich der Hausanschlusskasten? Soll ich den öffnen?",
        bye: "Das war alles, danke für die Hilfe. Auf Wiederhören!" },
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
}

/**
 * LENA AS ON-SITE GUIDE: one live voice session that walks the salesperson or homeowner through the photo slots
 * (what / why / how), opens the camera and asks for a retake when a photo is blurry, dark, covered or wrong.
 * Guide only (no analysis). Photos go through the team's normal /ingest pipeline.
 */
export const GuideSheet: React.FC<GuideSheetProps> = ({
  open, project, photoEvent, onCompact, onLiveChange, onOpenCamera, onDemoPhoto,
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
  const conv = useRef<VoiceConversation | null>(null);
  const starting = useRef(false);
  const guideRef = useRef<GuideState | null>(null);
  guideRef.current = guide;
  // SIMULATION: Roger's voice is the microphone, a simulated camera "takes" demo photos when Lena calls open_camera
  const sim = useRef<{ ctx: AudioContext; dest: MediaStreamAudioDestinationNode; restore: () => void; line: number;
    shots: Record<string, number>; total: number; busy: boolean; timer?: number; started?: boolean; askedHak?: boolean;
    bye?: boolean; camOpen?: boolean } | null>(null);
  const speakingRef = useRef(false);
  const lastEnd = useRef(0);                       // no accidental restart right after a call ends
  const [simCam, setSimCam] = useState<{ title: string; file: string | null; flash: boolean;
    checking?: boolean; verdict?: "done" | "retake" | "open"; issues?: string[] } | null>(null);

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
        if (sim.current) {                             // simulation: the verdict on the camera screen first
          setSimCam((c) => c && { ...c, checking: false, verdict: r.status, issues: r.issues_text });
          await new Promise((res) => window.setTimeout(res, 2600));
          setSimCam(null);
          sim.current.camOpen = false;
        }
        conv.current?.sendUserMessage(`[app] ${r.message}`);
        if (sim.current) sim.current.busy = false;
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

  /** Roger says one line into the call (and out of the speakers so you hear him). */
  const rogerSay = async (text: string) => {
    const s = sim.current;
    if (!s) return;
    s.busy = true;
    try {
      const buf = await fetch("/api/guide/demo/say", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text }) }).then((r) => r.arrayBuffer());
      const audio = await s.ctx.decodeAudioData(buf);
      const src = s.ctx.createBufferSource();
      src.buffer = audio;
      src.connect(s.ctx.destination);              // you hear Roger on the speakers
      say("user", text);
      await new Promise<void>((res) => { src.onended = () => res(); src.start(); });
      conv.current?.sendUserMessage(text);         // …and Lena gets his words as his turn
    } finally {
      s.busy = false;
    }
  };

  /** Lena is waiting for the person and nothing is pending → the simulated person does the next thing. */
  const simNext = () => {
    const s = sim.current;
    if (!s) return;
    window.clearTimeout(s.timer);
    s.timer = window.setTimeout(() => {
      if (!sim.current || s.busy || !conv.current) return;
      const lines = SIM_LINES[lang];
      if (!s.started) { s.started = true; void rogerSay(lines.start); return; }
      // Lena asked for a photo without opening the camera → the person opens it for the next open task
      const slot = guideRef.current?.slots.find((x) => x.status !== "done" && DEMO_PHOTOS[x.title]);
      if (slot) { setCurrent(slot); simCamera(slot); return; }
      if (!s.bye) { s.bye = true; void rogerSay(lines.bye); return; }
      void end();
    }, 3000);
  };

  /** Simulated camera: shows the viewfinder, "takes" the demo photo (bad first, then good), sends it for checking. */
  const simCamera = (slot: GuideSlot) => {
    const s = sim.current!;
    if (s.camOpen) return;                           // already taking a photo
    s.busy = true;
    window.clearTimeout(s.timer);
    const files = DEMO_PHOTOS[slot.title];
    const n = s.shots[slot.item_id] ?? 0;
    const file = !files ? null : n === 0 && files.bad ? files.bad : files.good ?? files.bad ?? null;
    if (/service connection/i.test(slot.title) && !s.askedHak) {   // the person asks before taking it
      s.askedHak = true;
      void rogerSay(SIM_LINES[lang].hak).then(() => { s.busy = false; simNext(); });
      return;
    }
    setSimCam({ title: slot.label ?? slot.title, file, flash: false });
    s.camOpen = true;
    const whenLenaDone = (fn: () => void) => {         // a person listens first, then takes the photo
      const t0 = Date.now();
      const poll = () => (speakingRef.current && Date.now() - t0 < 30000 ? window.setTimeout(poll, 300) : window.setTimeout(fn, 1800));
      window.setTimeout(poll, 800);
    };
    whenLenaDone(() => {
      if (!file) {                                   // nothing to photograph here
        setSimCam(null);
        s.camOpen = false;
        s.busy = false;
        simNext();
        return;
      }
      setSimCam({ title: slot.label ?? slot.title, file, flash: true });
      window.setTimeout(() => {
        setSimCam({ title: slot.label ?? slot.title, file, flash: false, checking: true });   // stays open until the check is back
        s.shots[slot.item_id] = n + 1;
        s.total += 1;
        onDemoPhoto(slot, file);                     // real upload + real photo check → [app] result to Lena
      }, 700);
    });
  };

  const simulate = async () => {
    if (conv.current || starting.current || Date.now() - lastEnd.current < 10000) return;
    const ctx = new AudioContext();
    const dest = ctx.createMediaStreamDestination();
    // the simulation never uses your microphone: Lena gets a silent stand-in, Roger's words arrive as his turns
    const md = navigator.mediaDevices;
    const orig = md.getUserMedia.bind(md);
    md.getUserMedia = async (c?: MediaStreamConstraints) => (c?.audio && !c?.video ? dest.stream : orig(c));
    sim.current = { ctx, dest, restore: () => { md.getUserMedia = orig; }, line: 0, shots: {}, total: 0, busy: false };
    await start();
  };

  const stopSim = () => {
    lastEnd.current = Date.now();
    const s = sim.current;
    if (!s) return;
    window.clearTimeout(s.timer);
    s.restore();
    void s.ctx.close();
    sim.current = null;
    setSimCam(null);
  };

  const start = async () => {
    if (starting.current || conv.current) return;
    starting.current = true;
    setError(null);
    setLines([]);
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
            if (sim.current) simCamera(slot); else onOpenCamera(slot);
            return `Camera is open for "${slot.title}". Wait for the [app] message with the photo result.`;
          },
        },
        onConnect: () => {
          setState("live"); onLiveChange(true);
          if (sim.current) { conv.current?.setMicMuted(true); setMuted(true); }   // simulation: room noise stays out
        },
        onDisconnect: () => { conv.current = null; setState("ended"); onLiveChange(false); stopSim(); },
        onError: (m: unknown) => setError(String((m as { message?: string })?.message ?? m)),
        onModeChange: ({ mode }: { mode: string }) => {
          setSpeaking(mode === "speaking");
          speakingRef.current = mode === "speaking";
          if (mode === "listening" && sim.current) {
            simNext();
          }
        },
        onMessage: ({ message, source }: { message: string; source: string }) => {
          if (source !== "ai" && message.startsWith("[app]")) return;   // already shown as an app line
          say(source === "ai" ? "agent" : "user", message);
        },
      } as Parameters<typeof VoiceConversation.startSession>[0]);
      conv.current = c as VoiceConversation;
      if (sim.current) { c.setMicMuted(true); setMuted(true); }
    } catch (e) {
      const denied = ["NotAllowedError", "PermissionDeniedError"].includes((e as { name?: string })?.name ?? "");
      setError(denied ? "Allow the microphone for this page and tap again." : `Could not start the guide: ${(e as Error).message}`);
      setState("error");
      conv.current = null;
      stopSim();
    } finally {
      starting.current = false;
    }
  };

  const end = async () => {
    try { await conv.current?.endSession(); } finally { conv.current = null; setState("ended"); onLiveChange(false); stopSim(); }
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
            <>
              <Button variant="primary" className="flex-1" leftIcon={<PhoneCall size={18} weight="bold" />} onClick={start} disabled={state === "connecting"}>
                {state === "connecting" ? "…" : T.start}
              </Button>
              <Button variant="outline" leftIcon={<PlayCircle size={18} weight="bold" />} onClick={simulate} disabled={state === "connecting"}>
                {lang === "de" ? "Besuch simulieren" : "Simulate a visit"}
              </Button>
            </>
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
            <p className="text-sm font-extrabold text-[#071B71]">{current.label ?? current.title}</p>
            {current.status === "retake" && current.issues_text.length > 0 && (
              <p className="text-xs font-extrabold text-[#991B1B]">{current.issues_text.join(", ")}</p>
            )}
            <p className="text-xs font-bold text-[#586A9C]"><b>{T.why}:</b> {current.why}</p>
            <p className="text-xs font-bold text-[#071B71]"><b>{T.how}:</b> {current.how}</p>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="primary" leftIcon={<Camera size={16} weight="bold" />} onClick={() => onOpenCamera(current)}>{T.open}</Button>
              {demo?.bad && <Button size="sm" variant="outline" onClick={() => onDemoPhoto(current, demo.bad!)}>{lang === "de" ? "Demo: schlechtes Foto" : "Demo: bad photo"}</Button>}
              {demo?.good && <Button size="sm" variant="outline" onClick={() => onDemoPhoto(current, demo.good!)}>{lang === "de" ? "Demo: gutes Foto" : "Demo: good photo"}</Button>}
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
                {sl.status === "done" ? "✓ " : sl.status === "retake" ? "! " : ""}{(sl.label ?? sl.title).replace(/ \((readable meter number and reading|Zählernummer und Stand lesbar)\)/, "")}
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

        {simCam && (
          <div className="fixed inset-0 z-[200] flex flex-col items-center justify-center gap-4 bg-black/90 p-6 text-white">
            <p className="text-xs font-extrabold tracking-widest text-[#FFC043] uppercase">
              {lang === "de" ? "Lena hat die Kamera geöffnet" : "Lena opened the camera"} · open_camera
            </p>
            <p className="text-center text-lg font-extrabold">{simCam.title}</p>
            <div className="relative aspect-[3/4] w-full max-w-sm overflow-hidden rounded-3xl border-4 border-white/30 bg-[#111]">
              {simCam.file ? (
                <img src={`/api/photos/${encodeURIComponent(simCam.file)}`} alt="" className="h-full w-full object-cover" />
              ) : (
                <div className="flex h-full items-center justify-center p-6 text-center text-xl font-extrabold">
                  🔒 {lang === "de" ? "Raum abgeschlossen, kein Foto möglich" : "Room locked, can't take this photo"}
                </div>
              )}
              <span className="absolute top-3 left-3 h-8 w-8 border-t-4 border-l-4 border-white" />
              <span className="absolute top-3 right-3 h-8 w-8 border-t-4 border-r-4 border-white" />
              <span className="absolute bottom-3 left-3 h-8 w-8 border-b-4 border-l-4 border-white" />
              <span className="absolute right-3 bottom-3 h-8 w-8 border-r-4 border-b-4 border-white" />
              {simCam.flash && <div className="absolute inset-0 animate-pulse bg-white/80" />}
              {simCam.checking && (
                <div className="absolute inset-x-0 bottom-0 bg-black/75 px-4 py-3 text-center text-sm font-extrabold">
                  {lang === "de" ? "Foto wird geprüft…" : "Checking the photo…"}
                </div>
              )}
              {simCam.verdict && (
                <div className={`absolute inset-x-0 bottom-0 px-4 py-3 text-center font-extrabold ${simCam.verdict === "done" ? "bg-[#16A34A]" : "bg-[#DC2626]"}`}>
                  <p className="text-lg">{simCam.verdict === "done" ? (lang === "de" ? "✅ Gut, erledigt" : "✅ Good, done")
                    : (lang === "de" ? "❌ Neu aufnehmen" : "❌ Retake needed")}</p>
                  {simCam.verdict !== "done" && simCam.issues && simCam.issues.length > 0 && (
                    <p className="text-sm">{simCam.issues.join(", ")}</p>
                  )}
                </div>
              )}
            </div>
            <div className={`h-16 w-16 rounded-full border-4 border-white ${simCam.flash ? "bg-white" : "bg-white/20"}`} />
            <p className="text-xs font-bold text-white/70">{lang === "de" ? "Simulation: Demo-Foto" : "Simulation: demo photo"}</p>
          </div>
        )}

        {error && <p className="rounded-xl border-2 border-[#F8B4B4] bg-[#FEE8E8] px-3 py-2 text-xs font-extrabold text-[#991B1B]">{error}</p>}
      </div>
    </ReviewSheet>
  );
};
