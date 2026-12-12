import { useEffect, useRef, useState } from "react";
import { ArrowRight, Camera, Check, CircleNotch, Keyboard, Microphone, MicrophoneSlash, Pause, Play, Sparkle, Warning, X } from "@phosphor-icons/react";
import { VoiceConversation } from "@elevenlabs/client";
import { Button } from "../../design-system";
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
  const pill = {
    connecting: "bg-blue-soft text-link", off: "bg-paper text-subtle", paused: "bg-amber-soft text-amber",
    speaking: "bg-link text-white", listening: "bg-emerald-100 text-emerald-800", connected: "bg-blue-soft text-link",
  }[tone];
  const dot = { connecting: "bg-link animate-pulse", off: "bg-subtle", paused: "bg-amber", speaking: "bg-white animate-pulse",
    listening: "bg-emerald-500 animate-pulse", connected: "bg-link" }[tone];
  const kindLabel = paused ? "Paused" : { address: "Address", question: "Question", photo: "Photo", review: "Check the findings",
    alert: "Alert", complete: "Next" }[step.kind];

  return (
    <section aria-label="Lena visit guide" className="p-3">
      <div className="space-y-2.5">
        <header className="flex items-center gap-2.5">
          <span className="relative grid size-11 shrink-0 place-items-center rounded-full bg-gradient-to-br from-link to-violet-500 text-white shadow-sm" aria-hidden>
            {(tone === "speaking" || tone === "listening") && <span className="absolute inset-0 animate-ping rounded-full bg-link/30" />}
            <Sparkle size={20} weight="fill" className="relative" />
          </span>
          <div className="min-w-0 flex-1">
            <h2 className="text-sm leading-tight font-semibold">Lena <span className="font-normal text-subtle">· site guide</span></h2>
            <p role="status" className={`mt-1 inline-flex max-w-full items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-medium ${pill}`}>
              <span className={`size-1.5 shrink-0 rounded-full ${dot}`} />
              <span className="truncate">{voiceStatus}</span>
            </p>
          </div>
          <div className="flex items-center">
            <Button size="sm" variant="ghost" className="size-10 !px-0" aria-label="Type a reply"
              aria-expanded={typing} title="Type a reply" onClick={() => setTyping(!typing)}><Keyboard size={18} /></Button>
            <Button size="sm" variant="ghost" className="size-10 !px-0" onClick={() => setPaused(!paused)} title={paused ? "Resume" : "Pause"}
              aria-label={paused ? "Resume Lena" : "Pause Lena"}>{paused ? <Play size={18} /> : <Pause size={18} />}</Button>
            <Button size="sm" variant="ghost" className="size-10 !px-0" aria-label="End Lena guidance" title="End" onClick={onClose}><X size={18} /></Button>
          </div>
        </header>

        <div role="status" className="space-y-1.5 rounded-xl border border-blue-line bg-paper p-3 shadow-sm">
          <p className="flex items-center gap-1.5 text-[11px] font-semibold tracking-wide text-link uppercase">
            {step.kind === "photo" ? <Camera size={14} weight="bold" /> : step.kind === "alert" ? <Warning size={14} weight="bold" /> : <Sparkle size={14} weight="bold" />}
            {kindLabel}{step.retakeOf ? " · retake" : ""}
          </p>
          <h3 className="text-base leading-snug font-semibold">{paused ? "Guidance paused" : step.title}</h3>
          {!paused && <p className="text-sm leading-relaxed text-ink/80">{step.prompt}{hint?.item_id === step.items?.[0]?.id && !step.retakeOf ? ` ${hint?.how ?? ""}` : ""}</p>}
          {!paused && values.length > 0 && (
            <dl className="mt-1 divide-y divide-blue-line overflow-hidden rounded-lg border border-blue-line">
              {values.map(({ key, label, value }) => (
                <div key={key} className="flex items-baseline justify-between gap-2 bg-blue-soft/40 px-2 py-1.5 text-xs">
                  <dt className="text-subtle">{label}</dt><dd className="text-right font-semibold wrap-anywhere">{value}</dd>
                </div>
              ))}
            </dl>
          )}
        </div>

        {busy && !paused && (
          <p role="status" className={`flex items-start gap-2 rounded-lg px-2.5 py-2 text-xs leading-snug ${slow ? "bg-amber-soft text-amber" : "bg-blue-soft text-link"}`}>
            {slow ? <Warning size={16} className="mt-px shrink-0" /> : <CircleNotch size={16} className="mt-px shrink-0 animate-spin" />}
            <span>{slow ? "This is taking longer than usual. If nothing happens, reload the page. Your answers are saved."
              : "Working on it… Lena continues as soon as the result is ready."}</span>
          </p>
        )}

        {!paused && (
          <>
            <div className="flex flex-wrap gap-1.5">
              {step.kind === "photo" && <Button size="sm" className="flex-1" leftIcon={<Camera size={17} />} disabled={!canOpenCamera || busy} onClick={onCamera}>{step.retakeOf ? "Retake photo" : "Open camera"}</Button>}
              {step.kind === "review" && <Button size="sm" className="flex-1" leftIcon={<Check size={17} />} disabled={busy} onClick={() => void send("Confirm all")}>Confirm shown answers</Button>}
              {step.section && <Button size="sm" variant="outline" disabled={busy} onClick={() => void send(step.kind === "complete" ? "Next" : "Follow up later")}
                rightIcon={step.kind === "complete" ? <ArrowRight size={17} /> : undefined}>{step.kind === "complete" ? "Continue" : "Follow up later"}</Button>}
            </div>
            {typing && (
              <form className="flex gap-1.5" onSubmit={(event) => { event.preventDefault(); void send(reply); }}>
                <input aria-label="Reply to Lena" placeholder="Type a reply or correction" value={reply} autoFocus
                  onChange={(event) => setReply(event.target.value)} className="min-h-10 min-w-0 flex-1 rounded-full border border-blue-line bg-paper px-3 text-sm focus:border-link focus:outline-none" />
                <Button type="submit" size="sm" className="!rounded-full !px-3" disabled={!reply.trim() || busy}>Send</Button>
              </form>
            )}
            {!live && !connecting && (
              <div className="flex flex-wrap items-center gap-1">
                {liveAvailable && <Button size="sm" variant="secondary" className="!px-2.5 !text-xs" leftIcon={<Microphone size={15} />} onClick={() => void connect()}>Reconnect voice</Button>}
                {!liveAvailable && canSpeak && <Button size="sm" variant="ghost" className="!px-2 !text-xs"
                  aria-pressed={voice} onClick={() => setVoice(!voice)}>{voice ? "Device voice on" : "Read aloud on device"}</Button>}
                {!liveAvailable && <Button size="sm" variant="ghost" className="size-10 !px-0"
                  aria-label={listening ? "Stop listening" : "Speak to Lena"} disabled={!canOpenCamera || busy}
                  onClick={() => listening ? recognition.current?.abort() : listen(true)}>
                  {listening ? <MicrophoneSlash size={18} /> : <Microphone size={18} />}
                </Button>}
              </div>
            )}
            {notice && <p role="status" className="rounded-lg bg-amber-soft px-2.5 py-2 text-xs text-amber">{notice}</p>}
          </>
        )}
      </div>
    </section>
  );
}
