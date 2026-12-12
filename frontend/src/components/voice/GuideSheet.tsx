import { useEffect, useRef, useState } from "react";
import { ArrowRight, Camera, ChatCircleDots, Check, CircleNotch, Keyboard, Microphone, MicrophoneSlash, Pause, Play, Warning, X } from "@phosphor-icons/react";
import { LenaAvatar } from "./LenaAvatar";
import { VoiceConversation } from "@elevenlabs/client";
import { valueText, type ProjectState } from "../../api/copilotApi";
import { roofFieldNames } from "../../visitWorkflow";
import type { GuideStep } from "./visitGuide";

interface Slot {
  item_id: string;
  why: string;
  how: string;
}

interface Props {
  project: ProjectState;
  step: GuideStep;
  liveAvailable: boolean;
  canOpenCamera: boolean;
  busy: boolean;
  onClose: () => void;
  onCamera: () => void;
  onCommand: (text: string) => Promise<boolean>;
}

interface SpeechResult {
  results: ArrayLike<ArrayLike<{ transcript: string }>>;
}

interface Recognition {
  processLocally?: boolean;
  lang: string;
  onresult: ((event: SpeechResult) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  abort: () => void;
}

type RecognitionFactory = new () => Recognition;

export function GuideSheet({ project, step, liveAvailable, canOpenCamera, busy, onClose, onCamera, onCommand }: Props) {
  const [paused, setPaused] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [live, setLive] = useState(false);
  const [voice, setVoice] = useState(false);
  const [listening, setListening] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [typing, setTyping] = useState(false);
  const [reply, setReply] = useState("");
  const [hint, setHint] = useState<Slot>();
  const [notice, setNotice] = useState("");
  const [slow, setSlow] = useState(false);       // the app has been busy for a while → say what to do
  const connection = useRef<VoiceConversation | null>(null);
  const started = useRef(false);
  const connectingRef = useRef(false);
  const recognition = useRef<Recognition | null>(null);
  const active = useRef(true);
  const blocked = useRef(false);
  const inFlight = useRef(false);
  const requested = useRef(new Set<string>());
  const listenedStep = useRef<string | null>(null);
  const state = useRef({ step, canOpenCamera, onCamera, onCommand, paused, busy });
  state.current = { step, canOpenCamera, onCamera, onCommand, paused, busy };

  const values = [
    ...(step.items ?? []).filter(() => step.kind === "review").map((item) => ({ key: item.id, label: item.title, value: valueText(item) })),
    ...(step.kind === "review" ? step.roof ?? [] : []).map((field) => ({
      key: field, label: roofFieldNames[field], value: project.roof_insights[field].value,
    })),
  ];
  const prompt = [
    step.prompt,
    step.kind === "photo" && !step.retakeOf && hint?.item_id === step.items?.[0]?.id ? hint?.how : undefined,
    ...values.map(({ label, value }) => `${label}: ${value}`),
  ].filter(Boolean).join(" ");
  const canSpeak = "speechSynthesis" in window;

  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
      void connection.current?.endSession();
      connection.current = null;
      recognition.current?.abort();
      if ("speechSynthesis" in window) window.speechSynthesis.cancel();
    };
  }, []);

  useEffect(() => {
    if (step.kind !== "photo") return;
    const controller = new AbortController();
    void fetch(`/api/projects/${project.id}/guide/state?role=sales&lang=en`, { signal: controller.signal })
      .then(async (response) => response.ok ? response.json() as Promise<{ slots: Slot[] }> : null)
      .then((result) => { if (!controller.signal.aborted) setHint(result?.slots.find((slot) => slot.item_id === step.items?.[0]?.id)); })
      .catch(() => { /* The checklist still provides the capture prompt. */ });
    return () => controller.abort();
  }, [project.id, step.key, step.kind, step.items?.[0]?.id]);

  useEffect(() => {
    setNotice("");
    setReply("");
  }, [step.key]);

  useEffect(() => {
    setSlow(false);
    if (!busy) return;
    const timer = window.setTimeout(() => setSlow(true), 25000);
    return () => window.clearTimeout(timer);
  }, [busy]);

  useEffect(() => {
    const locked = paused || !canOpenCamera || busy;
    blocked.current = locked;
    connection.current?.setMicMuted(locked);
    if (locked) recognition.current?.abort();
  }, [paused, canOpenCamera, busy, live]);

  useEffect(() => {
    if (!live || paused || busy || !canOpenCamera) return;
    listenedStep.current = null;
    connection.current?.sendUserMessage(`[app] Current visit step: ${step.title}. ${prompt} Use only this step. `
      + (step.kind === "photo" ? "After the instruction, use open_camera; the app routes the photo." :
        "Help the salesperson respond to this step. Wait for the app to report the result before continuing."));
  }, [live, paused, busy, canOpenCamera, step.key]); // One prompt per review, not per render.

  useEffect(() => {
    if (!voice || !canSpeak || paused || live || busy || !canOpenCamera) return;
    const synthesis = window.speechSynthesis;
    const localVoice = synthesis.getVoices().find((candidate) => candidate.localService && candidate.lang.startsWith("en"));
    if (!localVoice) {
      setNotice("No local speaking voice is available. You can read the prompt and reply here.");
      return;
    }
    const sentence = new SpeechSynthesisUtterance(prompt);
    sentence.voice = localVoice;
    sentence.onend = () => {
      if (!active.current || blocked.current) return;
      if (step.kind === "photo" && !requested.current.has(step.key)) {
        requested.current.add(step.key);
        state.current.onCamera();
      } else if (step.kind === "address" || step.kind === "question" || step.kind === "review") {
        listen(false);
      }
    };
    synthesis.speak(sentence);
    return () => { sentence.onend = null; synthesis.cancel(); };
  }, [voice, canSpeak, paused, live, busy, canOpenCamera, step.key]);

  async function send(text: string) {
    if (!text.trim() || state.current.paused || state.current.busy || inFlight.current) return;
    inFlight.current = true;
    setReply("");
    setNotice("");
    try {
      if (!await state.current.onCommand(text.trim())) {
        setNotice("I couldn’t match that to this step. Use the controls here or say the field name and the value.");
      }
    } finally {
      inFlight.current = false;
    }
  }

  function listen(explicit: boolean) {
    if (recognition.current || blocked.current) return;
    const browser = window as Window & { SpeechRecognition?: RecognitionFactory; webkitSpeechRecognition?: RecognitionFactory };
    const Engine = browser.SpeechRecognition ?? browser.webkitSpeechRecognition;
    if (!Engine) {
      if (explicit) setNotice("Speech input is unavailable in this browser. You can type or use the controls.");
      return;
    }
    const engine = new Engine();
    if (!("processLocally" in engine) && !explicit) return;
    if ("processLocally" in engine) engine.processLocally = true;
    engine.lang = "en-US";
    const requestedStep = state.current.step.key;
    engine.onresult = (event) => {
      if (!blocked.current && requestedStep === state.current.step.key) void send(event.results[0]?.[0]?.transcript ?? "");
    };
    engine.onerror = () => { if (explicit) setNotice("Couldn’t hear a reply. Try again, type, or use the controls."); };
    engine.onend = () => { recognition.current = null; if (active.current) setListening(false); };
    recognition.current = engine;
    try {
      engine.start();
      setListening(true);
    } catch {
      recognition.current = null;
      if (explicit) setNotice("Voice input could not start. You can type or use the controls.");
    }
  }

  useEffect(() => {
    if (!liveAvailable || started.current) return;
    started.current = true;
    void connect();
  }, [liveAvailable]);

  async function connect() {
    if (connectingRef.current || connection.current || !liveAvailable) return;
    connectingRef.current = true;
    setConnecting(true);
    setNotice("");
    setVoice(false);
    try {
      const session = await fetch(`/api/projects/${project.id}/guide/session?role=sales&lang=en`);
      if (!session.ok) {
        const { detail } = await session.json().catch(() => ({})) as { detail?: string };
        throw new Error(detail ?? "Live Lena is unavailable.");
      }
      const config = await session.json() as { agent_id: string; variables: Record<string, string> };
      const current = state.current.step;
      const result = await VoiceConversation.startSession({
        agentId: config.agent_id,
        connectionType: "websocket",
        dynamicVariables: {
          ...config.variables,
          route: current.section ?? config.variables.route,
          photo_tasks: current.kind === "photo" ? `[${current.items?.[0]?.id ?? ""}] ${current.title}. ${current.prompt}` : "Use the current in-app step.",
        },
        clientTools: {
          get_progress: () => `${state.current.step.title}. ${state.current.step.prompt}`,
          open_camera: () => {
            const context = state.current;
            if (context.paused || context.busy || !context.canOpenCamera || context.step.kind !== "photo") return "The camera is not needed for this step.";
            if (requested.current.has(context.step.key)) return "The camera was already requested. Wait for the salesperson to take or retake the photo.";
            requested.current.add(context.step.key);
            context.onCamera();
            return "The general camera is open. Wait for the new app step.";
          },
        },
        onDisconnect: () => {
          connection.current = null;
          if (active.current) {
            setLive(false);
            setListening(false);
            setSpeaking(false);
          }
        },
        onError: () => { if (active.current) setNotice("The live connection was interrupted. You can continue here."); },
        onModeChange: ({ mode }) => {
          if (active.current) {
            setListening(mode === "listening");
            setSpeaking(mode === "speaking");
          }
          if (mode === "listening" && !blocked.current) listenedStep.current = state.current.step.key;
        },
        onMessage: ({ message, source }) => {
          if (source === "user" && !message.startsWith("[app]") && !blocked.current
            && listenedStep.current === state.current.step.key) void send(message);
        },
      });
      if (!active.current) void result.endSession();
      else {
        connection.current = result;
        setLive(true);
      }
    } catch (reason) {
      if (active.current) setNotice(reason instanceof Error ? reason.message : "Could not connect live voice.");
    } finally {
      connectingRef.current = false;
      if (active.current) setConnecting(false);
    }
  }

  const voiceStatus = connecting ? "Connecting voice…"
    : live ? paused || busy || !canOpenCamera ? "Mic paused" : speaking ? "Speaking…" : listening ? "Listening…" : "Voice connected"
    : liveAvailable ? "Voice disconnected" : "Live voice isn’t configured in this preview.";

  const tone = connecting ? "connecting" : !live ? "off" : paused || busy || !canOpenCamera ? "paused"
    : speaking ? "speaking" : listening ? "listening" : "connected";
  const dot = { connecting: "bg-sky-400 animate-pulse", off: "bg-ink/30", paused: "bg-amber-400", speaking: "bg-[#7c6cff] animate-pulse",
    listening: "bg-emerald-500 animate-pulse", connected: "bg-sky-400" }[tone];
  const kindLabel = paused ? "Paused" : { address: "Address", question: "Question", photo: "Photo", review: "Check the findings",
    alert: "Alert", complete: "Next" }[step.kind];
  const pillBtn = "inline-flex min-h-10 items-center justify-center gap-1.5 rounded-full px-4 text-sm font-medium transition active:scale-[.97] disabled:opacity-40";
  const iconBtn = "grid size-9 place-items-center rounded-full text-ink/55 transition hover:bg-ink/5 hover:text-ink";

  return (
    <section aria-label="Lena visit guide" className="relative overflow-hidden p-4 text-ink">
      <div aria-hidden className="pointer-events-none absolute -top-24 -right-16 size-56 rounded-full bg-[#c4b5fd]/45 blur-3xl" />
      <div aria-hidden className="pointer-events-none absolute -bottom-24 -left-10 size-48 rounded-full bg-[#7dd3fc]/35 blur-3xl" />
      <div className="relative space-y-3.5">
        <header className="flex items-center gap-3">
          <LenaAvatar size={40} mood={tone === "speaking" ? "speaking" : tone === "listening" ? "listening" : "idle"} />
          <div className="min-w-0 flex-1">
            <h2 className="text-[15px] leading-tight font-semibold tracking-tight">Lena</h2>
            <p role="status" className="mt-0.5 flex items-center gap-1.5 text-xs text-subtle">
              <span className={`size-1.5 shrink-0 rounded-full ${dot}`} /><span className="truncate">{voiceStatus}</span>
              {tone === "speaking" && <span aria-hidden className="ml-0.5 flex h-3 items-end gap-[2px]">{[0, 120, 240, 360].map((d) =>
                <span key={d} className="w-[2px] rounded-full bg-[#7c6cff]" style={{ height: "100%", animation: `lena-bar .8s ease-in-out ${d}ms infinite` }} />)}</span>}
            </p>
          </div>
          <button type="button" className={iconBtn} aria-label="Type a reply" aria-expanded={typing} title="Type a reply" onClick={() => setTyping(!typing)}><Keyboard size={17} /></button>
          <button type="button" className={iconBtn} aria-label={paused ? "Resume Lena" : "Pause Lena"} title={paused ? "Resume" : "Pause"} onClick={() => setPaused(!paused)}>{paused ? <Play size={17} /> : <Pause size={17} />}</button>
          <button type="button" className={iconBtn} aria-label="End Lena guidance" title="End" onClick={onClose}><X size={17} /></button>
        </header>

        <div role="status" className="space-y-1.5">
          <p className="flex items-center gap-1.5 text-[11px] font-semibold tracking-[.14em] text-[#6d5dfc] uppercase">
            {step.kind === "photo" ? <Camera size={13} /> : step.kind === "alert" ? <Warning size={13} /> : <ChatCircleDots size={13} />}
            {kindLabel}{step.retakeOf ? " · retake" : ""}
          </p>
          <h3 className="text-xl leading-tight font-semibold tracking-tight">{paused ? "Guidance paused" : step.title}</h3>
          {!paused && <p className="text-sm leading-relaxed text-ink/70">{step.prompt}{hint?.item_id === step.items?.[0]?.id && !step.retakeOf ? ` ${hint?.how ?? ""}` : ""}</p>}
          {!paused && step.kind === "photo" && !step.retakeOf && hint?.item_id === step.items?.[0]?.id && hint?.why && (
            <p className="text-xs leading-relaxed text-subtle"><span className="font-semibold text-[#6d5dfc]">Why · </span>{hint.why}</p>
          )}
          {!paused && values.length > 0 && (
            <dl className="mt-2 divide-y divide-ink/5 rounded-2xl bg-white/75 ring-1 ring-ink/5">
              {values.map(({ key, label, value }) => (
                <div key={key} className="flex items-baseline justify-between gap-3 px-3 py-2 text-xs">
                  <dt className="text-subtle">{label}</dt><dd className="text-right font-medium wrap-anywhere">{value}</dd>
                </div>
              ))}
            </dl>
          )}
        </div>

        {busy && !paused && (
          <p role="status" className={`flex items-start gap-2 rounded-2xl px-3 py-2.5 text-xs leading-snug ring-1 ${slow ? "bg-amber-soft text-amber ring-amber-line" : "bg-white/75 text-ink/70 ring-ink/5"}`}>
            {slow ? <Warning size={15} className="mt-px shrink-0" /> : <CircleNotch size={15} className="mt-px shrink-0 animate-spin" />}
            <span>{slow ? "Taking longer than usual. If nothing happens, reload the page. Your answers are saved."
              : "Working on it… I'll continue as soon as the result is ready."}</span>
          </p>
        )}

        {!paused && (
          <>
            <div className="flex flex-wrap gap-2">
              {step.kind === "photo" && <button type="button" className={`${pillBtn} flex-1 bg-ink text-white hover:bg-ink/85`} disabled={!canOpenCamera || busy} onClick={onCamera}><Camera size={17} weight="bold" />{step.retakeOf ? "Retake photo" : "Open camera"}</button>}
              {step.kind === "review" && <button type="button" className={`${pillBtn} flex-1 bg-ink text-white hover:bg-ink/85`} disabled={busy} onClick={() => void send("Confirm all")}><Check size={17} weight="bold" />Confirm shown answers</button>}
              {step.section && <button type="button" className={`${pillBtn} bg-white text-ink ring-1 ring-ink/10 hover:bg-white/70`} disabled={busy}
                onClick={() => void send(step.kind === "complete" ? "Next" : "Follow up later")}>{step.kind === "complete" ? <>Continue <ArrowRight size={16} /></> : "Follow up later"}</button>}
            </div>
            {typing && (
              <form className="flex gap-2" onSubmit={(event) => { event.preventDefault(); void send(reply); }}>
                <input aria-label="Reply to Lena" placeholder="Type a reply or correction" value={reply} autoFocus
                  onChange={(event) => setReply(event.target.value)} className="min-h-10 min-w-0 flex-1 rounded-full bg-white px-4 text-sm text-ink ring-1 ring-ink/10 placeholder:text-ink/40 focus:ring-[#7c6cff] focus:outline-none" />
                <button type="submit" className={`${pillBtn} bg-ink text-white`} disabled={!reply.trim() || busy}>Send</button>
              </form>
            )}
            {!live && !connecting && (
              <div className="flex flex-wrap items-center gap-2">
                {liveAvailable && <button type="button" className={`${pillBtn} !min-h-9 !px-3 !text-xs bg-white text-ink ring-1 ring-ink/10 hover:bg-white/70`} onClick={() => void connect()}><Microphone size={15} />Reconnect voice</button>}
                {!liveAvailable && canSpeak && <button type="button" className={`${pillBtn} !min-h-9 !px-3 !text-xs text-ink/70 hover:bg-ink/5`}
                  aria-pressed={voice} onClick={() => setVoice(!voice)}>{voice ? "Device voice on" : "Read aloud on device"}</button>}
                {!liveAvailable && <button type="button" className={iconBtn}
                  aria-label={listening ? "Stop listening" : "Speak to Lena"} disabled={!canOpenCamera || busy}
                  onClick={() => listening ? recognition.current?.abort() : listen(true)}>
                  {listening ? <MicrophoneSlash size={18} /> : <Microphone size={18} />}
                </button>}
              </div>
            )}
            {notice && <p role="status" className="rounded-2xl bg-amber-soft px-3 py-2.5 text-xs text-amber ring-1 ring-amber-line">{notice}</p>}
          </>
        )}
      </div>
    </section>
  );
}
