import React, { useEffect, useRef, useState } from "react";
import { MicrophoneSlash, Microphone, PhoneDisconnect, PhoneCall, PaperPlaneRight } from "@phosphor-icons/react";
import { VoiceConversation } from "@elevenlabs/client";
import { Button, ReviewSheet } from "../../design-system";
import { voiceSession } from "../../api/voiceApi";

type CallState = "idle" | "connecting" | "live" | "ended" | "error";
type Lang = "en" | "de";

interface Line {
  who: "agent" | "user";
  text: string;
}

interface VoiceCallSheetProps {
  open: boolean;
  visitKey: string;
  /** compact the sheet (the call keeps running; the VoiceFab pulses and reopens it) */
  onCompact: () => void;
  /** called once when the call ends, with the ElevenLabs conversation id → pull the answers in */
  onFinished: (conversationId: string) => void;
  onLiveChange: (live: boolean) => void;
}

/**
 * In-app voice agent call (ElevenLabs Agents over WebSocket, @elevenlabs/client). Runs inside the mobile app —
 * the app is a top-level page, so the browser grants the microphone here. Nothing is stored from the call except
 * what the pull step verifies against the conversation transcript.
 */
export const VoiceCallSheet: React.FC<VoiceCallSheetProps> = ({ open, visitKey, onCompact, onFinished, onLiveChange }) => {
  const [state, setState] = useState<CallState>("idle");
  const [name, setName] = useState("Lena");
  const [openCount, setOpenCount] = useState<string | undefined>();
  const [lang, setLang] = useState<Lang>(navigator.language?.toLowerCase().startsWith("de") ? "de" : "en");
  const [lines, setLines] = useState<Line[]>([]);
  const [speaking, setSpeaking] = useState(false);
  const [muted, setMuted] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [reply, setReply] = useState("");
  const conv = useRef<VoiceConversation | null>(null);
  const convId = useRef<string | null>(null);
  const orb = useRef<HTMLDivElement | null>(null);
  const finished = useRef(false);
  const starting = useRef(false);

  // leaving the visit unmounts the sheet: end the call so the microphone and WebSocket never stay open
  useEffect(() => () => {
    finished.current = true;
    void conv.current?.endSession();
    conv.current = null;
  }, []);

  useEffect(() => {
    if (!open || state !== "idle") return;
    voiceSession(visitKey)
      .then((s) => {
        setName(s.name);
        setOpenCount(s.open);
      })
      .catch(() => undefined);
  }, [open, visitKey, state]);

  // call timer + orb reacting to both voices
  useEffect(() => {
    if (state !== "live") return;
    const t0 = Date.now();
    const tick = window.setInterval(() => setSeconds(Math.floor((Date.now() - t0) / 1000)), 500);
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
  }, [state]);

  const [endNote, setEndNote] = useState<string | null>(null);
  const finish = () => {
    if (finished.current) return;
    finished.current = true;
    conv.current = null;
    setState("ended");
    onLiveChange(false);
    if (convId.current) {
      setEndNote(null);
      onFinished(convId.current);
    } else {
      setEndNote("The call ended before it connected — nothing to add.");
    }
  };

  const start = async () => {
    if (starting.current || conv.current) return;   // ref, not state: two fast taps can't open two calls
    starting.current = true;
    setError(null);
    setEndNote(null);
    setLines([]);
    setSeconds(0);
    setMuted(false);
    convId.current = null;
    finished.current = false;
    setState("connecting");
    try {
      const s = await voiceSession(visitKey);
      setName(s.name);
      conv.current = await VoiceConversation.startSession({
        agentId: s.agent_id,
        connectionType: "websocket",
        dynamicVariables: s.variables,
        ...(lang === "de" ? { overrides: { agent: { language: "de" } } } : {}),
        onConnect: ({ conversationId }) => {
          convId.current = conversationId;
          setState("live");
          onLiveChange(true);
        },
        onDisconnect: () => finish(),
        onError: (message: unknown) => setError(String((message as { message?: string })?.message ?? message)),
        onModeChange: ({ mode }) => setSpeaking(mode === "speaking"),
        onMessage: ({ message, source }) =>
          setLines((prev): Line[] => [...prev, { who: (source === "ai" ? "agent" : "user") as Line["who"], text: message }].slice(-6)),
      } as Parameters<typeof VoiceConversation.startSession>[0]);
      if (finished.current) {                // disconnected (or unmounted) while connecting
        await conv.current?.endSession();
        conv.current = null;
        return;
      }
      convId.current = conv.current.getId?.() ?? convId.current;
    } catch (e) {
      const denied = ["NotAllowedError", "PermissionDeniedError"].includes((e as { name?: string })?.name ?? "");
      setError(denied ? "Allow the microphone for this page and tap again." : "Could not connect to the voice agent.");
      setState("error");
      conv.current = null;
    } finally {
      starting.current = false;
    }
  };

  const end = async () => {
    try {
      await conv.current?.endSession();
    } finally {
      finish();
    }
  };

  // noisy room: type the answer instead of saying it (part of the call transcript, so it's pulled in like speech)
  const sendReply = () => {
    const t = reply.trim();
    if (!t || !conv.current) return;
    conv.current.sendUserMessage(t);
    setLines((prev): Line[] => [...prev, { who: "user" as const, text: t }].slice(-6));
    setReply("");
  };

  const toggleMute = () => {
    const next = !muted;
    setMuted(next);
    conv.current?.setMicMuted(next);
  };

  const live = state === "live";
  const mmss = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
  const statusText =
    state === "connecting" ? "Connecting…" : live ? (speaking ? `${name} is speaking` : "Listening…") : state === "ended" ? (endNote ?? "Call ended — answers are being added") : "Ready";

  return (
    <ReviewSheet
      open={open}
      eyebrow={`Voice agent · ${lang === "de" ? "Deutsch" : "English"}${live ? ` · ${mmss}` : ""}`}
      title={`${name} · Before you leave`}
      subtitle={openCount ? `${openCount} things still open for this visit` : undefined}
      onCompactToToast={onCompact}
      footer={
        <div className="flex w-full flex-wrap items-center gap-2">
          {live ? (
            <>
              <Button
                variant="outline"
                leftIcon={muted ? <MicrophoneSlash size={18} weight="bold" /> : <Microphone size={18} weight="bold" />}
                onClick={toggleMute}
              >
                {muted ? "Unmute" : "Mute"}
              </Button>
              <Button variant="danger" leftIcon={<PhoneDisconnect size={18} weight="bold" />} onClick={end} className="ml-auto">
                End call
              </Button>
            </>
          ) : (
            <Button
              variant="primary"
              fullWidth
              leftIcon={<PhoneCall size={18} weight="bold" />}
              onClick={start}
              disabled={state === "connecting"}
            >
              {state === "ended" ? `Call ${name} again` : state === "connecting" ? "Connecting…" : `Start call with ${name}`}
            </Button>
          )}
        </div>
      }
    >
      <div className="flex flex-col items-center gap-4 py-2">
        {!live && state !== "connecting" && (
          <div className="flex gap-2" role="group" aria-label="Call language">
            {(["en", "de"] as Lang[]).map((l) => (
              <Button key={l} size="sm" variant={lang === l ? "primary" : "outline"} onClick={() => setLang(l)}>
                {l === "en" ? "English" : "Deutsch"}
              </Button>
            ))}
          </div>
        )}

        {/* orb: Royal → Solar Gold while the agent speaks; scales with both voices */}
        <div className="grid h-44 w-44 place-items-center rounded-full border-2 border-[#C7D4F5] bg-[#F2F5FC]">
          <div
            ref={orb}
            className={`grid h-32 w-32 place-items-center rounded-full text-white shadow-[0_8px_30px_rgba(7,27,113,0.3)] transition-colors duration-300 ${
              speaking ? "bg-[#FFC043] text-[#071B71]" : "bg-[#13288A]"
            } ${state === "connecting" ? "animate-pulse" : ""}`}
          >
            <span className="text-4xl font-extrabold">{name.charAt(0)}</span>
          </div>
        </div>
        <p className="text-sm font-extrabold text-[#13288A]" aria-live="polite">
          {statusText}
        </p>

        <div className="w-full space-y-2" aria-live="polite">
          {lines.map((l, i) => (
            <div
              key={i}
              className={`max-w-[88%] rounded-2xl border-2 px-3 py-2 text-sm font-bold ${
                l.who === "agent"
                  ? "border-[#C7D4F5] bg-white text-[#071B71]"
                  : "ml-auto border-[#FFC043] bg-[#FFF6DC] text-[#071B71]"
              }`}
            >
              <span className="mb-0.5 block text-[10px] font-extrabold tracking-wide text-[#586A9C] uppercase">
                {l.who === "agent" ? name : "You"}
              </span>
              {l.text}
            </div>
          ))}
          {!lines.length && !live && (
            <p className="text-center text-xs font-bold text-[#586A9C]">
              {name} asks only what is still open — conflicts first. When the call ends, the answers land on the
              checklist with your own words as evidence.
            </p>
          )}
        </div>

        {live && (
          <div className="flex w-full items-center gap-2">
            <label htmlFor="call-reply" className="sr-only">Type your answer</label>
            <input
              id="call-reply"
              value={reply}
              maxLength={500}
              onChange={(e) => {
                setReply(e.target.value);
                conv.current?.sendUserActivity();     // typing: don't let the agent talk over you
              }}
              onKeyDown={(e) => e.key === "Enter" && sendReply()}
              placeholder={`Too noisy? Type your answer to ${name}…`}
              className="h-11 min-w-0 flex-1 rounded-xl border-2 border-[#C7D4F5] bg-white px-3 text-sm font-bold text-[#071B71] placeholder:text-[#586A9C] focus:border-[#13288A] focus:outline-none"
            />
            <Button size="sm" variant="primary" leftIcon={<PaperPlaneRight size={16} weight="bold" />} onClick={sendReply} disabled={!reply.trim()}>
              Send
            </Button>
          </div>
        )}

        {error && (
          <p className="w-full rounded-xl border-2 border-[#F8B4B4] bg-[#FEE8E8] px-3 py-2 text-xs font-extrabold text-[#991B1B]">
            {error}
          </p>
        )}
      </div>
    </ReviewSheet>
  );
};
