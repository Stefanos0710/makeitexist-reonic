import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ArrowRight, Camera, ChatCircleDots, Check, NotePencil, CircleNotch, Keyboard, Microphone, MicrophoneSlash, Pause, Play, PlayCircle, Stop, Warning, X } from "@phosphor-icons/react";
import { LenaAvatar } from "./LenaAvatar";
import { VoiceNoteButton } from "./VoiceNoteButton";
import { VoiceConversation } from "@elevenlabs/client";
import { valueText, type ProjectState } from "../../api/copilotApi";
import { roofFieldNames } from "../../visitWorkflow";
import { germanLabel, germanValue } from "./guideGerman";
import { nextGuideSection, understandReply, type GuideAction, type GuideStep } from "./visitGuide";

interface Slot {
  item_id: string;
  label?: string;
  title?: string;
  status?: "open" | "retake" | "done";
  why: string;
  how: string;
  issues_text?: string[];
}

interface Props {
  project: ProjectState;
  step: GuideStep;
  liveAvailable: boolean;
  canOpenCamera: boolean;
  cameraOpen: boolean;
  autoRetake: boolean;
  addressFeedback?: { message: string; suggestion?: string } | null;
  busy: boolean;
  onClose: () => void;
  onCamera: () => boolean;
  onCommand: (text: string, approved?: boolean) => Promise<boolean>;
  onPropose: (text: string) => string | null;
  onNavigate: (text: string) => Promise<boolean>;
  onAction: (request: GuideAction) => Promise<boolean>;
  /** Simulation only: upload a sample photo as if the user took it (retakeOf = the photo it replaces). */
  onDemoPhoto?: (file: string, retakeOf?: string, target?: { itemId: string; partId: string }) => Promise<ProjectState | null>;
  /** Save a voice note (audio) or a typed note; the voice pipeline fills the checklist from it. */
  onNote?: (note: { text?: string; audio?: File }) => Promise<boolean>;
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

export function GuideSheet({ project, step: rawStep, liveAvailable, canOpenCamera, cameraOpen, autoRetake, addressFeedback, busy, onClose, onCamera, onCommand, onPropose, onNavigate, onAction, onDemoPhoto, onNote }: Props) {
  const [paused, setPaused] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [live, setLive] = useState(false);
  const [voice, setVoice] = useState(false);
  const [listening, setListening] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [typing, setTyping] = useState(false);
  const [reply, setReply] = useState("");
  const [hint, setHint] = useState<Slot>();
  const [overview, setOverview] = useState<{ slots: Slot[]; progress: { photos_done: number; photos_total: number; retakes: number } }>();
  const [lines, setLines] = useState<{ who: "lena" | "you"; text: string }[]>([]);
  const say = (who: "lena" | "you", text: string) => { if (text.trim()) setLines((all) => all.at(-1)?.who === who && all.at(-1)?.text === text.trim() ? all : [...all, { who, text: text.trim() }].slice(-6)); };
  const [noting, setNoting] = useState(false);
  const [note, setNote] = useState("");
  const [noteBusy, setNoteBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [savedNote, setSavedNote] = useState("");
  const [slow, setSlow] = useState(false);
  const [lang, setLang] = useState<"en" | "de">(navigator.language?.toLowerCase().startsWith("de") ? "de" : "en");
  const langRef = useRef(lang);
  langRef.current = lang;
  const de = lang === "de";
  const slot = hint?.item_id === rawStep.items?.[0]?.id ? hint : undefined;
  const step = !de ? rawStep : { ...rawStep,
    title: rawStep.kind === "photo" ? (rawStep.retakeOf ? "Foto erneut aufnehmen: " : "") + (slot?.label ?? "Fotoaufgabe")
      : ({ welcome: "Bereit, wenn Sie es sind", question: germanLabel(rawStep.items?.[0]?.title ?? rawStep.title), review: "Ergebnisse prüfen", alert: "Hinweis prüfen", complete: "Besuch fortsetzen", address: "Adresse" }[rawStep.kind]),
    prompt: rawStep.kind === "photo" ? (rawStep.retakeOf
      ? `${slot?.issues_text?.join(", ") || "Das Foto ist nicht ausreichend erkennbar"}. Bitte erneut aufnehmen. ${slot?.how ?? "Halten Sie das Handy ruhig und achten Sie auf gute Beleuchtung."}`
      : `Bitte ein klares Foto aufnehmen. ${slot?.how ?? ""}`)
      : rawStep.kind === "review" ? "Bitte prüfen Sie die angezeigten Ergebnisse. Bestätigen Sie sie oder nennen Sie eine Korrektur."
      : rawStep.kind === "question" ? `${germanLabel(rawStep.items?.[0]?.title ?? rawStep.title)}: Was sollen wir festhalten? Wenn Sie es nicht wissen, klären wir es später.`
      : rawStep.kind === "alert" ? "Bitte prüfen Sie den Hinweis in den Unterlagen und geben Sie ihn bei Bedarf an den Techniker weiter."
      : "Sie können im Besuch weitergehen. Offene Punkte bleiben zur Nachverfolgung vorgemerkt.",
  };
  const appMessage = (text: string) => `[app] ${text}${langRef.current === "de" ? " Antworte ausschließlich auf Deutsch, übersetze den Schritt. Wiederhole nichts auf Englisch." : " Respond only in English."}`;
  const T = de ? {
    connecting: "Stimme verbindet…", paused: "Mikro pausiert", speaking: "Spricht…", listening: "Hört zu…", connected: "Stimme verbunden",
    disconnected: "Stimme getrennt", noLive: "Live-Stimme ist in dieser Vorschau nicht eingerichtet.",
    kinds: { welcome: "Anleitung", address: "Adresse", question: "Frage", photo: "Foto", review: "Ergebnisse prüfen", alert: "Hinweis", complete: "Weiter" }, pausedKind: "Pausiert",
    guidancePaused: "Anleitung pausiert", why: "Warum · ", retake: " · neu aufnehmen", openCamera: "Kamera öffnen", retakePhoto: "Neu aufnehmen",
    confirm: "Antworten bestätigen", followUp: "Später klären", cont: "Weiter", simulate: "Besuch simulieren", stop: "Demo stoppen",
    reply: "Antwort oder Korrektur tippen", send: "Senden", reconnect: "Stimme neu verbinden",
    working: "Wird bearbeitet… ich mache weiter, sobald das Ergebnis da ist.",
    slow: "Dauert länger als üblich. Falls nichts passiert, Seite neu laden. Deine Antworten sind gespeichert.",
    demoRunning: "Demo läuft: die App spielt den Kunden – Beispielfotos mit einer absichtlichen Neuaufnahme.",
    demoDone: "Demo fertig: sechs Beispielaufnahmen. Weitere Aufgaben bleiben offen.",
    demoCamera: "Demo · Lena hat die Kamera geöffnet", taking: "Foto wird aufgenommen…", checking: "Foto wird geprüft…",
    good: "✅ Gut, erledigt", bad: "❌ Neu aufnehmen – Lena erklärt, wie es besser geht",
    you: "Kunde", lena: "Lena", photos: "Fotos", retakes: "neu aufnehmen", demoBad: "Demo: schlechtes Foto", demoGood: "Demo: gutes Foto",
    voiceNote: "Sprachnotiz", typeNote: "Notiz tippen", notePh: "z. B. Tür zum Keller ist 80 cm breit", save: "Speichern",
    uStart: "Ich bin bereit, fangen wir an.", uPhoto: "Okay, ich mache das Foto jetzt.", uRetake: "Okay, ich mache es noch einmal, diesmal besser.",
    uYes: "Ja, das stimmt so.", uAlert: "Okay, das gebe ich an den Techniker weiter.", uNoisy: "Hier ist es zu laut, ich tippe es.",
    uAddress: "Prinzregentenstraße 60, 81675 München", uFree: "Alles in Ordnung, nichts Besonderes.", uCant: "Das kann ich von hier nicht sehen, das prüft der Techniker.",
    uSkip: "Das weiß ich leider nicht, das klären wir später.", uBye: "Das war alles, danke für die Hilfe. Auf Wiederhören!",
  } : {
    connecting: "Connecting voice…", paused: "Mic paused", speaking: "Speaking…", listening: "Listening…", connected: "Voice connected",
    disconnected: "Voice disconnected", noLive: "Live voice isn’t configured in this preview.",
    kinds: { welcome: "Guide", address: "Address", question: "Question", photo: "Photo", review: "Check the findings", alert: "Alert", complete: "Next" }, pausedKind: "Paused",
    guidancePaused: "Guidance paused", why: "Why · ", retake: " · retake", openCamera: "Open camera", retakePhoto: "Retake photo",
    confirm: "Confirm shown answers", followUp: "Follow up later", cont: "Continue", simulate: "Simulate a visit", stop: "Stop the demo",
    reply: "Type a reply or correction", send: "Send", reconnect: "Reconnect voice",
    working: "Working on it… I'll continue as soon as the result is ready.",
    slow: "Taking longer than usual. If nothing happens, reload the page. Your answers are saved.",
    demoRunning: "Demo running: the app plays the customer — sample photos with one intentional retake.",
    demoDone: "Demo finished: six sample captures. Remaining tasks stay open.",
    demoCamera: "Demo · Lena opened the camera", taking: "Taking the photo…", checking: "Checking the photo…",
    good: "✅ Good, done", bad: "❌ Retake needed — Lena explains how to fix it",
    you: "Customer", lena: "Lena", photos: "Photos", retakes: "to retake", demoBad: "Demo: bad photo", demoGood: "Demo: good photo",
    voiceNote: "Voice note", typeNote: "Type a note", notePh: "e.g. the basement door is 80 cm wide", save: "Save",
    uStart: "I'm ready, let's start.", uPhoto: "Okay, taking the photo now.", uRetake: "Okay, I'll take it again, better this time.",
    uYes: "Yes, that's correct.", uAlert: "Okay, I'll pass that on to the engineer.", uNoisy: "It's too noisy here, I'll type it.",
    uAddress: "Prinzregentenstraße 60, 81675 Munich", uFree: "All fine, nothing special.", uCant: "I can't see that from here, the engineer will check it.",
    uSkip: "I don't know that, let's follow up later.", uBye: "That was everything, thanks for your help. Goodbye!",
  };
  // SIMULATION ("Simulate a visit"): the app plays the user — sample photos (bad ones first), skips questions.
  const [simulating, setSimulating] = useState(false);
  const [simReady, setSimReady] = useState(false);
  const simStepRunning = useRef(false);
  const [simShot, setSimShot] = useState<{ file: string; title: string; phase: "shot" | "checking" | "good" | "retake" } | null>(null);
  const [simDone, setSimDone] = useState(false);
  const [, setSimSays] = useState("");   // the customer line is spoken + added to the transcript
  const sim = useRef({ on: false, used: new Set<string>(), bad: new Set<string>(), steps: 0, shots: 0 });
  const SIM_MAX_PHOTOS = 6;   // short demo: retakes + good photos, then wrap up (instant photo checks → ~1-2 min per language)
  const connection = useRef<VoiceConversation | null>(null);
  const started = useRef(false);
  const connectingRef = useRef(false);
  const recognition = useRef<Recognition | null>(null);
  const active = useRef(true);
  const blocked = useRef(false);
  const inFlight = useRef(false);
  const requested = useRef(new Set<string>());
  const listenedStep = useRef<string | null>(null);
  const announced = useRef<string | null>(null);
  const humanTurn = useRef(false);
  const activeUtterance = useRef<{ text: string; at: number; step: string; section?: string; revision: number; consumed: boolean } | null>(null);
  const interactiveNavigationAt = useRef(-Infinity);
  const [proposal, setProposal] = useState<{ command: string; summary: string; revision: number; step: string; section?: string } | null>(null);
  const pending = useRef(proposal);
  const state = useRef({ project, step, canOpenCamera, cameraOpen, autoRetake, addressFeedback, onCamera, onCommand, onPropose, onNavigate, onAction, paused, busy });
  state.current = { project, step, canOpenCamera, cameraOpen, autoRetake, addressFeedback, onCamera, onCommand, onPropose, onNavigate, onAction, paused, busy };

  const welcome = step.kind === "welcome";
  const startLabel = step.section ? (de ? "Abschnitt starten" : "Start this section") : (de ? "Besuch starten" : "Start the visit");
  const instruction = welcome && de ? (step.section
    ? "Sagen Sie „Abschnitt starten“, um Schritt für Schritt weiterzugehen, oder sagen Sie mir, was Sie brauchen."
    : "Sagen Sie „Besuch starten“, um Schritt für Schritt weiterzugehen, oder nennen Sie einen Abschnitt.") : step.prompt;
  const greeting = de ? `Hallo, hier ist Lena. ${step.section ? "Wir sind im aktuellen Abschnitt." : "Wir sind in der Besuchsübersicht."} Sagen Sie „${startLabel}“, oder sagen Sie mir, was Sie brauchen.`
    : `Hi, I'm Lena. ${step.section ? "We can go through this section" : "We can go through this visit"} one step at a time. Tell me when you’re ready, or where you’d like to start.`;

  const values = [
    ...(step.items ?? []).filter(() => step.kind === "review").map((item) => ({ key: item.id, label: de ? germanLabel(item.title) : item.title, value: de ? germanValue(valueText(item)) : valueText(item) })),
    ...(step.kind === "review" ? step.roof ?? [] : []).map((field) => ({
      key: field, label: de ? germanLabel(roofFieldNames[field]) : roofFieldNames[field], value: de ? germanValue(project.roof_insights[field].value) : project.roof_insights[field].value,
    })),
  ];
  const prompt = [
    instruction,
    step.kind === "photo" && !step.retakeOf && !de && hint?.item_id === step.items?.[0]?.id ? hint?.how : undefined,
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
    const controller = new AbortController();
    void fetch(`/api/projects/${project.id}/guide/state?role=sales&lang=${lang}`, { signal: controller.signal })
      .then(async (response) => response.ok ? response.json() as Promise<{ slots: Slot[]; progress: { photos_done: number; photos_total: number; retakes: number } }> : null)
      .then((result) => {
        if (controller.signal.aborted || !result) return;
        setOverview(result);
        setHint(result.slots.find((slot) => slot.item_id === step.items?.[0]?.id));
      })
      .catch(() => { /* The checklist still provides the capture prompt. */ });
    return () => controller.abort();
  }, [project.id, project.revision, step.key, step.kind, step.items?.[0]?.id, lang]);

  useEffect(() => {
    setNotice("");
    setReply("");
  }, [step.key]);

  useEffect(() => {
    if (!busy && !simulating) return;
    const timer = window.setInterval(() => { try { connection.current?.sendUserActivity(); } catch { /* not connected */ } }, 4000);
    return () => window.clearInterval(timer);
  }, [busy, simulating]);

  useEffect(() => {
    setSlow(false);
    if (!busy) return;
    const timer = window.setTimeout(() => setSlow(true), 25000);
    return () => window.clearTimeout(timer);
  }, [busy]);

  useEffect(() => {
    const locked = paused || busy || simulating;
    blocked.current = locked;
    connection.current?.setMicMuted(locked);
    if (locked) recognition.current?.abort();
  }, [paused, busy, live, simulating]);

  useEffect(() => {
    if (!live || welcome || paused || busy || !canOpenCamera) return;
    const announcement = `${step.section}:${step.key}:${autoRetake}`;
    if (announced.current === announcement) return;
    announced.current = announcement;
    const address = project.metadata.address;
    const context = appMessage(`Current visit step: ${step.title}. ${prompt}${address ? ` The property address is already saved as ${address}.` : ""}`);
    const answeringNavigation = performance.now() - interactiveNavigationAt.current < 4000;
    interactiveNavigationAt.current = -Infinity;
    if (answeringNavigation || (step.kind === "complete" && !step.section)) {
      connection.current?.sendContextualUpdate(context);
      return;
    }
    listenedStep.current = null;
    connection.current?.sendUserMessage(`${context} Introduce only the new step. If you have already asked this question, wait for the person rather than repeating it. `
      + (step.kind === "photo" ? (autoRetake
        ? "Explain why the photo was rejected, then call open_camera for the retake."
        : "Explain the photo step and wait for the person to ask to open the camera. Use perform_visit_action when they ask.") :
        step.kind === "alert" ? "Say what the alert means and ask once what to do with it. An explicit reply can be applied with perform_visit_action." :
          "Ask only about the unfinished step. A value already recorded needs no repeat confirmation."));
  }, [live, welcome, paused, busy, canOpenCamera, step.key, autoRetake, lang]);

  useEffect(() => {
    if (!live || paused || busy || !addressFeedback) return;
    const suggestion = addressFeedback.suggestion;
    connection.current?.sendUserMessage(`[app] The address lookup did not save an address. ${addressFeedback.message} `
      + (suggestion ? `Maps suggested ${suggestion}. Read it and ask whether to use the suggested address.`
        : "Explain the specific lookup result. Ask only for any detail needed to try again."));
  }, [live, paused, busy, addressFeedback]);

  useEffect(() => {
    if (!voice || !canSpeak || paused || live || busy || !canOpenCamera) return;
    const synthesis = window.speechSynthesis;
    const localVoice = synthesis.getVoices().find((candidate) => candidate.localService && candidate.lang.startsWith(lang));
    if (!localVoice) {
      setNotice(langRef.current === "de" ? "Keine lokale Stimme verfügbar. Sie können den Hinweis lesen und hier antworten." : "No local speaking voice is available. You can read the prompt and reply here.");
      return;
    }
    const sentence = new SpeechSynthesisUtterance(welcome ? greeting : prompt);
    sentence.voice = localVoice;
    sentence.onend = () => {
      if (!active.current || blocked.current) return;
      if (state.current.autoRetake && !requested.current.has(step.key) && state.current.onCamera()) requested.current.add(step.key);
      else listen(false);
    };
    synthesis.speak(sentence);
    return () => { sentence.onend = null; synthesis.cancel(); };
  }, [voice, canSpeak, paused, live, busy, canOpenCamera, step.key, autoRetake, lang]);

  useEffect(() => {
    if (cameraOpen && voice && !live && !paused) listen(false);
  }, [cameraOpen, voice, live, paused]);

  // Demo photos per task — only our own generated test photos that live in the repo (eval/synthetic/photos), so the
  // demo works on every laptop. Bad photos first for some tasks to show the retake coaching.
  const SIM_FILES: [RegExp, { bad?: string; good: string[] }][] = [
    [/scaffold/i, { good: ["syn_scaffolding_wall.jpg"] }],
    [/roof surface/i, { bad: "syn_roof_blurry.jpg", good: ["syn_roof_side.jpg", "syn_roof_side_b.jpg"] }],
    [/roof tile/i, { good: ["syn_roof_tile.jpg"] }],
    [/solar thermal/i, { good: ["syn_solar_thermal.jpg"] }],
    [/meter cabinet/i, { good: ["syn_cabinet_old_metal_no_rcd.jpg", "syn_cabinet_modern_rcd_free_space.jpg"] }],
    [/1\.8\.0/, { good: ["syn_meter_digital_readable.jpg", "syn_meter_ferraris_readable.jpg"] }],
    [/2\.8\.0/, { good: ["syn_meter_feed_in_2_8_0.jpg"] }],
    [/service connection/i, { good: ["syn_hak_3x63_readable.jpg", "syn_hak_3x25_readable.jpg"] }],
    [/current heating/i, { good: ["syn_oil_boiler_with_tank.jpg", "syn_combi_gas_boiler_kitchen.jpg"] }],
    [/indoor unit/i, { good: ["syn_hp_indoor_with_tank.jpg"] }],
    [/penetration, inside/i, { good: ["syn_wall_inside.jpg"] }],
    [/heat pump location/i, { good: ["syn_hp_location_garden.jpg"] }],
    [/penetration, outside/i, { good: ["syn_wall_outside.jpg"] }],
    [/attorney/i, { good: ["syn_power_of_attorney.jpg"] }],
  ];
  const simFiles = (current: GuideStep) => SIM_FILES.find(([re]) => re.test(current.items?.[0]?.title ?? current.title))?.[1]
    // a retake can be flagged on another item (e.g. roof condition): match it by the photo that has to be replaced
    ?? (current.retakeOf ? SIM_FILES.find(([, files]) => files.bad === current.retakeOf)?.[1] : undefined);

  function simPhotoFor(current: GuideStep, wantBad = true): string | null {
    const files = simFiles(current);
    if (!files) return null;
    if (wantBad && files.bad && !current.retakeOf && !sim.current.bad.has(files.bad)) { sim.current.bad.add(files.bad); return files.bad; }
    return files.good.find((file) => !sim.current.used.has(file)) ?? null;
  }

  /** The checklist slot a photo is for, so the demo photo lands on exactly this task. */
  function simTarget(current: GuideStep) {
    const item = current.items?.[0];
    if (!item || current.retakeOf) return undefined;
    const partId = item.parts[current.key] !== undefined ? current.key : Object.keys(item.parts)[0];
    return partId ? { itemId: item.id, partId } : undefined;
  }

  /** The simulated customer speaks a line out loud (ElevenLabs voice via the backend) and it shows in the transcript. */
  async function customerSays(text: string) {
    if (!sim.current.on) return;
    setSimSays(text);
    say("you", text);
    try {
      const response = await fetch("/api/guide/demo/say", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text }) });
      if (!response.ok) return;
      const url = URL.createObjectURL(await response.blob());
      const audio = new Audio(url);
      await new Promise<void>((resolve) => { audio.onended = () => resolve(); audio.onerror = () => resolve(); void audio.play().catch(() => resolve()); });
      URL.revokeObjectURL(url);
    } catch { /* the demo continues without the voice */ }
    try { connection.current?.sendUserMessage(text); } catch { /* Lena hears it when connected */ }
  }

  /** Noisy site: the customer types the answer — it appears letter by letter in the reply box, then is sent. */
  async function customerTypes(text: string) {
    if (!sim.current.on) return;
    await customerSays(T.uNoisy);
    setTyping(true);
    for (let i = 1; i <= text.length; i += 2) {
      if (!sim.current.on) return;
      setReply(text.slice(0, i));
      await new Promise((resolve) => window.setTimeout(resolve, 45));
    }
    setReply(text);
    await new Promise((resolve) => window.setTimeout(resolve, 500));
    say("you", text);
    try { connection.current?.sendUserMessage(text); } catch { /* not connected */ }
    setReply("");
  }

  /** A plausible answer for a question step: an option for choice questions, a short text otherwise. */
  function simAnswer(current: GuideStep): string | null {
    const item = current.items?.[0];
    if (!item) return null;
    if (item.options?.length) {
      const pick = item.options.find((option) => /^(no|nein)$/i.test(option)) ?? item.options[0];   // "No" is the safe default
      return de ? germanValue(pick) : pick;
    }
    if (item.type === "Freetext") return T.uFree;
    return null;
  }

  async function demoPhoto(kind: "bad" | "good") {
    if (!onDemoPhoto || busy) return;
    const file = kind === "bad" ? simFiles(step)?.bad : simPhotoFor(step, false);
    if (file) { sim.current.used.add(file); await onDemoPhoto(file, step.retakeOf, kind === "bad" || !step.retakeOf ? simTarget(step) : undefined); }
  }

  async function saveNote(payload: { text?: string; audio?: File }) {
    if (!onNote || noteBusy) return;
    setNoteBusy(true);
    try {
      if (await onNote(payload)) {
        setNote("");
        setNoting(false);
        setNotice(de ? "Notiz gespeichert – sie fließt in die Checkliste ein." : "Note saved — it goes into the checklist.");
        if (payload.text) say("you", payload.text);
      }
    } finally { setNoteBusy(false); }
  }

  async function startSimulation() {
    if (!onDemoPhoto) return;
    if (state.current.step.kind === "welcome") await state.current.onCommand("Start guidance");
    // instant photo checks for the demo's test photos (no 20-30 s live analysis); switched back when it ends
    try { await fetch(`/api/projects/${project.id}/guide/demo-mode`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ fast: true }) }); } catch { /* falls back to live checks */ }
    sim.current = { ...sim.current, on: true, used: new Set(), bad: new Set(), steps: 0, shots: 0 };
    setSimDone(false);
    setPaused(false);
    setSimulating(true);
    setSimReady(false);
    for (let n = 0; liveAvailable && !connection.current && sim.current.on && n < 60; n++) {
      await new Promise((resolve) => window.setTimeout(resolve, 200));
    }
    await customerSays(T.uStart);
    if (sim.current.on) setSimReady(true);
  }

  function stopSimulation(done = false) {
    if (done && sim.current.on) void customerSays(T.uBye).finally(() => setSimSays(""));
    else setSimSays("");
    if (sim.current.on) void fetch(`/api/projects/${project.id}/guide/demo-mode`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ fast: false }) }).catch(() => {});
    sim.current.on = false;
    setSimulating(false);
    setSimShot(null);
    setSimDone(done);
  }

  useEffect(() => {
    if (!simulating || !simReady || busy || simShot || speaking) return;
    const timer = window.setTimeout(() => void simulateStep(), 1800);   // give Lena a moment to speak
    return () => window.clearTimeout(timer);
  }, [simulating, simReady, busy, step.key, simShot, speaking]);

  async function simulateStep() {
    if (simStepRunning.current) return;
    simStepRunning.current = true;
    try { await simulateCurrentStep(); } finally { simStepRunning.current = false; }
  }

  async function simulateCurrentStep() {
    const current = state.current.step;
    if (!sim.current.on) return;
    const n = ++sim.current.steps;
    if (n > 80) { stopSimulation(true); return; }
    if (current.kind === "photo") {
      if (sim.current.shots >= SIM_MAX_PHOTOS && !current.retakeOf) { stopSimulation(true); return; }   // demo budget reached (finish a pending retake first)
      const file = simPhotoFor(current);
      if (!file) { await customerSays(T.uCant); await send("Follow up later"); return; }
      sim.current.used.add(file);
      await customerSays(current.retakeOf ? T.uRetake : T.uPhoto);
      const title = step.title;
      setSimShot({ file, title, phase: "shot" });
      await new Promise((resolve) => window.setTimeout(resolve, 1100));
      setSimShot({ file, title, phase: "checking" });
      sim.current.shots += 1;
      try { connection.current?.sendContextualUpdate?.(appMessage("The app is checking the photo. Wait quietly for the result.")); } catch { /* older client */ }
      const updated = await onDemoPhoto?.(file, current.retakeOf, simTarget(current));
      // verdict = what the photo check found for exactly this photo (quality issues → retake)
      const label = updated?.photo_labels?.find((entry) => entry.file === file);
      const retake = Boolean(label?.quality_issues?.length) || (updated?.checklist.flags.some((flag) => flag.code === "retake_photo"
        && !flag.acknowledged && (flag.evidence ?? []).some((evidence) => evidence.file === file)) ?? false);
      setSimShot({ file, title, phase: retake ? "retake" : "good" });
      await new Promise((resolve) => window.setTimeout(resolve, 1800));
      setSimShot(null);
      return;
    }
    if (current.kind === "review") { await customerSays(T.uYes); await send("Confirm all"); return; }
    if (current.kind === "alert") { await customerSays(T.uAlert); await send(current.flag?.append_note ? "Save the note" : "Acknowledge the alert"); return; }
    if (current.kind === "question") {
      const answer = simAnswer(current);
      if (answer) {
        if (n % 3 === 0) await customerTypes(answer); else await customerSays(answer);
        if (await state.current.onCommand(current.items?.[0]?.options?.find((option) => (de ? germanValue(option) : option) === answer) ?? answer)) return;
      }
      await customerSays(T.uCant);
      await send("Follow up later");
      return;
    }
    if (current.kind === "complete") {
      if (current.section) await send("Next");
      else stopSimulation(true);
      return;
    }
    await customerSays(T.uCant);
    await send("Follow up later");
  }

  async function send(text: string, source: "local" | "typed" | "live" = "local") {
    if (!text.trim() || state.current.paused || state.current.busy || inFlight.current) return;
    inFlight.current = true;
    setReply("");
    setNotice("");
    setSavedNote("");
    const activeStep = state.current.step;
    const decision = text.trim().toLowerCase().replace(/[.!?]+$/, "");
    if (/^(?:apply (?:the )?change|änderung anwenden)$/.test(decision)) {
      try { await applyProposal(); } finally { inFlight.current = false; }
      return;
    }
    if (/^(?:cancel (?:the )?change|änderung abbrechen)$/.test(decision)) {
      clearProposal();
      connection.current?.sendUserMessage("[app] The pending change was cancelled. Acknowledge it briefly.");
      inFlight.current = false;
      return;
    }
    const reply = understandReply(text, activeStep);
    if (source === "live" && (reply.kind === "start" || reply.kind === "next" || reply.kind === "navigate")) {
      interactiveNavigationAt.current = performance.now();
    }
    try {
      if (reply.kind === "submit") {
        const summary = propose(text);
        if (summary) connection.current?.sendUserMessage(`[app] Proposed action: ${summary}. Ask the salesperson to say Apply change or Cancel change.`);
        return;
      }
      if (!await state.current.onCommand(text.trim())) {
        if (source === "typed" && connection.current) {
          humanTurn.current = true;
          connection.current.sendUserMessage(text.trim());
        }
        else if (source !== "live") setNotice(langRef.current === "de" ? "Die Antwort konnte nicht zugeordnet werden. Nutzen Sie die Schaltflächen oder nennen Sie das Feld und den Wert." : "I couldn’t match that to this step. Use the controls here or say the field name and the value.");
      } else {
        clearProposal();
        if (reply.kind !== "save_alert_note" || !activeStep.flag?.append_note) return;
        const label = activeStep.flag.append_note.item_title;
        const receipt = de ? `Notiz gespeichert: ${label}.` : `Saved the warning in ${label}.`;
        setSavedNote(receipt);
        connection.current?.sendContextualUpdate(`[app] ${receipt} The alert is acknowledged. Other findings still require their own review.`);
      }
    } finally {
      inFlight.current = false;
    }
  }

  function clearProposal() {
    pending.current = null;
    setProposal(null);
  }

  function propose(command: string) {
    const context = state.current;
    if (context.paused || context.busy || context.cameraOpen || sim.current.on) return null;
    const summary = context.onPropose(command);
    if (!summary) return null;
    const change = { command, summary, revision: context.project.revision, step: context.step.key, section: context.step.section };
    pending.current = change;
    setProposal(change);
    return summary;
  }

  async function applyProposal() {
    const change = pending.current;
    clearProposal();
    const context = state.current;
    if (!change || change.revision !== context.project.revision || change.step !== context.step.key || change.section !== context.step.section) {
      setNotice("The visit changed. Ask Lena to propose the action again.");
      return;
    }
    if (await context.onCommand(change.command, true)) {
      setSavedNote(de ? "Änderung übernommen." : "Change applied.");
      connection.current?.sendUserMessage(`[app] Applied: ${change.summary}. Confirm that the action is complete. Do not ask for approval again.`);
    } else setNotice("The app could not apply that change. Check the current values and try again.");
  }

  useEffect(() => {
    if (pending.current && (pending.current.revision !== project.revision || pending.current.step !== step.key || pending.current.section !== step.section)) {
      clearProposal();
    }
  }, [project.revision, step.key, step.section]);

  function listen(explicit: boolean) {
    if (recognition.current || blocked.current) return;
    const browser = window as Window & { SpeechRecognition?: RecognitionFactory; webkitSpeechRecognition?: RecognitionFactory };
    const Engine = browser.SpeechRecognition ?? browser.webkitSpeechRecognition;
    if (!Engine) {
      if (explicit) setNotice(langRef.current === "de" ? "Spracheingabe ist in diesem Browser nicht verfügbar. Sie können tippen oder die Schaltflächen nutzen." : "Speech input is unavailable in this browser. You can type or use the controls.");
      return;
    }
    const engine = new Engine();
    if (!("processLocally" in engine) && !explicit) return;
    if ("processLocally" in engine) engine.processLocally = true;
    engine.lang = langRef.current === "de" ? "de-DE" : "en-US";
    const requestedStep = state.current.step.key;
    engine.onresult = (event) => {
      const transcript = event.results[0]?.[0]?.transcript ?? "";
      if (!blocked.current && requestedStep === state.current.step.key && transcript.trim()) {
        say("you", transcript);
        void send(transcript);
      }
    };
    engine.onerror = () => { if (explicit) setNotice(langRef.current === "de" ? "Keine Antwort gehört. Bitte erneut versuchen, tippen oder die Schaltflächen nutzen." : "Couldn’t hear a reply. Try again, type, or use the controls."); };
    engine.onend = () => { recognition.current = null; if (active.current) setListening(false); };
    recognition.current = engine;
    try {
      engine.start();
      setListening(true);
    } catch {
      recognition.current = null;
      if (explicit) setNotice(langRef.current === "de" ? "Spracheingabe konnte nicht starten. Sie können tippen oder die Schaltflächen nutzen." : "Voice input could not start. You can type or use the controls.");
    }
  }

  useEffect(() => {
    if (!liveAvailable || started.current) return;
    started.current = true;
    void connect();
  }, [liveAvailable]);

  function switchLanguage(next: "en" | "de") {
    if (next === lang) return;
    setHint(undefined);
    setOverview(undefined);
    setLines([]);
    setLang(next);
    langRef.current = next;
    const open = connection.current;
    connection.current = null;
    setLive(false);
    void (async () => { try { await open?.endSession(); } catch { /* already closed */ } if (liveAvailable) void connect(); })();
  }

  async function connect() {
    if (connectingRef.current || connection.current || !liveAvailable) return;
    connectingRef.current = true;
    announced.current = null;
    humanTurn.current = false;
    activeUtterance.current = null;
    setConnecting(true);
    setNotice("");
    setVoice(false);
    try {
      const session = await fetch(`/api/projects/${project.id}/guide/session?role=sales&lang=${langRef.current}`);
      if (!session.ok) {
        const { detail } = await session.json().catch(() => ({})) as { detail?: string };
        throw new Error(detail ?? "Live Lena is unavailable.");
      }
      const config = await session.json() as { agent_id: string; variables: Record<string, string> };
      const current = step;
      const result = await VoiceConversation.startSession({
        agentId: config.agent_id,
        connectionType: "websocket",
        overrides: { agent: { ...(langRef.current === "de" ? { language: "de" } : {}), firstMessage: greeting } },
        dynamicVariables: {
          ...config.variables,
          route: current.section ?? config.variables.route,
          photo_tasks: "Wait for the salesperson to start or name a section. The app will provide one step at a time.",
        },
        clientTools: {
          get_progress: () => {
            const { step: currentStep, project: currentProject, addressFeedback: lookup } = state.current;
            return JSON.stringify({ section: currentStep.section, step: currentStep.title, instruction: currentStep.prompt,
              started: currentStep.kind !== "welcome", recommended_section: nextGuideSection(currentProject)?.title ?? null,
              saved_property_address: currentProject.metadata.address || null,
              app_busy: state.current.busy, address_lookup_issue: lookup?.message ?? null, suggested_address: lookup?.suggestion ?? null,
              sections: currentProject.sections, fields: currentProject.checklist.items.filter((item) => item.type !== "Image" && item.section === currentStep.section)
                .map(({ title, options, status }) => ({ title, options, status })),
              photos: currentProject.photos.map((file, index) => ({ number: index + 1, file })),
              camera_open: state.current.cameraOpen,
            });
          },
          navigate_visit: async ({ command }: { command?: string }) => {
            if (!command || blocked.current || !humanTurn.current) return "Wait for the salesperson to tell you what they want to do.";
            const turn = activeUtterance.current;
            if (turn?.consumed) return "The app already handled this turn. Read get_progress before continuing.";
            interactiveNavigationAt.current = performance.now();
            if (await state.current.onNavigate(command)) {
              if (turn) turn.consumed = true;
              return "The app accepted the request. Continue with the new app step when available.";
            }
            interactiveNavigationAt.current = -Infinity;
            return "That view isn't available in this visit.";
          },
          propose_visit_action: ({ command }: { command?: string }) => {
            const turn = activeUtterance.current;
            if (state.current.step.kind === "alert" && !/\b(?:set|edit|change|correct|update|record)\b/i.test(turn?.text ?? "")) {
              return "This is an alert. Use perform_visit_action to acknowledge it when explicitly asked. No checklist answer was requested.";
            }
            if (turn?.consumed) return "The app already handled this turn. Read get_progress before continuing.";
            const summary = command && humanTurn.current && propose(command);
            return summary
              ? `Proposed, not applied: ${summary}. Read this exact action and ask the salesperson to say Apply change or Cancel change.`
              : "The app could not match the action to the current visit. Ask for the field name or an available value.";
          },
          perform_visit_action: async (request: GuideAction) => {
            const turn = activeUtterance.current;
            const context = state.current;
            if (!turn || turn.consumed || blocked.current || performance.now() - turn.at > 30000) {
              return "There is no fresh, unused salesperson request. Wait for them to speak.";
            }
            if (turn.step !== context.step.key || turn.section !== context.step.section || turn.revision !== context.project.revision) {
              return "The active step changed after that request. Read get_progress; do not apply the request to the new step.";
            }
            turn.consumed = true;
            if (["start_guidance", "next_section", "open_section"].includes(request.action)) interactiveNavigationAt.current = performance.now();
            if (await context.onAction(request)) {
              return request.action === "acknowledge_alert"
                ? "The active alert was acknowledged. No checklist answer was changed."
                : "The app applied the requested action. Read the updated progress if needed.";
            }
            interactiveNavigationAt.current = -Infinity;
            return "No change was applied. Read the current step and any app feedback before answering.";
          },
          open_camera: () => {
            const context = state.current;
            if (sim.current.on) return "This is a demo: the app takes the photo now. Wait for the result.";
            if (context.cameraOpen) return "The camera is open. The salesperson can say Take the photo or press the shutter.";
            if (context.paused || context.busy || !context.canOpenCamera || !context.autoRetake) {
              return "Use perform_visit_action with open_camera when the salesperson asks to open it. This tool is for an authorized retake.";
            }
            return context.onCamera()
              ? "The camera is open. The salesperson can say Take the photo or press the shutter. Wait for the analysis."
              : "The camera could not be opened yet.";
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
        onError: () => { if (active.current) setNotice(langRef.current === "de" ? "Die Sprachverbindung wurde unterbrochen. Sie können hier fortfahren." : "The live connection was interrupted. You can continue here."); },
        onModeChange: ({ mode }) => {
          if (active.current) {
            setListening(mode === "listening");
            setSpeaking(mode === "speaking");
          }
          if (mode === "listening" && !blocked.current) listenedStep.current = state.current.step.key;
        },
        onMessage: ({ message, source }) => {
          const empty = !message.replace(/[.\s…]/g, "");   // silent mic turns come through as "..."
          if (active.current && !message.startsWith("[app]") && !empty && !(sim.current.on && source !== "ai")) say(source === "ai" ? "lena" : "you", message);
          if (source === "user" && !message.startsWith("[app]") && !empty && !blocked.current) {
            humanTurn.current = true;
            const { step: currentStep, project: currentProject } = state.current;
            activeUtterance.current = { text: message, at: performance.now(), step: currentStep.key,
              section: currentStep.section, revision: currentProject.revision, consumed: false };
            const reply = understandReply(message, currentStep);
            const providerAction = ["start", "next", "navigate", "camera", "shutter", "close_camera", "acknowledge_alert",
              "save_alert_note", "confirm", "defer", "accept_address_suggestion"].includes(reply.kind)
              || (reply.kind === "address" && currentStep.kind === "address")
              || (reply.kind === "edits" && currentStep.kind === "question");
            if (providerAction) return;
            if (listenedStep.current === currentStep.key) void send(message, "live");
          }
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

  const voiceStatus = connecting ? T.connecting
    : live ? paused || busy ? T.paused : speaking ? T.speaking : listening ? T.listening : T.connected
    : liveAvailable ? T.disconnected : T.noLive;

  const tone = connecting ? "connecting" : !live ? "off" : paused || busy ? "paused"
    : speaking ? "speaking" : listening ? "listening" : "connected";
  const dot = { connecting: "bg-sky-400 animate-pulse", off: "bg-ink/30", paused: "bg-amber-400", speaking: "bg-[#7c6cff] animate-pulse",
    listening: "bg-emerald-500 animate-pulse", connected: "bg-sky-400" }[tone];
  const kindLabel = paused ? T.pausedKind : T.kinds[step.kind];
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
          <div role="group" aria-label="Language" className="flex rounded-full bg-white/70 p-0.5 ring-1 ring-ink/10">
            {(["en", "de"] as const).map((code) => (
              <button key={code} type="button" aria-pressed={lang === code} disabled={simulating} onClick={() => switchLanguage(code)}
                className={`rounded-full px-2 py-0.5 text-[11px] font-semibold uppercase transition ${lang === code ? "bg-ink text-white" : "text-ink/60 hover:text-ink"}`}>{code}</button>
            ))}
          </div>
          <button type="button" className={iconBtn} aria-label="Type a reply" aria-expanded={typing} title={de ? "Antwort tippen" : "Type a reply"} onClick={() => setTyping(!typing)}><Keyboard size={17} /></button>
          <button type="button" className={iconBtn} aria-label={paused ? "Resume Lena" : "Pause Lena"} title={paused ? (de ? "Fortsetzen" : "Resume") : (de ? "Pausieren" : "Pause")} onClick={() => setPaused(!paused)}>{paused ? <Play size={17} /> : <Pause size={17} />}</button>
          <button type="button" className={iconBtn} aria-label="End Lena guidance" title={de ? "Beenden" : "End"} onClick={onClose}><X size={17} /></button>
        </header>

        {!welcome && overview && overview.progress.photos_total > 0 && (
          <div className="space-y-1.5">
            <div className="flex items-center gap-2 text-[11px] font-medium text-subtle">
              <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-ink/5">
                <div className="h-full rounded-full bg-gradient-to-r from-[#7c6cff] to-[#38bdf8] transition-all duration-500"
                  style={{ width: `${Math.round(100 * overview.progress.photos_done / overview.progress.photos_total)}%` }} />
              </div>
              <span>{T.photos} {overview.progress.photos_done}/{overview.progress.photos_total}</span>
              {overview.progress.retakes > 0 && <span className="text-red-600">· {overview.progress.retakes} {T.retakes}</span>}
            </div>
            <div className="-mx-1 flex gap-1 overflow-x-auto px-1 pb-0.5">
              {overview.slots.map((slot) => {
                const now = slot.item_id === step.items?.[0]?.id;
                const tone = slot.status === "done" ? "bg-emerald-50 text-emerald-700 ring-emerald-200"
                  : slot.status === "retake" ? "bg-red-50 text-red-700 ring-red-200" : "bg-white/80 text-ink/60 ring-ink/10";
                return <span key={slot.item_id} className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-medium ring-1 ${now ? "bg-ink text-white ring-ink" : tone}`}>
                  {slot.status === "done" ? "✓ " : slot.status === "retake" ? "! " : ""}{(slot.label ?? slot.title ?? "").replace(/ \((readable meter number and reading|Zählernummer und Stand lesbar)\)/, "")}
                </span>;
              })}
            </div>
          </div>
        )}

        <div role="status" className="space-y-1.5">
          <p className="flex items-center gap-1.5 text-[11px] font-semibold tracking-[.14em] text-[#6d5dfc] uppercase">
            {step.kind === "photo" ? <Camera size={13} /> : step.kind === "alert" ? <Warning size={13} /> : <ChatCircleDots size={13} />}
            {kindLabel}{step.retakeOf ? T.retake : ""}
          </p>
          <h3 className="text-xl leading-tight font-semibold tracking-tight">{paused ? T.guidancePaused : (de && welcome ? "Bereit, wenn Sie es sind" : de && step.kind === "photo" && hint?.item_id === step.items?.[0]?.id && hint?.label ? hint.label : step.title)}</h3>
          {!paused && <p className="text-sm leading-relaxed text-ink/70">{instruction}{!de && hint?.item_id === step.items?.[0]?.id && !step.retakeOf ? ` ${hint?.how ?? ""}` : ""}</p>}
          {!paused && step.kind === "photo" && !step.retakeOf && hint?.item_id === step.items?.[0]?.id && hint?.why && (
            <p className="text-xs leading-relaxed text-subtle"><span className="font-semibold text-[#6d5dfc]">{T.why}</span>{hint.why}</p>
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

        {simulating && (
          <p role="status" className="flex items-center gap-2 rounded-2xl bg-[#7c6cff]/10 px-3 py-2.5 text-xs font-medium text-[#5b4bd6] ring-1 ring-[#7c6cff]/20">
            <PlayCircle size={16} weight="fill" className="shrink-0" /> {T.demoRunning}
          </p>
        )}
        {lines.length > 0 && (
          <div className="max-h-32 space-y-1.5 overflow-y-auto" aria-live="polite">
            {lines.slice(-4).map((line, index) => (
              <div key={index} className={`max-w-[85%] rounded-2xl px-3 py-1.5 text-xs ${line.who === "lena"
                ? "rounded-bl-md bg-white/85 text-ink ring-1 ring-ink/5" : "ml-auto rounded-br-md bg-ink text-white"}`}>
                <span className={`block text-[10px] font-semibold tracking-wide uppercase ${line.who === "lena" ? "text-[#6d5dfc]" : "text-white/60"}`}>{line.who === "lena" ? T.lena : T.you}</span>
                {line.text}
              </div>
            ))}
          </div>
        )}
        {simDone && !simulating && (
          <p role="status" className="rounded-2xl bg-emerald-50 px-3 py-2.5 text-xs font-medium text-emerald-800 ring-1 ring-emerald-200">
            {T.demoDone}
          </p>
        )}
        {savedNote && <p role="status" className="rounded-2xl bg-green-soft px-3 py-2 text-xs font-medium text-green-deep">{savedNote}</p>}
        {proposal && <div className="space-y-2 rounded-2xl bg-white/85 p-3 text-xs ring-1 ring-ink/5">
          <p role="status" className="font-medium">{proposal.summary}</p>
          <div className="flex gap-2">
            <button type="button" className={`${pillBtn} bg-ink text-white`} disabled={busy} onClick={() => void send("Apply change")}>{de ? "Änderung anwenden" : "Apply change"}</button>
            <button type="button" className={`${pillBtn} bg-well text-ink`} onClick={clearProposal}>{de ? "Abbrechen" : "Cancel"}</button>
          </div>
        </div>}

        {busy && !paused && (
          <p role="status" className={`flex items-start gap-2 rounded-2xl px-3 py-2.5 text-xs leading-snug ring-1 ${slow ? "bg-amber-soft text-amber ring-amber-line" : "bg-white/75 text-ink/70 ring-ink/5"}`}>
            {slow ? <Warning size={15} className="mt-px shrink-0" /> : <CircleNotch size={15} className="mt-px shrink-0 animate-spin" />}
            <span>{slow ? T.slow : T.working}</span>
          </p>
        )}

        {!paused && (
          <>
            <div className="flex flex-wrap gap-2">
              {welcome && <button type="button" className={`${pillBtn} flex-1 bg-ink text-white hover:bg-ink/85`} disabled={busy}
                onClick={() => void send("Start guidance")}>{startLabel}<ArrowRight size={16} /></button>}
              {step.kind === "photo" && <button type="button" className={`${pillBtn} flex-1 bg-ink text-white hover:bg-ink/85`} disabled={!canOpenCamera || busy} onClick={onCamera}><Camera size={17} weight="bold" />{step.retakeOf ? T.retakePhoto : T.openCamera}</button>}
              {step.kind === "review" && <button type="button" className={`${pillBtn} flex-1 bg-ink text-white hover:bg-ink/85`} disabled={busy} onClick={() => void send("Confirm all")}><Check size={17} weight="bold" />{T.confirm}</button>}
              {step.kind === "alert" && <button type="button" className={`${pillBtn} flex-1 bg-ink text-white hover:bg-ink/85`} disabled={busy}
                onClick={() => void send(step.flag?.append_note ? "Save the note" : "Acknowledge the alert")}><Check size={17} weight="bold" />
                {step.flag?.append_note ? (de ? "Notiz speichern" : "Save note") : (de ? "Hinweis bestätigen" : "Acknowledge alert")}</button>}
              {!welcome && step.section && <button type="button" className={`${pillBtn} bg-white text-ink ring-1 ring-ink/10 hover:bg-white/70`} disabled={busy}
                onClick={() => void send(step.kind === "complete" ? "Next" : "Follow up later")}>{step.kind === "complete" ? <>{T.cont} <ArrowRight size={16} /></> : T.followUp}</button>}
            </div>
            {onDemoPhoto && step.kind === "photo" && !simulating && (
              <div className="flex flex-wrap gap-1.5">
                {!step.retakeOf && simFiles(step)?.bad &&
                  <button type="button" className={`${pillBtn} !min-h-8 !px-3 !text-xs bg-white text-red-700 ring-1 ring-red-200 hover:bg-red-50`} disabled={busy} onClick={() => void demoPhoto("bad")}>{T.demoBad}</button>}
                <button type="button" className={`${pillBtn} !min-h-8 !px-3 !text-xs bg-white text-emerald-700 ring-1 ring-emerald-200 hover:bg-emerald-50`} disabled={busy} onClick={() => void demoPhoto("good")}>{T.demoGood}</button>
              </div>
            )}
            {!welcome && onNote && !simulating && (
              <div className="space-y-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  <VoiceNoteButton lang={lang} busy={noteBusy || busy} onRecorded={(audio) => void saveNote({ audio })} onError={(message) => setNotice(message)} />
                  <button type="button" className={`${pillBtn} !min-h-9 !px-3 !text-xs bg-white text-ink ring-1 ring-ink/10 hover:bg-white/70`}
                    aria-expanded={noting} onClick={() => setNoting(!noting)}><NotePencil size={15} />{T.typeNote}</button>
                </div>
                {noting && (
                  <form className="flex gap-2" onSubmit={(event) => { event.preventDefault(); if (note.trim()) void saveNote({ text: note.trim() }); }}>
                    <input aria-label={T.typeNote} placeholder={T.notePh} value={note} autoFocus onChange={(event) => setNote(event.target.value)}
                      className="min-h-10 min-w-0 flex-1 rounded-full bg-white px-4 text-sm text-ink ring-1 ring-ink/10 placeholder:text-ink/40 focus:ring-[#7c6cff] focus:outline-none" />
                    <button type="submit" className={`${pillBtn} bg-ink text-white`} disabled={!note.trim() || noteBusy}>{T.save}</button>
                  </form>
                )}
              </div>
            )}
            {!welcome && onDemoPhoto && (simulating
              ? <button type="button" className={`${pillBtn} w-full bg-white text-ink ring-1 ring-ink/10 hover:bg-white/70`} onClick={() => stopSimulation()}><Stop size={16} weight="fill" />{T.stop}</button>
              : <button type="button" className={`${pillBtn} w-full bg-gradient-to-r from-[#7c6cff] to-[#38bdf8] text-white shadow-sm hover:opacity-90`} disabled={busy} onClick={() => void startSimulation()}><PlayCircle size={17} weight="fill" />{T.simulate}</button>)}
            {typing && (
              <form className="flex gap-2" onSubmit={(event) => { event.preventDefault(); say("you", reply); void send(reply, "typed"); }}>
                <input aria-label="Reply to Lena" placeholder={T.reply} value={reply} autoFocus
                  onChange={(event) => setReply(event.target.value)} className="min-h-10 min-w-0 flex-1 rounded-full bg-white px-4 text-sm text-ink ring-1 ring-ink/10 placeholder:text-ink/40 focus:ring-[#7c6cff] focus:outline-none" />
                <button type="submit" className={`${pillBtn} bg-ink text-white`} disabled={!reply.trim() || busy}>{T.send}</button>
              </form>
            )}
            {!live && !connecting && (
              <div className="flex flex-wrap items-center gap-2">
                {liveAvailable && <button type="button" className={`${pillBtn} !min-h-9 !px-3 !text-xs bg-white text-ink ring-1 ring-ink/10 hover:bg-white/70`} onClick={() => void connect()}><Microphone size={15} />{T.reconnect}</button>}
                {!liveAvailable && canSpeak && <button type="button" className={`${pillBtn} !min-h-9 !px-3 !text-xs text-ink/70 hover:bg-ink/5`}
                  aria-pressed={voice} onClick={() => setVoice(!voice)}>{voice ? (de ? "Gerätestimme an" : "Device voice on") : (de ? "Auf dem Gerät vorlesen" : "Read aloud on device")}</button>}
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
      {simShot && createPortal(
        <div className="fixed inset-0 z-[80] flex flex-col items-center justify-center gap-3 bg-ink/85 p-5 text-white">
          <p className="text-[11px] font-semibold tracking-[.14em] text-[#c4b5fd] uppercase">{T.demoCamera}</p>
          <p className="text-center text-lg font-semibold">{simShot.title}</p>
          <div className="relative aspect-[3/4] w-full max-w-[17rem] overflow-hidden rounded-3xl ring-4 ring-white/20">
            <img src={`/api/photos/${encodeURIComponent(simShot.file)}`} alt="" className="h-full w-full object-cover" />
            {simShot.phase === "shot" && <div className="absolute inset-0 animate-pulse bg-white/40" />}
            <div className={`absolute inset-x-0 bottom-0 px-3 py-2.5 text-center text-sm font-semibold ${
              simShot.phase === "good" ? "bg-emerald-600" : simShot.phase === "retake" ? "bg-red-600" : "bg-ink/80"}`}>
              {simShot.phase === "shot" ? T.taking : simShot.phase === "checking" ? T.checking : simShot.phase === "good" ? T.good : T.bad}
            </div>
          </div>
        </div>,
        document.body,
      )}
    </section>
  );
}
