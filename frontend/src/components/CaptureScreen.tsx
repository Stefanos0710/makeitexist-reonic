import React, { useEffect, useRef, useState } from "react";
import {
  X,
  Camera,
  UploadSimple,
  ImageSquare,
  Microphone,
  ArrowsClockwise,
} from "@phosphor-icons/react";
import { Button } from "../design-system";
import { copilotApi, photoUrl, type DemoPhoto } from "../api/copilotApi";

export interface CaptureShotPayload {
  files?: File[];
  demo?: string[];
  voice_note?: string;
  replaces?: string;
}

interface CaptureScreenProps {
  open: boolean;
  retakeOf?: string;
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
 * Full-screen mobile camera & photo picker (only full-screen view per Golden Rule).
 * Supports single camera snaps, multi-photo batch uploads, blurry-photo retake replacement,
 * optional voice/text context note, and real hackathon demo photos from GET /api/demo-photos.
 */
export const CaptureScreen: React.FC<CaptureScreenProps> = ({
  open,
  retakeOf,
  onClose,
  onShot,
}) => {
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [photos, setPhotos] = useState<DemoPhoto[]>([]);
  const [group, setGroup] = useState<(typeof GROUPS)[number]>("All");
  const [note, setNote] = useState("");
  const [listening, setListening] = useState(false);

  useEffect(() => {
    if (!open) return;
    copilotApi
      .demoPhotos()
      .then(setPhotos)
      .catch(() => setPhotos([]));
  }, [open]);

  if (!open) return null;

  const shown = photos.filter((p) => matchesGroup(p.category, group)).slice(0, 18);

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
    if (!SR) {
      setNote("Note: Frankfurt pan tile roof, light moss.");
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
    <div className="fixed inset-0 z-50 flex flex-col bg-[#04104A] text-white">
      {/* Header */}
      <div className="flex items-center justify-between border-b-2 border-[#13288A] px-4 py-3">
        <div>
          <p className="text-[11px] font-extrabold tracking-wider text-[#FFC043] uppercase">
            {retakeOf ? "Retake Photo" : "Field Camera"}
          </p>
          <h2 className="text-base font-extrabold">
            {retakeOf ? "Replace Blurry Image" : "Snap or Upload Photos"}
          </h2>
        </div>
        <Button
          size="sm"
          variant="onNavyOutline"
          leftIcon={<X size={18} weight="bold" />}
          onClick={onClose}
        >
          Close
        </Button>
      </div>

      {/* Body */}
      <div className="mx-auto flex w-full max-w-xl flex-1 flex-col gap-4 overflow-y-auto p-4">
        {retakeOf && (
          <div className="flex items-center gap-2.5 rounded-2xl border-2 border-[#D4920E] bg-[#FFF6DC] px-3.5 py-2.5 text-[#071B71]">
            <ArrowsClockwise size={20} weight="bold" className="shrink-0 text-[#D4920E]" />
            <p className="text-xs font-extrabold">
              New shot replaces <span className="underline">{retakeOf}</span> and clears its retake warning.
            </p>
          </div>
        )}

        {/* Primary Camera / File Upload */}
        <div className="rounded-3xl border-2 border-[#2A42B0] bg-[#071B71] p-4">
          <input
            ref={fileRef}
            type="file"
            accept="image/jpeg,image/png,image/*"
            capture="environment"
            multiple={!retakeOf}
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

          <Button
            variant="gold"
            size="lg"
            fullWidth
            leftIcon={<UploadSimple size={22} weight="bold" />}
            onClick={() => fileRef.current?.click()}
          >
            {retakeOf ? "Take Sharp Replacement Photo" : "Take Photo / Bulk Upload (JPG, PNG)"}
          </Button>

          {/* Compact Optional Note alongside Photo */}
          <div className="mt-3 flex items-center gap-2">
            <button
              type="button"
              onClick={handleVoiceMic}
              aria-label="Dictate quick note"
              className={`reonic-tactile inline-flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-xl border-2 border-b-[3px] ${
                listening
                  ? "border-[#A31818] bg-[#DC2626] text-white"
                  : "border-[#314BC2] bg-[#13288A] text-[#FFC043]"
              }`}
            >
              <Microphone size={20} weight="bold" />
            </button>
            <input
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Optional note with photo (e.g. 'Frankfurt pan tile')…"
              className="h-11 flex-1 rounded-xl border-2 border-[#2A42B0] bg-[#13288A] px-3 text-xs font-bold text-white placeholder-[#8FA4E8] outline-none focus:border-[#FFC043]"
            />
          </div>
        </div>

        {/* Real Hackathon Photo Library */}
        <div className="rounded-3xl border-2 border-[#1C36AD] bg-[#071B71]/80 p-3.5">
          <div className="mb-2.5 flex items-center justify-between">
            <span className="flex items-center gap-1.5 text-xs font-extrabold tracking-wider text-[#FFC043] uppercase">
              <ImageSquare size={16} weight="bold" />
              Site Photos ({photos.length})
            </span>
            <span className="text-[10px] font-bold text-[#B7C6F5]">Tap 1 to snap</span>
          </div>

          <div className="mb-3 flex flex-wrap gap-1.5">
            {GROUPS.map((g) => (
              <button
                key={g}
                type="button"
                onClick={() => setGroup(g)}
                className={`cursor-pointer rounded-full border-2 px-3 py-1 text-xs font-extrabold transition ${
                  group === g
                    ? "border-[#FFC043] bg-[#FFC043] text-[#071B71]"
                    : "border-[#2D48C4] bg-[#13288A] text-[#DCE5FF]"
                }`}
              >
                {g}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-3 gap-2">
            {shown.map((p) => (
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
                className="group relative aspect-[4/3] cursor-pointer overflow-hidden rounded-xl border-2 border-[#2A42B0] bg-[#04104A] hover:border-[#FFC043]"
              >
                <img
                  src={photoUrl(p.file)}
                  alt={p.description || p.category}
                  loading="lazy"
                  className="h-full w-full object-cover"
                />
                <span className="absolute inset-x-0 bottom-0 truncate bg-[#04104A]/85 px-1.5 py-0.5 text-[10px] font-extrabold text-white">
                  {p.description || p.category.replace(/_/g, " ")}
                </span>
              </button>
            ))}
          </div>

          {photos.length === 0 && (
            <div className="flex flex-col items-center py-6 text-center text-[#B7C6F5]">
              <Camera size={26} weight="bold" />
              <p className="mt-1.5 text-xs font-bold">
                Upload your own site photo above or add data/images locally.
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
