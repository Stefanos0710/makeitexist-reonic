import React, { useEffect, useRef, useState } from "react";
import {
  Camera,
  ChevronDown,
  ChevronUp,
  Mic,
  MicOff,
  Send,
  Sparkles,
  X,
} from "lucide-react";
import type { DemoPreset } from "../types";

// Minimal browser Web Speech API type shim
interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

declare global {
  interface Window {
    SpeechRecognition?: new () => SpeechRecognitionLike;
    webkitSpeechRecognition?: new () => SpeechRecognitionLike;
  }
}

interface CaptureBarProps {
  presets: DemoPreset[];
  isLoading: boolean;
  photoPreviewUrl: string | null;
  photoLabel: string | null;
  noteText: string;
  onNoteChange: (text: string) => void;
  onSelectPhoto: (file: File) => void;
  onClearPhoto: () => void;
  onSubmitNote: () => void;
  onRunPreset: (preset: DemoPreset) => void;
}

const DEMO_NOTE_SHORTCUT = "Note to myself: this roof is definitely a Frankfurt pan.";

export const CaptureBar: React.FC<CaptureBarProps> = ({
  presets,
  isLoading,
  photoPreviewUrl,
  photoLabel,
  noteText,
  onNoteChange,
  onSelectPhoto,
  onClearPhoto,
  onSubmitNote,
  onRunPreset,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);

  const [isListening, setIsListening] = useState(false);
  const [speechNotice, setSpeechNotice] = useState<string | null>(null);
  const [showDemos, setShowDemos] = useState(true);
  const [isDragging, setIsDragging] = useState(false);

  useEffect(() => {
    return () => {
      recognitionRef.current?.stop();
    };
  }, []);

  const toggleMic = () => {
    setSpeechNotice(null);
    if (isListening) {
      recognitionRef.current?.stop();
      setIsListening(false);
      return;
    }

    const SpeechCtor = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechCtor) {
      setSpeechNotice("Browser speech input unavailable — type your note or tap the demo note below.");
      return;
    }

    try {
      const rec = new SpeechCtor();
      rec.lang = "en-US";
      rec.interimResults = true;
      rec.continuous = false;

      rec.onresult = (event) => {
        let combined = "";
        for (let i = 0; i < event.results.length; i += 1) {
          combined += event.results[i][0].transcript;
        }
        onNoteChange(combined.trim());
      };

      rec.onerror = (event) => {
        setIsListening(false);
        if (event.error !== "aborted") {
          setSpeechNotice(`Mic error (${event.error}) — type your note directly instead.`);
        }
      };

      rec.onend = () => {
        setIsListening(false);
      };

      recognitionRef.current = rec;
      setIsListening(true);
      rec.start();
    } catch {
      setIsListening(false);
      setSpeechNotice("Could not start microphone — type your note directly instead.");
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter" && !e.shiftKey && (noteText.trim() || photoPreviewUrl)) {
      e.preventDefault();
      onSubmitNote();
    }
  };

  const canSend = Boolean(noteText.trim() || photoPreviewUrl) && !isLoading;

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        setIsDragging(true);
      }}
      onDragLeave={() => setIsDragging(false)}
      onDrop={(e) => {
        e.preventDefault();
        setIsDragging(false);
        const file = e.dataTransfer.files?.[0];
        if (file && file.type.startsWith("image/")) {
          onSelectPhoto(file);
        }
      }}
      className={`rounded-3xl border-2 bg-white p-3.5 shadow-sm transition ${
        isDragging ? "border-[#58CC02] bg-emerald-50/40" : "border-slate-200"
      }`}
    >
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) onSelectPhoto(f);
          e.target.value = "";
        }}
      />

      {/* Streamlined Single-Row Capture Bar: Photo + Mic + Note + Send */}
      <div className="flex items-center gap-2">
        <button
          type="button"
          disabled={isLoading}
          onClick={() => fileInputRef.current?.click()}
          title="Take or upload a roof photo (auto-analyzes)"
          className="duo-btn flex h-11 shrink-0 items-center gap-2 rounded-2xl border-b-3 border-[#46A302] bg-[#58CC02] px-3.5 text-sm font-black text-white hover:brightness-105 disabled:opacity-50"
        >
          <Camera className="h-4 w-4" />
          <span className="hidden sm:inline">Photo</span>
        </button>

        <button
          type="button"
          disabled={isLoading}
          onClick={toggleMic}
          title={isListening ? "Stop recording" : "Speak a voice note"}
          className={`duo-btn flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border-2 border-b-3 transition ${
            isListening
              ? "animate-pulse border-rose-500 bg-rose-500 text-white"
              : "border-slate-200 bg-slate-50 text-slate-600 hover:border-sky-300 hover:text-sky-600"
          }`}
        >
          {isListening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
        </button>

        <input
          type="text"
          value={noteText}
          onChange={(e) => onNoteChange(e.target.value)}
          onKeyDown={handleKeyDown}
          disabled={isLoading}
          placeholder='Add note or transcript… e.g. "Note to myself: Frankfurt pan"'
          className="h-11 min-w-0 flex-1 rounded-2xl border-2 border-slate-200 bg-slate-50 px-3.5 text-sm font-bold text-slate-800 placeholder:font-semibold placeholder:text-slate-400 focus:border-sky-400 focus:bg-white focus:outline-none"
        />

        <button
          type="button"
          disabled={!canSend}
          onClick={onSubmitNote}
          title="Analyze photo & note"
          className="duo-btn flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border-b-3 border-[#1899D6] bg-[#1CB0F6] text-white hover:brightness-105 disabled:border-slate-200 disabled:bg-slate-100 disabled:text-slate-300"
        >
          {isLoading ? (
            <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/40 border-t-white" />
          ) : (
            <Send className="h-4 w-4" />
          )}
        </button>
      </div>

      {/* Attached photo chip + quick demo note pill */}
      <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          {photoPreviewUrl && (
            <div className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 py-1 pl-1 pr-2">
              <img
                src={photoPreviewUrl}
                alt="Attached roof"
                className="h-6 w-8 rounded-lg object-cover"
              />
              <span className="max-w-[160px] truncate text-xs font-extrabold text-slate-700">
                {photoLabel || "Roof photo"}
              </span>
              <button
                type="button"
                onClick={onClearPhoto}
                className="text-slate-400 hover:text-slate-700"
                title="Remove photo"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {!noteText && (
            <button
              type="button"
              disabled={isLoading}
              onClick={() => onNoteChange(DEMO_NOTE_SHORTCUT)}
              className="inline-flex items-center gap-1 rounded-xl bg-indigo-50 px-2.5 py-1 text-[11px] font-extrabold text-indigo-700 transition hover:bg-indigo-100"
            >
              <Sparkles className="h-3 w-3" />
              Demo note: &ldquo;Frankfurt pan&rdquo;
            </button>
          )}
        </div>

        {/* Collapsible Demo Scenarios Toggle */}
        {presets.length > 0 && (
          <button
            type="button"
            onClick={() => setShowDemos((v) => !v)}
            className="inline-flex items-center gap-1 text-xs font-extrabold text-slate-400 hover:text-slate-600"
          >
            Demo inputs
            {showDemos ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
          </button>
        )}
      </div>

      {speechNotice && (
        <p className="mt-2 text-xs font-bold text-amber-700">{speechNotice}</p>
      )}

      {/* Compact 1-Click Demo Presets */}
      {showDemos && presets.length > 0 && (
        <div className="mt-2.5 flex flex-wrap gap-1.5 border-t border-slate-100 pt-2.5">
          {presets.map((preset) => (
            <button
              key={preset.id}
              type="button"
              disabled={isLoading}
              onClick={() => onRunPreset(preset)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-extrabold text-slate-700 transition hover:border-sky-300 hover:bg-sky-50 disabled:opacity-50"
            >
              {preset.photo_url && (
                <img
                  src={preset.photo_url}
                  alt=""
                  className="h-4 w-4 rounded object-cover"
                />
              )}
              <span>{preset.label}</span>
              {preset.badge === "Safety Flag" && (
                <span className="h-2 w-2 rounded-full bg-rose-500" />
              )}
              {preset.badge === "Conflict" && (
                <span className="h-2 w-2 rounded-full bg-amber-500" />
              )}
            </button>
          ))}
        </div>
      )}
    </div>
  );
};
