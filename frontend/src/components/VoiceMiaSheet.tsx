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
  const [recordError, setRecordError] = useState("");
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
            variant="primary"
            size="sm"
            disabled={!note.trim()}
            leftIcon={<PaperPlaneRight size={16} weight="regular" />}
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
      <div className="flex rounded-full bg-well p-1">
        <button
          type="button"
          onClick={() => setTab("voice")}
          aria-pressed={tab === "voice"}
          className={`flex min-h-10 min-w-0 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-full px-2 py-1.5 text-sm font-semibold transition ${
            tab === "voice" ? "bg-blue-soft text-link" : "text-muted hover:text-ink"
          }`}
        >
          <ChatCircleText size={16} weight="regular" className="shrink-0" />
          <span>Voice notes</span>
        </button>
        <button
          type="button"
          onClick={() => setTab("mia")}
          aria-pressed={tab === "mia"}
          className={`flex min-h-10 min-w-0 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-full px-2 py-1.5 text-sm font-semibold transition ${
            tab === "mia" ? "bg-blue-soft text-link" : "text-muted hover:text-ink"
          }`}
        >
          <PhoneCall size={16} weight="regular" className="shrink-0" />
          <span>Mia ({mia?.questions.length ?? 0} open)</span>
        </button>
      </div>

      {tab === "voice" ? (
        <>
          {/* Dictate / Type Voice Note */}
          <div className="rounded-2xl border border-line bg-white p-3">
            <p className="mb-3 text-base font-semibold tracking-tight text-ink">
              Visit note
            </p>
            <div className="flex items-start gap-2">
              <button
                type="button"
                onClick={handleMic}
                aria-label="Dictate voice note"
                className={`reonic-interactive inline-flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-xl border ${
                  listening
                    ? "border-red-deep bg-red text-white"
                    : "border-line bg-well text-graphite"
                }`}
              >
                <Microphone size={20} weight="regular" />
              </button>
              <textarea
                ref={noteInputRef}
                rows={3}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                aria-label="Visit note"
                placeholder="Type observations or customer requests…"
                className="min-w-0 flex-1 resize-y rounded-xl border border-line bg-well p-3 text-base text-ink outline-none focus:border-action"
              />
            </div>

            <div className="mt-2.5 flex flex-wrap gap-2">
              <VoiceNoteButton
                onError={setRecordError}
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
                leftIcon={<Microphone size={16} weight="regular" />}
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
                leftIcon={<UploadSimple size={16} weight="regular" />}
                onClick={() => jsonRef.current?.click()}
              >
                Upload JSON
              </Button>
            </div>
            {recordError && <p role="alert" className="mt-2 text-sm text-red-deep">{recordError}</p>}
          </div>

          {existingNotes.length > 0 && (
            <div className="rounded-2xl border border-line bg-paper p-4">
              <h3 className="mb-2 flex items-center gap-2 text-base font-semibold">
                <span className="grid size-8 place-items-center rounded-full bg-teal text-white"><ChatCircleText size={17} /></span>
                Saved notes ({existingNotes.length})
              </h3>
              <ul className="divide-y divide-line text-sm leading-relaxed">
                {existingNotes.map((n, i) => <li key={i} className="py-2 wrap-anywhere whitespace-pre-line">{n}</li>)}
              </ul>
            </div>
          )}
        </>
      ) : (
        /* MIA "BEFORE YOU LEAVE" TAB */
        <div className="space-y-3">
          {mia?.live_enabled && (
            <div className="rounded-2xl border border-line bg-paper p-3 text-ink">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2">
                  <Sparkle size={18} weight="regular" className="shrink-0 text-link" />
                  <span className="text-sm font-semibold">Live Mia call</span>
                </div>
                <Button
                  size="sm"
                  variant="primary"
                  leftIcon={<PhoneCall size={16} weight="regular" />}
                  onClick={() => setShowLiveWidget((v) => !v)}
                >
                  {showLiveWidget ? "Hide Call" : "Talk to Mia"}
                </Button>
              </div>
              {showLiveWidget && (
                <iframe
                  title="Mia Voice Assistant"
                  src={`/api/projects/${projectId}/mia/widget`}
                  className="mt-3 block h-[clamp(12rem,44dvh,18rem)] w-full rounded-xl border border-line bg-well"
                  allow="microphone"
                />
              )}
            </div>
          )}

          <div className="rounded-2xl border border-line bg-white p-3.5">
            <p className="mb-3 text-base font-semibold tracking-tight text-ink">
              Prioritized Open Questions ({mia?.questions.length ?? 0})
            </p>
            <div className="space-y-2">
              {(mia?.questions ?? []).map((q, idx) => (
                <div
                  key={idx}
                  className="rounded-xl border border-line bg-canvas p-2.5"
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
                    <span className="min-w-0 [overflow-wrap:anywhere] text-xs font-semibold text-ink">
                      {q}
                    </span>
                    <span className="shrink-0 rounded-lg bg-blue-soft px-2 py-0.5 text-[11px] font-semibold text-link">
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
                        className="h-10 min-w-0 flex-1 rounded-xl border border-action bg-white px-2.5 text-base font-semibold text-ink outline-none"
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
                <p className="text-xs font-bold text-green">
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
