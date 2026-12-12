import React, { useEffect, useImperativeHandle, useRef, useState } from "react";
import {
  X,
  Camera,
  UploadSimple,
  Microphone,
  ArrowsClockwise,
  NotePencil,
} from "@phosphor-icons/react";
import { copilotApi, photoUrl, type DemoPhoto } from "../api/copilotApi";

export interface CaptureShotPayload {
  files?: File[];
  demo?: string[];
  voice_note?: string;
  replaces?: string;
  target?: { itemId: string; partId: string };
}

interface CaptureScreenProps {
  open: boolean;
  retakeOf?: string;
  targetLabel?: string;
  demoScene?: string;
  ref?: React.Ref<{ shutter: (allowNative?: boolean) => boolean }>;
  onClose: () => void;
  onShot: (payload: CaptureShotPayload) => void;
}

const GROUPS = ["All", "Roof", "Electrical", "Heating & HP"] as const;

function matchesGroup(category: string, group: (typeof GROUPS)[number]): boolean {
  if (group === "All") return true;
  if (group === "Roof") return /roof|solar_thermal|existing_pv/i.test(category);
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
  demoScene,
  ref,
  onClose,
  onShot,
}) => {
  const fileRef = useRef<HTMLInputElement | null>(null);
  const nativeCameraRef = useRef<HTMLInputElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const noteRef = useRef<HTMLInputElement | null>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);

  const [photos, setPhotos] = useState<DemoPhoto[]>([]);
  const [group, setGroup] = useState<(typeof GROUPS)[number]>("All");
  const [note, setNote] = useState("");
  const [showNoteBar, setShowNoteBar] = useState(false);
  const [listening, setListening] = useState(false);
  const [liveCamera, setLiveCamera] = useState(false);
  const [selectedScene, setSelectedScene] = useState<DemoPhoto | null>(null);
  const [hintPulse, setHintPulse] = useState(false);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!open || !dialog) return;
    const opener = document.activeElement;
    dialog.showModal();
    closeRef.current?.focus();
    return () => {
      dialog.close();
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
    };
  }, [open]);

  // Load demo filmstrip thumbnails ONLY inside the open Camera dialog
  useEffect(() => {
    if (!open) return;
    setSelectedScene(null);
    setHintPulse(false);
    copilotApi
      .demoPhotos()
      .then((samples) => {
        setPhotos(samples);
        if (demoScene) setSelectedScene(samples.find((sample) => sample.file === demoScene) ?? null);
      })
      .catch(() => setPhotos([]));
  }, [open, demoScene]);

  // Attach hardware camera stream when available; clean up immediately on close
  useEffect(() => {
    if (!open || demoScene) return;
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
  }, [open, demoScene]);

  const shown = photos.filter((p) => matchesGroup(p.category, group));
  const useNativeCamera = !window.isSecureContext && matchMedia("(pointer: coarse)").matches;

  const addFiles = (event: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.currentTarget.files ?? []);
    event.currentTarget.value = "";
    if (!files.length) return;
    onShot({ files, voice_note: note.trim() || undefined, replaces: retakeOf });
    setNote("");
  };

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

  const takingPhoto = useRef(false);
  useEffect(() => { if (!open) takingPhoto.current = false; }, [open]);

  const handleShutter = (allowNative = true) => {
    if (!open || takingPhoto.current) return false;
    const sample = demoScene ? selectedScene?.file === demoScene && selectedScene : selectedScene;
    if (sample) {
      takingPhoto.current = true;
      onShot({ demo: [sample.file], voice_note: note.trim() || undefined, replaces: retakeOf });
      setNote("");
      return true;
    }
    if (liveCamera && videoRef.current && videoRef.current.videoWidth > 0) {
      const v = videoRef.current;
      const canvas = document.createElement("canvas");
      canvas.width = v.videoWidth;
      canvas.height = v.videoHeight;
      const ctx = canvas.getContext("2d");
      if (ctx) {
        takingPhoto.current = true;
        ctx.drawImage(v, 0, 0, canvas.width, canvas.height);
        canvas.toBlob(
          (blob) => {
            if (!blob) { takingPhoto.current = false; return; }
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
        return true;
      }
    }

    if (useNativeCamera && allowNative) {
      nativeCameraRef.current?.click();
      return true;
    }

    setHintPulse(true);
    setTimeout(() => setHintPulse(false), 1200);
    return false;
  };

  useImperativeHandle(ref, () => ({ shutter: handleShutter }));
  if (!open) return null;

  return (
    <dialog
      ref={dialogRef}
      aria-label={retakeOf ? "Retake camera" : "Camera"}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      className="fixed inset-0 m-0 h-dvh max-h-none w-full max-w-none overflow-y-auto overscroll-contain bg-paper p-0 text-ink select-none"
    >
      <div className="mx-auto flex min-h-full w-full max-w-5xl flex-col pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]">
        {/* Hidden native file upload input */}
        <input
          ref={fileRef}
          type="file"
          accept=".jpg,.jpeg,.png"
          hidden
          onChange={addFiles}
        />
        {useNativeCamera && (
          <input ref={nativeCameraRef} type="file" accept="image/jpeg,image/png" capture="environment" hidden onChange={addFiles} />
        )}

        {/* Top Camera Status Bar */}
        <div className="sticky top-0 z-10 flex shrink-0 items-center justify-between gap-2 border-b border-line bg-paper px-4 py-2.5 sm:px-5">
          <div className="flex min-w-0 items-center gap-2">
            <span className={`h-2 w-2 shrink-0 rounded-full ${liveCamera ? "bg-green" : "bg-line"}`} />
            <span className="text-lg font-semibold tracking-tight text-ink">
              {retakeOf ? "Retake Camera" : "Camera"}
            </span>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={() => setShowNoteBar((v) => !v)}
              aria-expanded={showNoteBar}
              className={`inline-flex h-10 cursor-pointer items-center gap-1 rounded-full border px-3 text-xs font-semibold transition ${
                showNoteBar || note
                  ? "border-blue-line bg-blue-soft text-link"
                  : "border-line bg-paper text-ink"
              }`}
            >
              <NotePencil size={14} weight="regular" />
              <span>Note</span>
            </button>

            <button
              ref={closeRef}
              type="button"
              onClick={onClose}
              aria-label="Close camera"
              className="inline-flex h-10 w-10 cursor-pointer items-center justify-center rounded-full border border-line bg-well text-muted hover:bg-canvas"
            >
              <X size={18} weight="regular" />
            </button>
          </div>
        </div>

        {targetLabel && (
          <p className="mx-4 my-2 text-sm wrap-anywhere text-muted sm:mx-5">Photo for {targetLabel}</p>
        )}
        {retakeOf && (
          <div className="mx-3 mb-2 flex items-start gap-2 rounded-xl border border-amber-line bg-amber-soft px-2.5 py-2 text-amber sm:mx-4">
            <ArrowsClockwise size={16} weight="regular" className="shrink-0 text-amber" />
            <div className="min-w-0 text-xs">
              <p className="font-semibold">Use clear lighting and avoid glare.</p>
              <details className="mt-1 [overflow-wrap:anywhere] text-[11px] font-semibold">
                <summary className="cursor-pointer">Previous photo</summary>
                {retakeOf}
              </details>
            </div>
          </div>
        )}

        <div className="flex min-w-0 flex-1 flex-col [@media(min-width:480px)_and_(max-height:520px)]:flex-row [@media(min-width:480px)_and_(max-height:520px)]:pb-2">
          <div className="relative mx-3 my-2 min-h-40 min-w-0 flex-1 overflow-hidden rounded-panel border border-line bg-camera">
            {/* Hardware webcam feed (if available) */}
            <video
              ref={videoRef}
              autoPlay
              playsInline
              muted
              className={`absolute inset-0 h-full w-full object-cover ${liveCamera && !selectedScene ? "block" : "hidden"}`}
            />

            {/* Selected scene aimed through simulated camera viewfinder */}
            {selectedScene ? (
              <img
                src={photoUrl(selectedScene.file)}
                alt={selectedScene.description || selectedScene.category}
                className="absolute inset-0 h-full w-full object-cover"
              />
            ) : !liveCamera ? (
              <div className="absolute inset-0 flex flex-col items-center justify-center bg-camera p-3 text-center">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white/10 text-white sm:h-14 sm:w-14">
                  <Camera size={22} weight="regular" />
                </div>
                <p className="mt-2 text-sm font-semibold text-white">Camera preview</p>
                <p className="mt-1 max-w-56 text-xs leading-snug font-semibold text-line-strong">
                  {useNativeCamera ? "Press the shutter to open your phone camera." : hintPulse
                    ? "Choose a sample or tap Upload."
                    : "Upload a file or choose a sample below."}
                </p>
              </div>
            ) : null}

            {(liveCamera || selectedScene) && (
              <>
                <div className="pointer-events-none absolute inset-0 grid grid-cols-3 grid-rows-3 opacity-20" aria-hidden="true">
                  {Array.from({ length: 9 }).map((_, i) => (
                    <div key={i} className="border border-white/40" />
                  ))}
                </div>
                <div className="pointer-events-none absolute inset-0 flex items-center justify-center" aria-hidden="true">
                  <div className="relative size-32">
                    <span className="absolute top-0 left-0 h-5 w-5 rounded-tl-md border-t-3 border-l-3 border-white/90" />
                    <span className="absolute top-0 right-0 h-5 w-5 rounded-tr-md border-t-3 border-r-3 border-white/90" />
                    <span className="absolute bottom-0 left-0 h-5 w-5 rounded-bl-md border-b-3 border-l-3 border-white/90" />
                    <span className="absolute right-0 bottom-0 h-5 w-5 rounded-br-md border-r-3 border-b-3 border-white/90" />
                  </div>
                </div>
              </>
            )}
          </div>
          <div className="flex min-w-0 shrink-0 flex-col [@media(min-width:480px)_and_(max-height:520px)]:w-[max(14rem,44%)]">
            {showNoteBar && (
                <div className="mx-3 mt-2 flex shrink-0 items-center gap-2">
                  <button
                    type="button"
                    onClick={handleVoiceMic}
                    aria-label="Dictate quick note"
                    className={`inline-flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-xl border ${
                      listening
                        ? "border-red-deep bg-red text-white"
                        : "border-blue-line bg-blue-soft text-link"
                    }`}
                  >
                    <Microphone size={18} weight="regular" />
                  </button>
                  <input
                    ref={noteRef}
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    aria-label="Photo note"
                    placeholder="Add a photo note…"
                    className="h-10 min-w-0 flex-1 rounded-xl border border-line bg-well px-2.5 text-base placeholder:text-muted"
                  />
                </div>
            )}

            {/* Camera Control Bar: Separate Upload (left) + Shutter (center) */}
            <div className="grid shrink-0 grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2 px-3 py-2 sm:px-6 sm:py-3 [@media(max-height:520px)]:px-2 [@media(max-height:520px)]:py-1.5">
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                className="flex min-h-10 cursor-pointer items-center justify-self-start gap-1.5 rounded-xl border border-line bg-paper px-2.5 text-sm font-semibold text-ink transition hover:bg-well"
              >
                <UploadSimple size={16} weight="regular" className="shrink-0 text-action" />
                <span>Upload</span>
              </button>

              {/* Tactile Phone Shutter Button */}
              <button
                type="button"
                onClick={() => handleShutter()}
                aria-label="Take picture"
                className="group flex size-14 cursor-pointer items-center justify-center rounded-full border border-action bg-white p-1 transition active:scale-95 sm:size-16 [@media(max-height:520px)]:size-12"
              >
                <span className="flex h-full w-full items-center justify-center rounded-full bg-action text-white group-hover:bg-action-hover">
                  <Camera size={24} weight="regular" />
                </span>
              </button>

              <div className="text-right">
                {selectedScene ? (
                  <button
                    type="button"
                    onClick={() => setSelectedScene(null)}
                    className="min-h-10 cursor-pointer rounded-xl border border-line bg-paper px-2.5 text-xs font-semibold text-ink hover:bg-well"
                  >
                    Clear
                  </button>
                ) : (
                  <span className="text-xs font-medium text-muted">
                    {liveCamera ? "Live" : ""}
                  </span>
                )}
              </div>
            </div>

            <div className="shrink-0 border-t border-line bg-canvas px-3 py-2 [@media(min-width:480px)_and_(max-height:520px)]:rounded-xl [@media(max-height:520px)]:px-2 [@media(max-height:520px)]:py-1.5">
              <div className="mb-1.5 flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
                <span className="text-xs font-medium text-muted">
                  Samples <span className="[@media(max-height:520px)]:hidden">({shown.length})</span>
                </span>
                <div className="flex max-w-full items-center gap-1 overflow-x-auto" aria-label="Sample photo categories">
                  {GROUPS.map((g) => (
                    <button
                      key={g}
                      type="button"
                      onClick={() => setGroup(g)}
                      aria-pressed={group === g}
                      className={`min-h-10 shrink-0 cursor-pointer rounded-full px-2 text-[11px] font-semibold transition [@media(max-height:520px)]:min-h-9 ${
                        group === g
                          ? "bg-blue-soft text-link"
                          : "bg-well text-muted hover:bg-blue-soft"
                      }`}
                    >
                      {g}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex gap-2 overflow-x-auto overscroll-x-contain pb-1" aria-label="Sample photos">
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
                      className={`relative h-16 w-20 shrink-0 cursor-pointer overflow-hidden rounded-xl border-2 transition sm:h-18 sm:w-24 [@media(max-height:520px)]:h-14 ${
                        active
                          ? "border-action ring-2 ring-blue-line"
                          : "border-line hover:border-action"
                      }`}
                    >
                      <img
                        src={photoUrl(p.file)}
                        alt={p.description || p.category}
                        loading="lazy"
                        className="h-full w-full object-cover"
                      />
                      <span className="absolute inset-x-0 bottom-0 line-clamp-2 [overflow-wrap:anywhere] bg-ink/85 px-1 py-0.5 text-left text-[10px] leading-tight font-bold text-white">
                        {p.description || p.category.replace(/_/g, " ")}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      </div>
    </dialog>
  );
};
