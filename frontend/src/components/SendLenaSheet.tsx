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

interface SendLenaSheetProps {
  open: boolean;
  projectId: string;
  onClose: () => void;
  onSubmitPull: (payload: {
    conversation_id?: string;
    answers?: { item_id?: string; question: string; answer: string }[];
  }) => void;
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

/**
 * Unified "Send Lena" Voice Follow-Up Sheet:
 * - When ElevenLabs (`ELEVENLABS_AGENT_ID` + `ELEVENLABS_API_KEY`) is configured in `.env`,
 *   immediately starts the live ElevenLabs conversational call and pulls answers on hang-up.
 * - When ElevenLabs keys are not configured locally, runs the same turn-by-turn conversational
 *   Lena follow-up flow directly in-app (browser TTS + SpeechRecognition + 1-tap chips),
 *   so clicking "Send Lena" always begins with Lena's live greeting and walks through gaps.
 */
export const SendLenaSheet: React.FC<SendLenaSheetProps> = ({
  open,
  projectId,
  onClose,
  onSubmitPull,
}) => {
  const [session, setSession] = useState<LenaSession | null>(null);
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
    setError(null);
    setDrafts({});
    setTextDraft("");
    setTurnIdx(0);
    setLines([]);
    setSeconds(0);
    setCallState("idle");

    copilotApi
      .getLenaSession(projectId)
      .then((s) => {
        setSession(s);
        if (s.live_enabled && s.agent_id) {
          void startLiveCall(s);
        } else {
          const nOpen = s.open_items.length;
          const greeting =
            nOpen > 0
              ? `Hi, it's Lena from the planning team. Before you finish up — have you got a minute? There ${
                  nOpen === 1 ? "is 1 item" : `are ${nOpen} things`
                } still open. ${questionFor(s.open_items[0])}`
              : "Hi, it's Lena! Everything looks complete — you're ready to click Finish.";
          setLines([{ who: "agent", text: greeting }]);
          setCallState("live");
          speak(greeting);
        }
      })
      .catch(() => setError("Could not reach Lena session endpoint."));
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

  const finishLiveCall = () => {
    if (finished.current) return;
    finished.current = true;
    conv.current = null;
    setCallState("ended");
    if (convId.current) {
      onSubmitPull({ conversation_id: convId.current });
      onClose();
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
        dynamicVariables: s.variables,
        ...(lang === "de" ? { overrides: { agent: { language: "de" } } } : {}),
        onConnect: ({ conversationId }) => {
          convId.current = conversationId;
          setCallState("live");
        },
        onDisconnect: () => finishLiveCall(),
        onError: (msg: unknown) =>
          setError(String((msg as { message?: string })?.message ?? msg)),
        onModeChange: ({ mode }) => setSpeaking(mode === "speaking"),
        onMessage: ({ message, source }) =>
          setLines((prev): Line[] =>
            [...prev, { who: (source === "ai" ? "agent" : "user") as Line["who"], text: message }].slice(-6)
          ),
      } as Parameters<typeof VoiceConversation.startSession>[0]);
      if (finished.current) {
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
    if (session?.live_enabled) {
      try {
        await conv.current?.endSession();
      } finally {
        finishLiveCall();
      }
      return;
    }
    await submitLocalConversation();
  };

  const openItems = session?.open_items ?? [];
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

  const submitLocalConversation = () => {
    if (!answeredList.length) {
      onClose();
      return;
    }
    onSubmitPull({ answers: answeredList });
    onClose();
  };

  const live = callState === "live";
  const mmss = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;

  return (
    <ReviewSheet
      open={open}
      eyebrow={session?.live_enabled && live ? `Live call · ${mmss}` : undefined}
      title="Lena follow-up"
      onCompactToToast={onClose}
      footer={
        <div className="flex justify-end">
          {session?.live_enabled && live ? (
            <Button
              variant="danger"
              size="sm"
              leftIcon={<PhoneDisconnect size={16} weight="bold" />}
              onClick={endLiveCall}
            >
              End call & apply
            </Button>
          ) : (
            <Button
              variant="gold"
              size="sm"
              disabled={answeredList.length === 0}
              leftIcon={<PaperPlaneRight size={16} weight="bold" />}
              onClick={submitLocalConversation}
            >
              {answeredList.length > 0 ? `Apply ${answeredList.length} & verify` : "Apply answers"}
            </Button>
          )}
        </div>
      }
    >
      {error && (
        <div role="alert" className="rounded-xl border-2 border-[#DC2626] bg-[#FEE8E8] px-3 py-2 [overflow-wrap:anywhere] text-xs font-extrabold text-[#991B1B]">
          {error}
        </div>
      )}

      {/* Conversational Lena Voice Call Panel */}
      <div className="rounded-2xl border-2 border-[#1C36AD] bg-[#071B71] p-3 text-white">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 flex-[1_1_10rem] items-center gap-2">
            <div
              ref={orb}
              className={`flex size-9 shrink-0 items-center justify-center rounded-full border-2 border-[#FFC043] transition-transform ${
                speaking ? "scale-105 bg-[#FFC043] text-[#071B71]" : "bg-[#13288A] text-[#FFC043]"
              }`}
            >
              <Sparkle size={18} weight="bold" />
            </div>
            <div>
              <p className="text-sm font-extrabold">
                {callState === "connecting"
                  ? "Calling Lena…"
                  : speaking
                  ? "Lena is speaking…"
                  : listening
                  ? "Listening to your answer…"
                  : `Lena · ${openItems.length} open item${openItems.length === 1 ? "" : "s"}`}
              </p>
              <p className="text-[11px] font-semibold text-[#B7C6F5]">
                {session?.live_enabled
                  ? "Live voice session"
                  : "Answer by voice or text"}
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            {session?.live_enabled && live ? (
              <button
                type="button"
                onClick={() => {
                  const next = !muted;
                  setMuted(next);
                  conv.current?.setMicMuted(next);
                }}
                aria-label="Toggle microphone mute"
                className="inline-flex size-10 cursor-pointer items-center justify-center rounded-xl border border-[#314BC2] bg-[#13288A] text-[#FFC043]"
              >
                {muted ? <MicrophoneSlash size={16} weight="bold" /> : <Microphone size={16} weight="bold" />}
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
                className="inline-flex size-10 cursor-pointer items-center justify-center rounded-xl border border-[#314BC2] bg-[#13288A] text-[#FFC043]"
              >
                {voiceOn ? <SpeakerHigh size={16} weight="bold" /> : <SpeakerSlash size={16} weight="bold" />}
              </button>
            )}
            <button
              type="button"
              onClick={() => setLang((l) => (l === "en" ? "de" : "en"))}
              aria-label={lang === "en" ? "Switch to German" : "Switch to English"}
              className="size-10 cursor-pointer rounded-xl border border-[#314BC2] bg-[#13288A] text-xs font-extrabold text-[#FFC043]"
            >
              {lang.toUpperCase()}
            </button>
          </div>
        </div>

        {/* Live Conversational Transcript */}
        {lines.length > 0 && (
          <div className="mt-2 space-y-1.5 rounded-xl bg-[#04104A] p-2.5 [overflow-wrap:anywhere] text-xs leading-relaxed">
            {lines.map((l, idx) => (
              <p key={idx} className={l.who === "agent" ? "font-bold text-[#FFC043]" : "text-white"}>
                <span className="uppercase">{l.who === "agent" ? "Lena: " : "You: "}</span>
                {l.text}
              </p>
            ))}
          </div>
        )}

        {/* Typed reply during live ElevenLabs call (for noisy rooms / silent testing) */}
        {session?.live_enabled && live && (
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
              className="h-10 min-w-0 flex-1 rounded-xl border border-[#314BC2] bg-[#04104A] px-2 text-base font-semibold text-white placeholder-[#8FA4E8] outline-none focus:border-[#FFC043]"
            />
            <Button
              size="sm"
              variant="gold"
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
      {!session?.live_enabled && currentItem && (
        <div
          className={`rounded-2xl border-2 p-3 ${
            currentItem.status === "conflict"
              ? "border-[#F8B4B4] bg-[#FFF5F5]"
              : "border-[#93C5FD] bg-[#EFF6FF]"
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] font-extrabold tracking-wider text-[#1D4ED8] uppercase">
              Question {turnIdx + 1} of {openItems.length}
            </span>
            <span
              className={`rounded-full px-2 py-0.5 text-[10px] font-extrabold uppercase ${
                currentItem.status === "conflict"
                  ? "bg-[#FEE8E8] text-[#B91C1C]"
                  : "bg-[#DBEAFE] text-[#1D4ED8]"
              }`}
            >
              {currentItem.status === "conflict" ? "Conflict" : "Missing"}
            </span>
          </div>

          <p className="mt-1.5 [overflow-wrap:anywhere] text-sm font-extrabold text-[#071B71]">{currentItem.title}</p>

          {currentItem.status === "conflict" && currentItem.note && (
            <p className="mt-1 flex items-start gap-1 text-xs font-semibold text-[#B91C1C]">
              <WarningCircle size={13} weight="bold" className="mt-0.5 shrink-0" />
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
              className={`inline-flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-xl border-2 ${
                listening
                  ? "border-[#A31818] bg-[#DC2626] text-white"
                  : "border-[#60A5FA] bg-white text-[#1D4ED8]"
              }`}
            >
              <Microphone size={18} weight="bold" />
            </button>
            <input
              value={textDraft}
              onChange={(e) => setTextDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && textDraft.trim()) advanceLocalTurn(textDraft);
              }}
              aria-label="Answer Lena’s question"
              placeholder="Type an answer…"
              className="h-10 min-w-0 flex-1 rounded-xl border-2 border-[#93C5FD] bg-white px-2 text-base font-semibold text-[#071B71] outline-none focus:border-[#1D4ED8]"
            />
            {textDraft.trim() ? (
              <Button size="sm" variant="primary" onClick={() => advanceLocalTurn(textDraft)}>
                Reply
              </Button>
            ) : (
              <Button
                size="sm"
                variant="outline"
                rightIcon={<ArrowRight size={14} weight="bold" />}
                onClick={() => advanceLocalTurn(undefined)}
              >
                Skip
              </Button>
            )}
          </div>
        </div>
      )}
    </ReviewSheet>
  );
};
