import React, { useEffect, useRef, useState } from "react";
import {
  X,
  Camera,
  UploadSimple,
  Microphone,
  ArrowsClockwise,
  NotePencil,
} from "@phosphor-icons/react";
import { copilotApi, photoUrl, type DemoPhoto, type ExteriorSide } from "../api/copilotApi";

export interface CaptureShotPayload {
  files?: File[];
  demo?: string[];
  voice_note?: string;
  replaces?: string;
  target?: { itemId: string; partId: string };
  side?: ExteriorSide;
}

interface CaptureScreenProps {
  open: boolean;
  retakeOf?: string;
  targetLabel?: string;
  singlePhoto?: boolean;
  onClose: () => void;
  onShot: (payload: CaptureShotPayload) => void;
}

const GROUPS = ["All", "Roof", "Electrical", "Heating & HP"] as const;

function matchesGroup(category: string, group: (typeof GROUPS)[number]): boolean {
  if (group === "All") return true;
  if (group === "Roof") return /roof|solar_thermal|existing_pv|scaffolding/i.test(category);
  if (group === "Electrical") return /meter|service_connection|wallbox/i.test(category);
  return /heating|hot_water|hp_|wall_penetration/i.test(category);
}

/**
 * Simulated Mobile Phone Camera App (only full-screen view per Golden Rule):
 * - Top/center: live camera viewfinder (or realistic simulated viewfinder with reticle)
 * - Controls: separate "Upload" button (left), large circular Shutter button (center),
 *   and quick Note toggle (right)
 * - Bottom edge: compact single-row filmstrip of demo shots
 */
export const CaptureScreen: React.FC<CaptureScreenProps> = ({
  open,
  retakeOf,
  targetLabel,
  singlePhoto,
  onClose,
  onShot,
}) => {
  const fileRef = useRef<HTMLInputElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const noteRef = useRef<HTMLInputElement | null>(null);

  const [photos, setPhotos] = useState<DemoPhoto[]>([]);
  const [group, setGroup] = useState<(typeof GROUPS)[number]>("All");
  const [note, setNote] = useState("");
  const [showNoteBar, setShowNoteBar] = useState(false);
  const [listening, setListening] = useState(false);
  const [liveCamera, setLiveCamera] = useState(false);
  const [selectedScene, setSelectedScene] = useState<DemoPhoto | null>(null);
  const [hintPulse, setHintPulse] = useState(false);

  // Load demo filmstrip thumbnails ONLY inside the open Camera dialog
  useEffect(() => {
    if (!open) return;
    setSelectedScene(null);
    setHintPulse(false);
    copilotApi
      .demoPhotos()
      .then(setPhotos)
      .catch(() => setPhotos([]));
  }, [open]);

  // Attach hardware camera stream when available; clean up immediately on close
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    let activeStream: MediaStream | null = null;

    navigator.mediaDevices
      ?.getUserMedia({ video: { facingMode: "environment" }, audio: false })
      .then((stream) => {
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        activeStream = stream;
        setLiveCamera(true);
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
        }
      })
      .catch(() => {
        if (!cancelled) setLiveCamera(false);
      });

    return () => {
      cancelled = true;
      setLiveCamera(false);
      activeStream?.getTracks().forEach((t) => t.stop());
    };
  }, [open]);

  if (!open) return null;

  const shown = photos.filter((p) => matchesGroup(p.category, group));

  const handleVoiceMic = () => {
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
    setShowNoteBar(true);
    if (!SR) {
      setTimeout(() => noteRef.current?.focus(), 40);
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

  const handleShutter = () => {
    if (liveCamera && videoRef.current && videoRef.current.videoWidth > 0) {
      const v = videoRef.current;
      const canvas = document.createElement("canvas");
      canvas.width = v.videoWidth;
      canvas.height = v.videoHeight;
      const ctx = canvas.getContext("2d");
      if (ctx) {
        ctx.drawImage(v, 0, 0, canvas.width, canvas.height);
        canvas.toBlob(
          (blob) => {
            if (!blob) return;
            const file = new File([blob], `camera_${Date.now()}.jpg`, { type: "image/jpeg" });
            onShot({
              files: [file],
              voice_note: note.trim() || undefined,
              replaces: retakeOf,
            });
            setNote("");
          },
          "image/jpeg",
          0.92
        );
        return;
      }
    }

    if (selectedScene) {
      onShot({
        demo: [selectedScene.file],
        voice_note: note.trim() || undefined,
        replaces: retakeOf,
      });
      setNote("");
      return;
    }

    setHintPulse(true);
    setTimeout(() => setHintPulse(false), 1200);
  };

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-[#020824] text-white select-none">
      {/* Hidden native file upload input */}
      <input
        ref={fileRef}
        type="file"
        accept=".jpg,.jpeg,.png"
        multiple={!singlePhoto && !retakeOf}
        hidden
        onChange={(e) => {
          const files = Array.from(e.target.files ?? []);
          e.target.value = "";
          if (!files.length) return;
          onShot({
            files,
            voice_note: note.trim() || undefined,
            replaces: retakeOf,
          });
          setNote("");
        }}
      />

      {/* Top Camera Status Bar */}
      <div className="flex items-center justify-between bg-[#020824]/95 px-4 py-3">
        <div className="flex items-center gap-2">
          <span className="inline-flex h-2.5 w-2.5 rounded-full bg-[#16A34A]" />
          <span className="text-xs font-extrabold tracking-wider text-white uppercase">
            {retakeOf ? "Retake Camera" : "Camera"}
          </span>
          {selectedScene && (
            <span className="max-w-[160px] truncate rounded-full bg-[#13288A] px-2.5 py-0.5 text-[11px] font-bold text-[#FFC043]">
              {selectedScene.description || selectedScene.category.replace(/_/g, " ")}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setShowNoteBar((v) => !v)}
            className={`inline-flex cursor-pointer items-center gap-1 rounded-full border px-3 py-1 text-xs font-extrabold transition ${
              showNoteBar || note
                ? "border-[#FFC043] bg-[#FFC043] text-[#071B71]"
                : "border-white/25 bg-white/10 text-white"
            }`}
          >
            <NotePencil size={14} weight="bold" />
            <span>Note</span>
          </button>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close camera"
            className="inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-full border border-white/25 bg-white/10 text-white hover:bg-white/20"
          >
            <X size={18} weight="bold" />
          </button>
        </div>
      </div>

      {targetLabel && (
        <p className="mx-4 mb-2 text-sm font-bold text-white">Photo for {targetLabel}</p>
      )}
      {retakeOf && (
        <div className="mx-4 mb-2 flex items-center gap-2 rounded-xl border border-[#D4920E] bg-[#FFF6DC] px-3 py-2 text-[#071B71]">
          <ArrowsClockwise size={18} weight="bold" className="shrink-0 text-[#D4920E]" />
          <p className="text-xs font-extrabold">
            Retaking <span className="underline">{retakeOf}</span> — clear lighting, no glare.
          </p>
        </div>
      )}

      {/* Main Phone Camera Viewfinder */}
      <div className="relative mx-3 flex-1 overflow-hidden rounded-3xl border-2 border-[#1C36AD] bg-[#060E35]">
        {/* Hardware webcam feed (if available) */}
        <video
          ref={videoRef}
          autoPlay
          playsInline
          muted
          className={`h-full w-full object-cover ${liveCamera && !selectedScene ? "block" : "hidden"}`}
        />

        {/* Selected scene aimed through simulated camera viewfinder */}
        {selectedScene ? (
          <img
            src={photoUrl(selectedScene.file)}
            alt={selectedScene.description || selectedScene.category}
            className="h-full w-full object-cover"
          />
        ) : !liveCamera ? (
          <div className="flex h-full w-full flex-col items-center justify-center bg-[radial-gradient(circle_at_center,#10236B_0%,#030926_75%)] p-6 text-center">
            <div className="flex h-16 w-16 items-center justify-center rounded-full border-2 border-[#FFC043]/60 bg-[#071B71]/80 text-[#FFC043]">
              <Camera size={30} weight="bold" />
            </div>
            <p className="mt-3 text-sm font-extrabold text-white">Choose a file or demo photo</p>
            <p className="mt-1 max-w-xs text-xs font-semibold text-[#B7C6F5]">
              {hintPulse
                ? "Pick a demo scene at the bottom or tap Upload on the left."
                : "Aim camera, tap Upload for local files, or pick a shot from the bottom strip."}
            </p>
          </div>
        ) : null}

        {/* Rule-of-thirds gridlines overlay */}
        <div className="pointer-events-none absolute inset-0 grid grid-cols-3 grid-rows-3 opacity-20">
          {Array.from({ length: 9 }).map((_, i) => (
            <div key={i} className="border border-white/40" />
          ))}
        </div>

        {/* Center Solar-Gold Camera Focus Reticle */}
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <div className="relative h-40 w-40">
            <span className="absolute top-0 left-0 h-5 w-5 rounded-tl-md border-t-3 border-l-3 border-[#FFC043]" />
            <span className="absolute top-0 right-0 h-5 w-5 rounded-tr-md border-t-3 border-r-3 border-[#FFC043]" />
            <span className="absolute bottom-0 left-0 h-5 w-5 rounded-bl-md border-b-3 border-l-3 border-[#FFC043]" />
            <span className="absolute right-0 bottom-0 h-5 w-5 rounded-br-md border-r-3 border-b-3 border-[#FFC043]" />
          </div>
        </div>

        {/* Optional Voice / Text Note Floating Overlay */}
        {showNoteBar && (
          <div className="absolute inset-x-3 bottom-3 flex items-center gap-2 rounded-2xl border-2 border-[#2A42B0] bg-[#04104A]/95 p-2 shadow-xl">
            <button
              type="button"
              onClick={handleVoiceMic}
              aria-label="Dictate quick note"
              className={`inline-flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-xl border ${
                listening
                  ? "border-[#A31818] bg-[#DC2626] text-white"
                  : "border-[#314BC2] bg-[#13288A] text-[#FFC043]"
              }`}
            >
              <Microphone size={18} weight="bold" />
            </button>
            <input
              ref={noteRef}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Optional voice/text observation with shot…"
              className="h-10 flex-1 rounded-xl border border-[#2A42B0] bg-[#071B71] px-3 text-xs font-bold text-white placeholder-[#8FA4E8] outline-none focus:border-[#FFC043]"
            />
          </div>
        )}
      </div>

      {/* Camera Control Bar: Separate Upload (left) + Shutter (center) */}
      <div className="flex items-center justify-between px-6 py-3.5">
        <button
          type="button"
          onClick={() => fileRef.current?.click()}
          className="flex cursor-pointer flex-col items-center gap-1 rounded-2xl border border-white/20 bg-white/10 px-4 py-2 text-xs font-extrabold text-white transition hover:bg-white/20"
        >
          <UploadSimple size={20} weight="bold" className="text-[#FFC043]" />
          <span>Upload</span>
        </button>

        {/* Tactile Phone Shutter Button */}
        <button
          type="button"
          onClick={handleShutter}
          aria-label="Take picture"
          className="group flex h-18 w-18 cursor-pointer items-center justify-center rounded-full border-4 border-[#FFC043] bg-white p-1 shadow-[0_0_24px_rgba(255,192,67,0.35)] transition active:scale-95"
        >
          <span className="flex h-full w-full items-center justify-center rounded-full border-2 border-[#071B71] bg-white text-[#071B71] group-hover:bg-[#FFF6DC]">
            <Camera size={24} weight="bold" />
          </span>
        </button>

        <div className="w-[74px] text-right">
          {selectedScene ? (
            <button
              type="button"
              onClick={() => setSelectedScene(null)}
              className="cursor-pointer rounded-xl border border-white/20 bg-white/10 px-2.5 py-1.5 text-[11px] font-extrabold text-[#DCE5FF] hover:bg-white/20"
            >
              Clear
            </button>
          ) : (
            <span className="text-[11px] font-bold text-[#8FA4E8]">
              {liveCamera ? "Live Cam" : "Finder"}
            </span>
          )}
        </div>
      </div>

      {/* Bottom Camera Filmstrip (Demo Photos tucked cleanly at the bottom edge of Camera UI) */}
      <div className="border-t border-[#13288A] bg-[#040D33] px-3 pt-2 pb-3">
        <div className="mb-2 flex items-center justify-between gap-2">
          <div className="flex items-center gap-1 overflow-x-auto">
            {GROUPS.map((g) => (
              <button
                key={g}
                type="button"
                onClick={() => setGroup(g)}
                className={`shrink-0 cursor-pointer rounded-full px-2.5 py-0.5 text-[11px] font-extrabold transition ${
                  group === g
                    ? "bg-[#FFC043] text-[#071B71]"
                    : "bg-[#13288A] text-[#DCE5FF] hover:bg-[#1C36AD]"
                }`}
              >
                {g}
              </button>
            ))}
          </div>
          <span className="shrink-0 text-[10px] font-bold text-[#8FA4E8]">
            {shown.length} shots · Tap to snap
          </span>
        </div>

        <div className="flex gap-2 overflow-x-auto pb-1">
          {shown.map((p) => {
            const active = selectedScene?.file === p.file;
            return (
              <button
                key={p.file}
                type="button"
                title={p.description || p.category}
                onClick={() => {
                  onShot({
                    demo: [p.file],
                    voice_note: note.trim() || undefined,
                    replaces: retakeOf,
                  });
                  setNote("");
                }}
                className={`relative h-16 w-20 shrink-0 cursor-pointer overflow-hidden rounded-xl border-2 transition ${
                  active
                    ? "border-[#FFC043] ring-2 ring-[#FFC043]"
                    : "border-[#2A42B0] hover:border-[#FFC043]"
                }`}
              >
                <img
                  src={photoUrl(p.file)}
                  alt={p.description || p.category}
                  loading="lazy"
                  className="h-full w-full object-cover"
                />
                <span className="absolute inset-x-0 bottom-0 truncate bg-[#020824]/85 px-1 py-0.5 text-[9px] font-extrabold text-white">
                  {p.description || p.category.replace(/_/g, " ")}
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};
