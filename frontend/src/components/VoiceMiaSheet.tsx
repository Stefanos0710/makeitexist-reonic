import React, { useEffect, useRef, useState } from "react";
import {
  Microphone,
  UploadSimple,
  PhoneCall,
  PaperPlaneRight,
  ChatCircleText,
  Sparkle,
} from "@phosphor-icons/react";
import { Button, ReviewSheet } from "../design-system";
import { copilotApi, type MiaState } from "../api/copilotApi";
import { VoiceNoteButton } from "./voice/VoiceNoteButton";

interface VoiceMiaSheetProps {
  open: boolean;
  projectId: string;
  existingNotes: string[];
  transcriptLabel?: string | null;
  onClose: () => void;
  onSubmitVoice: (payload: {
    voice_note?: string;
    transcript_preset?: string;
    transcript_json?: string;
    audio?: File;
  }) => void;
  onSubmitMiaAnswer: (question: string, answer: string) => void;
}

/**
 * Clean, zero-clutter sheet uniting Voice Extraction, Audio STT, Transcript upload,
 * and Mia ("Before You Leave") Assistant — closes immediately into the Toast Stack!
 */
export const VoiceMiaSheet: React.FC<VoiceMiaSheetProps> = ({
  open,
  projectId,
  existingNotes,
  onClose,
  onSubmitVoice,
  onSubmitMiaAnswer,
}) => {
  const jsonRef = useRef<HTMLInputElement | null>(null);
  const audioRef = useRef<HTMLInputElement | null>(null);
  const noteInputRef = useRef<HTMLTextAreaElement | null>(null);

  const [tab, setTab] = useState<"voice" | "mia">("voice");
  const [note, setNote] = useState("");
  const [listening, setListening] = useState(false);
  const [mia, setMia] = useState<MiaState | null>(null);
  const [activeQ, setActiveQ] = useState<string | null>(null);
  const [miaAnswer, setMiaAnswer] = useState("");
  const [showLiveWidget, setShowLiveWidget] = useState(false);

  useEffect(() => {
    if (!open) return;
    copilotApi.getMia(projectId).then(setMia).catch(() => setMia(null));
  }, [open, projectId]);

  const handleMic = () => {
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
    if (!SR) {
      noteInputRef.current?.focus();
      return;
    }
    const rec = new SR();
    rec.lang = "en-US";
    setListening(true);
    rec.onresult = (ev) => {
      const t = ev.results?.[0]?.[0]?.transcript;
      if (t) setNote((prev) => (prev ? `${prev} ${t}` : t));
    };
    rec.onend = () => setListening(false);
    rec.onerror = () => setListening(false);
    rec.start();
  };

  return (
    <ReviewSheet
      open={open}
      title={tab === "voice" ? "Voice notes & transcripts" : "Mia’s open questions"}
      onCompactToToast={onClose}
      footer={tab === "voice" && (
        <div className="flex justify-end">
          <Button
            variant="gold"
            size="sm"
            disabled={!note.trim()}
            leftIcon={<PaperPlaneRight size={16} weight="bold" />}
            onClick={() => {
              onSubmitVoice({ voice_note: note.trim() });
              setNote("");
              onClose();
            }}
          >
            Extract facts
          </Button>
        </div>
      )}
    >
      {/* Clean 2-tab pill switcher */}
      <div className="flex rounded-2xl border-2 border-[#C7D4F5] bg-white p-1">
        <button
          type="button"
          onClick={() => setTab("voice")}
          aria-pressed={tab === "voice"}
          className={`flex min-h-10 min-w-0 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-xl px-1 py-1.5 text-xs font-extrabold transition ${
            tab === "voice" ? "bg-[#071B71] text-white" : "text-[#586A9C] hover:text-[#071B71]"
          }`}
        >
          <ChatCircleText size={16} weight="bold" className="shrink-0" />
          <span>Voice notes</span>
        </button>
        <button
          type="button"
          onClick={() => setTab("mia")}
          aria-pressed={tab === "mia"}
          className={`flex min-h-10 min-w-0 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-xl px-1 py-1.5 text-xs font-extrabold transition ${
            tab === "mia" ? "bg-[#071B71] text-white" : "text-[#586A9C] hover:text-[#071B71]"
          }`}
        >
          <PhoneCall size={16} weight="bold" className="shrink-0" />
          <span>Mia ({mia?.questions.length ?? 0} open)</span>
        </button>
      </div>

      {tab === "voice" ? (
        <>
          {/* Dictate / Type Voice Note */}
          <div className="rounded-2xl border-2 border-[#C7D4F5] bg-white p-3">
            <p className="mb-2 text-xs font-extrabold tracking-wider text-[#13288A] uppercase">
              Visit note
            </p>
            <div className="flex items-start gap-2">
              <button
                type="button"
                onClick={handleMic}
                aria-label="Dictate voice note"
                className={`reonic-tactile inline-flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-xl border-2 border-b-[3px] ${
                  listening
                    ? "border-[#A31818] bg-[#DC2626] text-white"
                    : "border-[#04104A] bg-[#071B71] text-[#FFC043]"
                }`}
              >
                <Microphone size={20} weight="bold" />
              </button>
              <textarea
                ref={noteInputRef}
                rows={3}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                aria-label="Visit note"
                placeholder="Type observations or customer requests…"
                className="min-w-0 flex-1 resize-y rounded-xl border-2 border-[#C7D4F5] bg-[#F8FAFF] p-2.5 text-base font-semibold text-[#071B71] outline-none focus:border-[#071B71]"
              />
            </div>

            <div className="mt-2.5 flex flex-wrap gap-2">
              <VoiceNoteButton
                onRecorded={(file) => {
                  onSubmitVoice({ audio: file });
                  onClose();
                }}
              />

              <input
                ref={audioRef}
                type="file"
                accept="audio/*,.m4a,.mp3,.wav"
                hidden
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = "";
                  if (!f) return;
                  onSubmitVoice({ audio: f });
                  onClose();
                }}
              />
              <Button
                size="sm"
                variant="outline"
                leftIcon={<Microphone size={16} weight="bold" />}
                onClick={() => audioRef.current?.click()}
              >
                Upload audio
              </Button>

              <input
                ref={jsonRef}
                type="file"
                accept="application/json,.json"
                hidden
                onChange={async (e) => {
                  const f = e.target.files?.[0];
                  e.target.value = "";
                  if (!f) return;
                  const text = await f.text();
                  onSubmitVoice({ transcript_json: text });
                  onClose();
                }}
              />
              <Button
                size="sm"
                variant="outline"
                leftIcon={<UploadSimple size={16} weight="bold" />}
                onClick={() => jsonRef.current?.click()}
              >
                Upload JSON
              </Button>
            </div>
          </div>

          {existingNotes.length > 0 && (
            <div className="rounded-2xl border-2 border-[#DCE5FF] bg-white p-3">
              <p className="mb-1 text-[11px] font-extrabold text-[#586A9C] uppercase">
                Notes Added ({existingNotes.length})
              </p>
              <ul className="space-y-1 text-xs font-semibold text-[#071B71]">
                {existingNotes.map((n, i) => (
                  <li key={i} className="whitespace-pre-line [overflow-wrap:anywhere]">• {n}</li>
                ))}
              </ul>
            </div>
          )}
        </>
      ) : (
        /* MIA "BEFORE YOU LEAVE" TAB */
        <div className="space-y-3">
          {mia?.live_enabled && (
            <div className="rounded-2xl border-2 border-[#1C36AD] bg-[#071B71] p-3 text-white">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2">
                  <Sparkle size={18} weight="bold" className="shrink-0 text-[#FFC043]" />
                  <span className="text-sm font-extrabold">Live Mia call</span>
                </div>
                <Button
                  size="sm"
                  variant="gold"
                  leftIcon={<PhoneCall size={16} weight="bold" />}
                  onClick={() => setShowLiveWidget((v) => !v)}
                >
                  {showLiveWidget ? "Hide Call" : "Talk to Mia"}
                </Button>
              </div>
              {showLiveWidget && (
                <iframe
                  title="Mia Voice Assistant"
                  src={`/api/projects/${projectId}/mia/widget`}
                  className="mt-3 block h-[clamp(12rem,44dvh,18rem)] w-full rounded-xl border-2 border-[#2A42B0] bg-[#071B71]"
                  allow="microphone"
                />
              )}
            </div>
          )}

          <div className="rounded-2xl border-2 border-[#C7D4F5] bg-white p-3.5">
            <p className="mb-2 text-xs font-extrabold tracking-wider text-[#13288A] uppercase">
              Prioritized Open Questions ({mia?.questions.length ?? 0})
            </p>
            <div className="space-y-2">
              {(mia?.questions ?? []).map((q, idx) => (
                <div
                  key={idx}
                  className="rounded-xl border-2 border-[#DCE5FF] bg-[#F8FAFF] p-2.5"
                >
                  <button
                    type="button"
                    onClick={() => {
                      setActiveQ(activeQ === q ? null : q);
                      setMiaAnswer("");
                    }}
                    aria-expanded={activeQ === q}
                    className="flex min-h-10 w-full cursor-pointer items-center justify-between gap-2 text-left"
                  >
                    <span className="min-w-0 [overflow-wrap:anywhere] text-xs font-extrabold text-[#071B71]">
                      {q}
                    </span>
                    <span className="shrink-0 rounded-lg bg-[#E6ECFF] px-2 py-0.5 text-[11px] font-extrabold text-[#13288A]">
                      Answer
                    </span>
                  </button>

                  {activeQ === q && (
                    <div className="mt-2 flex items-center gap-2">
                      <input
                        autoFocus
                        value={miaAnswer}
                        onChange={(e) => setMiaAnswer(e.target.value)}
                        aria-label="Mia answer"
                        placeholder="Type your answer…"
                        className="h-10 min-w-0 flex-1 rounded-xl border-2 border-[#071B71] bg-white px-2.5 text-base font-semibold text-[#071B71] outline-none"
                      />
                      <Button
                        size="sm"
                        variant="success"
                        disabled={!miaAnswer.trim()}
                        onClick={() => {
                          onSubmitMiaAnswer(q, miaAnswer.trim());
                          setActiveQ(null);
                          setMiaAnswer("");
                          onClose();
                        }}
                      >
                        Save
                      </Button>
                    </div>
                  )}
                </div>
              ))}
              {(!mia || mia.questions.length === 0) && (
                <p className="text-xs font-bold text-[#16A34A]">
                  Nothing open — all Mia priority questions are resolved!
                </p>
              )}
            </div>
          </div>
        </div>
      )}
    </ReviewSheet>
  );
};
