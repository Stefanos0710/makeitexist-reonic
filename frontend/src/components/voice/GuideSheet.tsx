import { useEffect, useRef, useState } from "react";
import { ArrowRight, Camera, Check, Keyboard, Microphone, MicrophoneSlash, Pause, Play, Sparkle, X } from "@phosphor-icons/react";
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

  return (
    <section aria-label="Lena visit guide" className="px-3 py-2.5">
      <div className="space-y-1.5">
        <div className="flex flex-wrap items-center justify-between gap-x-1.5">
          <div className="min-w-0">
            <h2 className="flex items-center gap-1 text-sm font-semibold text-link"><Sparkle size={16} weight="fill" /> Lena</h2>
            <p className="mt-0.5 text-xs text-subtle" role="status">{voiceStatus}</p>
          </div>
          <div className="flex flex-wrap items-center gap-0.5">
            <Button size="sm" variant="ghost" className="size-11 !px-0" aria-label="Type a reply"
              aria-expanded={typing} title="Type a reply" onClick={() => setTyping(!typing)}><Keyboard size={18} /></Button>
            <Button size="sm" variant="ghost" className="size-11 !px-0" onClick={() => setPaused(!paused)} aria-label={paused ? "Resume Lena" : "Pause Lena"}>
              {paused ? <Play size={18} /> : <Pause size={18} />}
            </Button>
            <Button size="sm" variant="ghost" className="size-11 !px-0" aria-label="End Lena guidance" onClick={onClose}><X size={18} /></Button>
          </div>
        </div>
        <div role="status" className="grid gap-1">
          <h3 className="text-sm font-semibold">{paused ? "Guidance paused" : step.title}</h3>
          {!paused && <p className="text-xs leading-snug text-subtle">{step.prompt}{hint?.item_id === step.items?.[0]?.id && !step.retakeOf ? ` ${hint?.how ?? ""}` : ""}</p>}
          {!paused && values.map(({ key, label, value }) => <p key={key} className="rounded-md bg-paper px-1.5 py-0.5 text-xs wrap-anywhere">{label} · <strong>{value}</strong></p>)}
        </div>
        {!paused && (
          <>
            <div className="flex flex-wrap gap-1">
              {step.kind === "photo" && <Button size="sm" leftIcon={<Camera size={17} />} disabled={!canOpenCamera || busy} onClick={onCamera}>Open camera</Button>}
              {step.kind === "review" && <Button size="sm" leftIcon={<Check size={17} />} disabled={busy} onClick={() => void send("Confirm all")}>Confirm shown answers</Button>}
              {step.section && <Button size="sm" variant="outline" disabled={busy} onClick={() => void send(step.kind === "complete" ? "Next" : "Follow up later")}
                rightIcon={step.kind === "complete" ? <ArrowRight size={17} /> : undefined}>{step.kind === "complete" ? "Continue" : "Follow up later"}</Button>}
            </div>
            {typing && (
              <form className="flex gap-1" onSubmit={(event) => { event.preventDefault(); void send(reply); }}>
                <input aria-label="Reply to Lena" placeholder="Type a reply or correction" value={reply}
                  onChange={(event) => setReply(event.target.value)} className="min-h-11 min-w-0 flex-1 rounded-control border border-blue-line bg-paper px-2 text-sm" />
                <Button type="submit" size="sm" variant="secondary" className="!px-2 !text-xs" disabled={!reply.trim() || busy}>Send</Button>
              </form>
            )}
            {!live && !connecting && (
              <div className="flex flex-wrap gap-0.5">
                {liveAvailable && <Button size="sm" variant="secondary" className="!px-2 !text-xs" onClick={() => void connect()}>Reconnect voice</Button>}
                {!liveAvailable && canSpeak && <Button size="sm" variant="ghost" className="!px-2 !text-xs"
                  aria-pressed={voice} onClick={() => setVoice(!voice)}>{voice ? "Device voice on" : "Read aloud on device"}</Button>}
                {!liveAvailable && <Button size="sm" variant="ghost" className="size-11 !px-0"
                  aria-label={listening ? "Stop listening" : "Speak to Lena"} disabled={!canOpenCamera || busy}
                  onClick={() => listening ? recognition.current?.abort() : listen(true)}>
                  {listening ? <MicrophoneSlash size={18} /> : <Microphone size={18} />}
                </Button>}
              </div>
            )}
            {notice && <p role="status" className="text-sm text-amber">{notice}</p>}
          </>
        )}
      </div>
    </section>
  );
}
