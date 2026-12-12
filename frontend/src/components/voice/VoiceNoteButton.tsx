import React, { useEffect, useRef, useState } from "react";
import { Record, Stop } from "@phosphor-icons/react";
import { Button } from "../../design-system";
import { VoiceWaveform } from "./VoiceWaveform";

interface VoiceNoteButtonProps {
  busy?: boolean;
  lang?: "en" | "de";
  onRecorded: (audio: File) => void;
  onError?: (message: string) => void;
}

/** Tap to record a live voice note via MediaRecorder, tap again to stop and upload. */
export const VoiceNoteButton: React.FC<VoiceNoteButtonProps> = ({
  busy = false,
  lang = "en",
  onRecorded,
  onError,
}) => {
  const [recording, setRecording] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const rec = useRef<MediaRecorder | null>(null);
  const chunks = useRef<Blob[]>([]);
  const timer = useRef<number | undefined>(undefined);

  const stopTracks = () => rec.current?.stream.getTracks().forEach((t) => t.stop());
  useEffect(() => {
    return () => {
      window.clearInterval(timer.current);
      if (rec.current && rec.current.state !== "inactive") {
        rec.current.onstop = null;
        rec.current.stop();
      }
      stopTracks();
    };
  }, []);

  const stop = () => {
    window.clearInterval(timer.current);
    setRecording(false);
    if (rec.current && rec.current.state !== "inactive") rec.current.stop();
  };

  const start = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mime = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg"].find((t) =>
        MediaRecorder.isTypeSupported?.(t)
      );
      const r = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
      chunks.current = [];
      r.ondataavailable = (e) => {
        if (e.data.size) chunks.current.push(e.data);
      };
      r.onstop = () => {
        stopTracks();
        const type = r.mimeType || "audio/webm";
        const ext = type.includes("mp4") ? "m4a" : type.includes("ogg") ? "ogg" : "webm";
        const blob = new Blob(chunks.current, { type });
        if (blob.size > 0) {
          onRecorded(new File([blob], `voice_note_${Date.now()}.${ext}`, { type }));
        }
      };
      rec.current = r;
      r.start();
      setSeconds(0);
      setRecording(true);
      const t0 = Date.now();
      timer.current = window.setInterval(() => {
        const s = Math.floor((Date.now() - t0) / 1000);
        setSeconds(s);
        if (s >= 180) stop();
      }, 500);
    } catch (e) {
      const denied = ["NotAllowedError", "PermissionDeniedError"].includes(
        (e as { name?: string })?.name ?? ""
      );
      onError?.(
        denied
          ? (lang === "de" ? "Bitte Mikrofonzugriff für eine Sprachnotiz erlauben." : "Allow microphone access to record a voice note.")
          : (lang === "de" ? "Tonaufnahme ist in diesem Browser nicht verfügbar." : "Audio recording is not available in this browser.")
      );
    }
  };

  return recording ? (
    <div className="w-full rounded-2xl border border-red-line bg-paper p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p role="status" className="flex items-center gap-2 text-sm font-semibold text-red">
          <span className="size-2.5 rounded-full bg-red" />
          {lang === "de" ? "Aufnahme läuft" : "Recording"}
        </p>
        <span className="ml-auto pr-1 text-sm font-semibold tabular-nums text-red">
          {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")}
        </span>
        <Button size="sm" variant="danger" leftIcon={<Stop size={16} />} onClick={stop}>{lang === "de" ? "Stopp" : "Stop"}</Button>
      </div>
      <VoiceWaveform recording />
    </div>
  ) : (
    <Button
      size="sm"
      variant="outline"
      leftIcon={<Record size={16} className="text-red" />}
      onClick={start}
      disabled={busy}
    >
      {lang === "de" ? "Ton aufnehmen" : "Record Audio"}
    </Button>
  );
};
