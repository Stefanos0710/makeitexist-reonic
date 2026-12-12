import React, { useEffect, useRef, useState } from "react";
import {
  Microphone,
  MicrophoneSlash,
  PhoneDisconnect,
  PaperPlaneRight,
  Sparkle,
  SpeakerHigh,
  SpeakerSlash,
  ArrowRight,
  WarningCircle,
} from "@phosphor-icons/react";
import { VoiceConversation } from "@elevenlabs/client";
import { Button, ReviewSheet } from "../design-system";
import {
  copilotApi,
  type LenaOpenItem,
  type LenaSession,
} from "../api/copilotApi";

import { VoiceWaveform } from "./voice/VoiceWaveform";

interface SendLenaSheetProps {
  open: boolean;
  projectId: string;
  onClose: () => void;
  onSubmitPull: (payload: {
    conversation_id?: string;
    item_ids?: string[];
    answers?: { item_id?: string; question: string; answer: string }[];
  }) => Promise<boolean>;
}

type CallState = "idle" | "connecting" | "live" | "ended" | "error";
type Lang = "en" | "de";

interface Line {
  who: "agent" | "user";
  text: string;
}

function questionFor(it: LenaOpenItem): string {
  if (it.status === "conflict") {
    return `For "${it.title}", sources disagree — which value should we put down?`;
  }
  const t = it.title.trim();
  return t.endsWith("?") ? t : `What should we record for "${t}"?`;
}

export const SendLenaSheet: React.FC<SendLenaSheetProps> = ({
  open,
  projectId,
  onClose,
  onSubmitPull,
}) => {
  const [session, setSession] = useState<LenaSession | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [running, setRunning] = useState(false);
  const [liveFlow, setLiveFlow] = useState(false);
  const [saving, setSaving] = useState(false);
  const activeSelection = useRef<string[]>([]);
  const visible = useRef(open);
  visible.current = open;
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [textDraft, setTextDraft] = useState("");
  const [turnIdx, setTurnIdx] = useState(0);
  const [voiceOn, setVoiceOn] = useState(true);
  const [callState, setCallState] = useState<CallState>("idle");
  const [lang, setLang] = useState<Lang>(
    navigator.language?.toLowerCase().startsWith("de") ? "de" : "en"
  );
  const [lines, setLines] = useState<Line[]>([]);
  const [speaking, setSpeaking] = useState(false);
  const [muted, setMuted] = useState(false);
  const [listening, setListening] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const conv = useRef<VoiceConversation | null>(null);
  const convId = useRef<string | null>(null);
  const orb = useRef<HTMLDivElement | null>(null);
  const finished = useRef(false);
  const starting = useRef(false);

  const speak = (text: string) => {
    if (!voiceOn || typeof window === "undefined" || !("speechSynthesis" in window)) return;
    try {
      window.speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text);
      u.lang = lang === "de" ? "de-DE" : "en-US";
      u.onstart = () => setSpeaking(true);
      u.onend = () => setSpeaking(false);
      u.onerror = () => setSpeaking(false);
      window.speechSynthesis.speak(u);
    } catch {
      // ignore TTS errors in headless browsers
    }
  };

  useEffect(() => {
    if (!open) {
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
      }
      return;
    }
    setSession(null);
    setError(null);
    setSelected([]);
    setRunning(false);
    setLiveFlow(false);
    setSaving(false);
    setDrafts({});
    setTextDraft("");
    setTurnIdx(0);
    setLines([]);
    setSeconds(0);
    setCallState("idle");

    let active = true;
    copilotApi.getLenaSession(projectId)
      .then((response) => { if (active) setSession(response); })
      .catch(() => { if (active) setError("Could not load open questions."); });
    return () => { active = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, projectId]);

  useEffect(() => {
    return () => {
      finished.current = true;
      void conv.current?.endSession();
      conv.current = null;
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  useEffect(() => {
    if (callState !== "live") return;
    const t0 = Date.now();
    const tick = window.setInterval(
      () => setSeconds(Math.floor((Date.now() - t0) / 1000)),
      500
    );
    let raf = 0;
    const loop = () => {
      const c = conv.current;
      if (c && orb.current) {
        const v = Math.max(c.getInputVolume?.() ?? 0, c.getOutputVolume?.() ?? 0);
        orb.current.style.transform = `scale(${1 + Math.min(0.28, v * 1.3)})`;
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => {
      window.clearInterval(tick);
      cancelAnimationFrame(raf);
    };
  }, [callState]);

  const finishLiveCall = async () => {
    if (finished.current) return;
    finished.current = true;
    conv.current = null;
    setCallState("ended");
    if (convId.current) {
      setSaving(true);
      const saved = await onSubmitPull({ conversation_id: convId.current, item_ids: activeSelection.current });
      setSaving(false);
      if (saved && visible.current) onClose();
      else if (!saved) setError("Could not save the conversation yet. Retrieve the answers to try again.");
    } else {
      setError("Call ended before connecting.");
    }
  };

  const startLiveCall = async (s: LenaSession) => {
    if (!s.agent_id || starting.current || conv.current) return;
    starting.current = true;
    setError(null);
    setLines([]);
    setSeconds(0);
    setMuted(false);
    convId.current = null;
    finished.current = false;
    setCallState("connecting");
    try {
      conv.current = await VoiceConversation.startSession({
        agentId: s.agent_id,
        connectionType: "websocket",
        dynamicVariables: {
          ...s.variables,
          open_questions: s.open_items.map(questionFor).join("\n"),
          n_open: String(s.open_items.length),
        },
        ...(lang === "de" ? { overrides: { agent: { language: "de" } } } : {}),
        onConnect: ({ conversationId }) => {
          convId.current = conversationId;
          setCallState("live");
        },
        onDisconnect: () => { void finishLiveCall(); },
        onError: (msg: unknown) =>
          setError(String((msg as { message?: string })?.message ?? msg)),
        onModeChange: ({ mode }) => setSpeaking(mode === "speaking"),
        onMessage: ({ message, source }) =>
          setLines((prev): Line[] =>
            [...prev, { who: (source === "ai" ? "agent" : "user") as Line["who"], text: message }].slice(-6)
          ),
      } as Parameters<typeof VoiceConversation.startSession>[0]);
      if (finished.current || !visible.current) {
        await conv.current?.endSession();
        conv.current = null;
        return;
      }
      convId.current = conv.current.getId?.() ?? convId.current;
    } catch (e) {
      const denied = ["NotAllowedError", "PermissionDeniedError"].includes(
        (e as { name?: string })?.name ?? ""
      );
      setError(
        denied
          ? "Allow microphone access for live ElevenLabs audio."
          : "Could not connect to live ElevenLabs agent."
      );
      setCallState("error");
      conv.current = null;
    } finally {
      starting.current = false;
    }
  };

  const endLiveCall = async () => {
    if (liveFlow) {
      try {
        await conv.current?.endSession();
      } finally {
        await finishLiveCall();
      }
      return;
    }
    await submitLocalConversation();
  };

  const available = session?.open_items ?? [];
  const openItems = available.filter((item) => selected.includes(item.id));
  const begin = (useVoice: boolean) => {
    if (!session || !openItems.length) return;
    activeSelection.current = selected;
    setRunning(true);
    setLiveFlow(useVoice);
    if (useVoice) {
      void startLiveCall({ ...session, open_items: openItems });
    } else {
      const first = questionFor(openItems[0]);
      setLines([{ who: "agent", text: first }]);
      setCallState("live");
      speak(first);
    }
  };
  const currentItem = openItems[turnIdx];

  const advanceLocalTurn = (answerText?: string) => {
    if (!currentItem) return;
    const clean = answerText?.trim();
    const nextDrafts = clean ? { ...drafts, [currentItem.id]: clean } : drafts;
    if (clean) setDrafts(nextDrafts);
    setTextDraft("");

    const userLine: Line[] = clean ? [{ who: "user", text: clean }] : [{ who: "user", text: "Skip for now" }];
    const nextIdx = turnIdx + 1;
    if (nextIdx < openItems.length) {
      const nextQ = questionFor(openItems[nextIdx]);
      const reply = clean
        ? `Got it, "${clean}" noted. Next up: ${nextQ}`
        : `No problem, we'll skip that. Next: ${nextQ}`;
      setLines((prev): Line[] => [...prev, ...userLine, { who: "agent" as const, text: reply }].slice(-6));
      setTurnIdx(nextIdx);
      speak(reply);
    } else {
      const count = Object.keys(nextDrafts).length;
      const doneMsg =
        count > 0
          ? `Thanks! That covers all ${count} answers — tap "Apply & Verify" so you can confirm them.`
          : "All skipped for now — you can still edit fields directly in the checklist.";
      setLines((prev): Line[] => [...prev, ...userLine, { who: "agent" as const, text: doneMsg }].slice(-6));
      setTurnIdx(nextIdx);
      speak(doneMsg);
    }
  };

  const dictateCurrent = () => {
    const w = window as unknown as {
      SpeechRecognition?: new () => {
        lang: string;
        onresult: (ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
        onend: () => void;
        onerror: () => void;
        start: () => void;
      };
      webkitSpeechRecognition?: new () => {
        lang: string;
        onresult: (ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
        onend: () => void;
        onerror: () => void;
        start: () => void;
      };
    };
    const SR = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (!SR) return;
    const rec = new SR();
    rec.lang = lang === "de" ? "de-DE" : "en-US";
    setListening(true);
    rec.onresult = (ev) => {
      const t = ev.results?.[0]?.[0]?.transcript;
      if (t) advanceLocalTurn(t);
    };
    rec.onend = () => setListening(false);
    rec.onerror = () => setListening(false);
    rec.start();
  };

  const answeredList = openItems
    .filter((it) => (drafts[it.id] ?? "").trim().length > 0)
    .map((it) => ({
      item_id: it.id,
      question: questionFor(it),
      answer: drafts[it.id].trim(),
    }));

  const submitLocalConversation = async () => {
    if (!answeredList.length) return;
    setSaving(true);
    const saved = await onSubmitPull({ item_ids: activeSelection.current, answers: answeredList });
    setSaving(false);
    if (saved) onClose();
    else setError("Could not save the answers. Try applying them again.");
  };

  const close = () => {
    if (liveFlow && conv.current) void conv.current.endSession();
    onClose();
  };

  const live = callState === "live";
  const mmss = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;

  return (
    <ReviewSheet
      compact
      open={open}
      eyebrow={liveFlow && live ? `Live call · ${mmss}` : undefined}
      title="Lena follow-up"
      onCompactToToast={close}
      footer={running ? (
        <div className="flex justify-end">
          {liveFlow && live ? (
            <Button
              variant="danger"
              size="sm"
              leftIcon={<PhoneDisconnect size={16} weight="regular" />}
              onClick={endLiveCall}
            >
              End call & apply
            </Button>
          ) : liveFlow && convId.current ? (
            <Button size="sm" disabled={saving} onClick={() => { finished.current = false; void finishLiveCall(); }}>
              {saving ? "Retrieving…" : "Retrieve answers"}
            </Button>
          ) : !liveFlow ? (
            <Button
              variant="primary"
              size="sm"
              disabled={saving || answeredList.length === 0}
              leftIcon={<PaperPlaneRight size={16} weight="regular" />}
              onClick={() => void submitLocalConversation()}
            >
              {answeredList.length > 0 ? `Apply ${answeredList.length} & verify` : "Apply answers"}
            </Button>
          ) : null}
        </div>
      ) : undefined}
    >
      {error && (
        <div role="alert" className="rounded-xl border border-red bg-red-soft px-3 py-2 [overflow-wrap:anywhere] text-xs font-semibold text-red-deep">
          {error}
        </div>
      )}

      {!running && (
        <div className="space-y-3">
          {session && available.length === 0 ? <p className="text-sm text-muted">There are no open questions Lena can ask right now.</p>
            : <p className="text-sm text-muted">Choose the open questions to ask the customer.</p>}
          <div className="divide-y divide-line rounded-panel border border-line bg-paper">
            {available.map((item) => <label key={item.id} className="flex cursor-pointer items-start gap-3 p-3 text-sm">
              <input type="checkbox" className="mt-1 accent-action" checked={selected.includes(item.id)}
                onChange={(event) => setSelected(event.target.checked ? [...selected, item.id] : selected.filter((id) => id !== item.id))} />
              <span>{questionFor(item)}</span>
            </label>)}
          </div>
          <div className="flex flex-wrap gap-2">
            {session?.live_enabled && <Button size="sm" disabled={!selected.length} onClick={() => begin(true)}>Start live follow-up</Button>}
            {available.length > 0 && <Button size="sm" variant="outline" disabled={!selected.length} onClick={() => begin(false)}>Enter customer answers</Button>}
          </div>
        </div>
      )}
      {running && <>
      {/* Conversational Lena Voice Call Panel */}
      <div className="rounded-panel border border-line bg-well p-3 text-ink sm:p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 flex-[1_1_10rem] items-center gap-2">
            <div
              ref={orb}
              className={`flex size-9 shrink-0 items-center justify-center rounded-full transition-transform ${
                speaking ? "bg-link text-white" : "bg-graphite text-white"
              }`}
            >
              <Sparkle size={18} weight="regular" />
            </div>
            <div>
              <p className="text-sm font-semibold">
                {callState === "connecting"
                  ? "Calling Lena…"
                  : speaking
                  ? "Lena is speaking…"
                  : listening
                  ? "Listening to your answer…"
                  : `Lena · ${openItems.length} open item${openItems.length === 1 ? "" : "s"}`}
              </p>
              <p className="text-xs text-muted">
                {liveFlow
                  ? "Live voice session"
                  : "Answer by voice or text"}
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            {liveFlow && live ? (
              <button
                type="button"
                onClick={() => {
                  const next = !muted;
                  setMuted(next);
                  conv.current?.setMicMuted(next);
                }}
                aria-label="Toggle microphone mute"
                className="inline-flex size-10 cursor-pointer items-center justify-center rounded-xl border border-line bg-paper text-graphite"
              >
                {muted ? <MicrophoneSlash size={16} weight="regular" /> : <Microphone size={16} weight="regular" />}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  const next = !voiceOn;
                  setVoiceOn(next);
                  if (!next && "speechSynthesis" in window) window.speechSynthesis.cancel();
                }}
                aria-label="Toggle Lena voice output"
                className="inline-flex size-10 cursor-pointer items-center justify-center rounded-xl border border-line bg-paper text-graphite"
              >
                {voiceOn ? <SpeakerHigh size={16} weight="regular" /> : <SpeakerSlash size={16} weight="regular" />}
              </button>
            )}
            <button
              type="button"
              onClick={() => setLang((l) => (l === "en" ? "de" : "en"))}
              aria-label={lang === "en" ? "Switch to German" : "Switch to English"}
              className="size-10 cursor-pointer rounded-xl border border-line bg-paper text-xs font-semibold text-graphite"
            >
              {lang.toUpperCase()}
            </button>
          </div>
        </div>

        {(speaking || listening) && <VoiceWaveform recording={listening} />}

        {/* Live Conversational Transcript */}
        {lines.length > 0 && (
          <div className="mt-3 divide-y divide-line rounded-xl border border-line bg-paper px-3 text-sm leading-relaxed wrap-anywhere">
            {lines.map((l, idx) => (
              <p key={idx} className="py-2">
                <span className="mr-2 font-semibold text-link">{l.who === "agent" ? "Lena" : "You"}</span>
                {l.text}
              </p>
            ))}
          </div>
        )}

        {/* Typed reply during live ElevenLabs call (for noisy rooms / silent testing) */}
        {liveFlow && live && (
          <div className="mt-3 flex items-center gap-2">
            <input
              value={textDraft}
              maxLength={500}
              onChange={(e) => {
                setTextDraft(e.target.value);
                conv.current?.sendUserActivity();
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" && textDraft.trim()) {
                  const msg = textDraft.trim();
                  setTextDraft("");
                  setLines((prev): Line[] => [...prev, { who: "user" as const, text: msg }].slice(-6));
                  conv.current?.sendUserMessage(msg);
                }
              }}
              aria-label="Reply to Lena"
              placeholder="Type a reply…"
              className="h-10 min-w-0 flex-1 rounded-xl border border-line bg-paper px-2 text-base placeholder:text-muted"
            />
            <Button
              size="sm"
              variant="primary"
              disabled={!textDraft.trim()}
              onClick={() => {
                const msg = textDraft.trim();
                if (!msg) return;
                setTextDraft("");
                setLines((prev): Line[] => [...prev, { who: "user" as const, text: msg }].slice(-6));
                conv.current?.sendUserMessage(msg);
              }}
            >
              Send
            </Button>
          </div>
        )}
      </div>

      {/* Turn-by-turn interactive answer card when running in-app follow-up */}
      {!liveFlow && currentItem && (
        <div
          className={`rounded-2xl border p-3 ${
            currentItem.status === "conflict"
              ? "border-red-line bg-red-soft"
              : "border-blue-line bg-blue-soft"
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] font-semibold tracking-wider text-link uppercase">
              Question {turnIdx + 1} of {openItems.length}
            </span>
            <span
              className={`rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase ${
                currentItem.status === "conflict"
                  ? "bg-red-soft text-red-deep"
                  : "bg-blue-soft text-link"
              }`}
            >
              {currentItem.status === "conflict" ? "Conflict" : "Missing"}
            </span>
          </div>

          <p className="mt-1.5 [overflow-wrap:anywhere] text-sm font-semibold text-ink">{currentItem.title}</p>

          {currentItem.status === "conflict" && currentItem.note && (
            <p className="mt-1 flex items-start gap-1 text-xs font-semibold text-red-deep">
              <WarningCircle size={13} weight="regular" className="mt-0.5 shrink-0" />
              <span className="min-w-0 [overflow-wrap:anywhere]">{currentItem.note}</span>
            </p>
          )}

          {currentItem.options.length > 0 && (
            <div className="mt-2.5 flex flex-wrap gap-1.5">
              {currentItem.options.map((opt) => (
                <Button
                  key={opt}
                  size="sm"
                  variant="outline"
                  onClick={() => advanceLocalTurn(opt)}
                  className="max-w-full [overflow-wrap:anywhere]"
                >
                  {opt}
                </Button>
              ))}
            </div>
          )}

          <div className="mt-2.5 flex items-center gap-2">
            <button
              type="button"
              onClick={dictateCurrent}
              aria-label="Speak answer"
              className={`inline-flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-xl border ${
                listening
                  ? "border-red-deep bg-red text-white"
                  : "border-blue-line bg-white text-link"
              }`}
            >
              <Microphone size={18} weight="regular" />
            </button>
            <input
              value={textDraft}
              onChange={(e) => setTextDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && textDraft.trim()) advanceLocalTurn(textDraft);
              }}
              aria-label="Answer Lena’s question"
              placeholder="Type an answer…"
              className="h-10 min-w-0 flex-1 rounded-xl border border-blue-line bg-white px-2 text-base font-semibold text-ink outline-none focus:border-link"
            />
            {textDraft.trim() ? (
              <Button size="sm" variant="primary" onClick={() => advanceLocalTurn(textDraft)}>
                Reply
              </Button>
            ) : (
              <Button
                size="sm"
                variant="outline"
                rightIcon={<ArrowRight size={14} weight="regular" />}
                onClick={() => advanceLocalTurn(undefined)}
              >
                Skip
              </Button>
            )}
          </div>
        </div>
      )}
      </>}
    </ReviewSheet>
  );
};
