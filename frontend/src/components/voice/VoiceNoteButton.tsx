import React, { useEffect, useRef, useState } from "react";
import { Record, Stop } from "@phosphor-icons/react";
import { Button } from "../../design-system";

interface VoiceNoteButtonProps {
  busy: boolean;
  /** finished recording → upload + analyse (parent shows the progress toast) */
  onRecorded: (audio: Blob) => void;
  onError: (message: string) => void;
}

/** Tap to record a voice note, tap again to stop (browser MediaRecorder; the app is top-level, so mic works here). */
export const VoiceNoteButton: React.FC<VoiceNoteButtonProps> = ({ busy, onRecorded, onError }) => {
  const [recording, setRecording] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const rec = useRef<MediaRecorder | null>(null);
  const chunks = useRef<Blob[]>([]);
  const timer = useRef<number | undefined>(undefined);

  const stopTracks = () => rec.current?.stream.getTracks().forEach((t) => t.stop());
  useEffect(() => () => {           // leaving the screen: stop the mic, drop the half-recorded note
    window.clearInterval(timer.current);
    if (rec.current && rec.current.state !== "inactive") {
      rec.current.onstop = null;
      rec.current.stop();
    }
    stopTracks();
  }, []);

  const start = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const type = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg"].find((t) => MediaRecorder.isTypeSupported?.(t));
      const r = new MediaRecorder(stream, type ? { mimeType: type } : undefined);
      chunks.current = [];
      r.ondataavailable = (e) => e.data.size && chunks.current.push(e.data);
      r.onstop = () => {
        stopTracks();
        const blob = new Blob(chunks.current, { type: r.mimeType || "audio/webm" });
        if (blob.size > 0) onRecorded(blob);
      };
      rec.current = r;
      r.start();
      setSeconds(0);
      setRecording(true);
      const t0 = Date.now();
      timer.current = window.setInterval(() => {
        const s = Math.floor((Date.now() - t0) / 1000);
        setSeconds(s);
        if (s >= 180) stop();      // keep notes short (upload limit)
      }, 500);
    } catch (e) {
      const denied = ["NotAllowedError", "PermissionDeniedError"].includes((e as { name?: string })?.name ?? "");
      onError(denied ? "Allow the microphone for this page to record a voice note." : "Recording isn't available in this browser.");
    }
  };

  const stop = () => {
    window.clearInterval(timer.current);
    setRecording(false);
    if (rec.current && rec.current.state !== "inactive") rec.current.stop();
  };

  return recording ? (
    <Button size="sm" variant="danger" leftIcon={<Stop size={16} weight="bold" />} onClick={stop}>
      Stop · {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")}
    </Button>
  ) : (
    <Button size="sm" variant="outline" leftIcon={<Record size={16} weight="bold" />} onClick={start} disabled={busy}>
      {busy ? "Reading note…" : "Record voice note"}
    </Button>
  );
};
