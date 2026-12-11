import React, { useEffect, useRef, useState } from "react";
import {
  X,
  Camera,
  CubeFocus,
  Warning,
  Barcode,
  ShieldWarning,
  Thermometer,
  UploadSimple,
  Microphone,
  PaperPlaneRight,
  Sparkle,
} from "@phosphor-icons/react";
import { Button, IconBadge } from "../design-system";
import { fetchRoofHealth, fetchRoofPresets } from "../api/roofApi";
import type { RoofHealth, RoofPreset } from "./roof/roofTypes";
import type { CameraScenarioId } from "../types/visit";

export interface RealRoofCapturePayload {
  file?: File | null;
  presetId?: string | null;
  transcript?: string | null;
  label: string;
}

interface CameraScreenProps {
  open: boolean;
  onClose: () => void;
  onCaptureScenario: (scenario: CameraScenarioId) => void;
  onCaptureRealRoof: (payload: RealRoofCapturePayload) => void;
}

const OTHER_DOMAIN_SCENARIOS: Array<{
  id: CameraScenarioId;
  title: string;
  subtitle: string;
  tone: "navy" | "gold" | "danger" | "royal";
  icon: React.ReactNode;
}> = [
  {
    id: "exterior_360",
    title: "Outside House (360°)",
    subtitle: "3D multi-angle helper",
    tone: "royal",
    icon: <CubeFocus size={20} weight="bold" />,
  },
  {
    id: "meter_blurry",
    title: "Meter (Blurry!)",
    subtitle: "Retake warning toast",
    tone: "gold",
    icon: <Warning size={20} weight="bold" />,
  },
  {
    id: "meter_ocr",
    title: "Meter (Sharp OCR)",
    subtitle: "Editable Meter ID",
    tone: "navy",
    icon: <Barcode size={20} weight="bold" />,
  },
  {
    id: "electrical_outdated",
    title: "Old Fuse Cabinet",
    subtitle: "Incompatible flag",
    tone: "danger",
    icon: <ShieldWarning size={20} weight="bold" />,
  },
  {
    id: "hot_water_photo",
    title: "Hot Water Tank",
    subtitle: "Test transcript conflict",
    tone: "royal",
    icon: <Thermometer size={20} weight="bold" />,
  },
];

/**
 * Full-screen mobile camera & capture hub (the ONLY non-toast full-screen view per the Golden Rule).
 * Supports REAL roof photo uploads, real Reonic sample roof presets, live voice/text notes
 * connected to POST /api/roof-tile/analyze, plus demo triggers for teammates' other domains.
 */
export const CameraScreen: React.FC<CameraScreenProps> = ({
  open,
  onClose,
  onCaptureScenario,
  onCaptureRealRoof,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [presets, setPresets] = useState<RoofPreset[]>([]);
  const [health, setHealth] = useState<RoofHealth | null>(null);
  const [note, setNote] = useState("");
  const [listening, setListening] = useState(false);

  useEffect(() => {
    if (!open) return;
    fetchRoofHealth().then(setHealth);
    fetchRoofPresets().then(setPresets);
  }, [open]);

  if (!open) return null;

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    onCaptureRealRoof({
      file,
      transcript: note.trim() || null,
      label: file.name,
    });
    setNote("");
    e.target.value = "";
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
    if (!SR) {
      setNote("Note to myself: this roof is definitely a Frankfurt Pan.");
      return;
    }
    const rec = new SR();
    rec.lang = "en-US";
    setListening(true);
    rec.onresult = (ev) => {
      const text = ev.results?.[0]?.[0]?.transcript;
      if (text) setNote((prev) => (prev ? `${prev} ${text}` : text));
    };
    rec.onend = () => setListening(false);
    rec.onerror = () => setListening(false);
    rec.start();
  };

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-[#04104A] text-white">
      {/* Top Bar */}
      <div className="flex items-center justify-between border-b-2 border-[#13288A] px-4 py-3">
        <div className="flex items-center gap-2.5">
          <div>
            <p className="text-[11px] font-extrabold tracking-wider text-[#FFC043] uppercase">
              Instant Field Capture
            </p>
            <h2 className="text-base font-extrabold">Snap Photo or Note</h2>
          </div>
          {health && (
            <span
              className={`rounded-full border-2 px-2 py-0.5 text-[10px] font-extrabold ${
                health.api_key_configured
                  ? "border-[#16A34A] bg-[#16A34A]/20 text-[#86EFAC]"
                  : "border-[#FFC043] bg-[#FFC043]/15 text-[#FFC043]"
              }`}
            >
              {health.api_key_configured ? `Live AI · ${health.vision_model}` : "API Key Needed"}
            </span>
          )}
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

      {/* Scrollable Capture Workspace */}
      <div className="mx-auto flex w-full max-w-xl flex-1 flex-col gap-4 overflow-y-auto p-4">
        {/* 1. REAL ROOF AI CAPTURE (Camera / Upload + Voice/Text Note) */}
        <div className="rounded-3xl border-2 border-[#2A42B0] bg-[#071B71] p-4">
          <div className="mb-3 flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 text-xs font-extrabold tracking-wider text-[#FFC043] uppercase">
              <Sparkle size={15} weight="bold" />
              Live Roof Tile AI Pipeline
            </span>
            <span className="text-[11px] font-bold text-[#B7C6F5]">
              POST /api/roof-tile/analyze
            </span>
          </div>

          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            capture="environment"
            className="hidden"
            onChange={handleFileChange}
          />

          <Button
            variant="gold"
            size="lg"
            fullWidth
            leftIcon={<UploadSimple size={22} weight="bold" />}
            onClick={() => fileInputRef.current?.click()}
          >
            Take / Upload Real Roof Photo
          </Button>

          {/* Optional Voice / Text Note */}
          <div className="mt-3 flex items-center gap-2">
            <button
              type="button"
              onClick={handleVoiceMic}
              aria-label="Dictate voice note"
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
              placeholder="Optional voice/text note (e.g. 'Frankfurt pan tile')…"
              className="h-11 flex-1 rounded-xl border-2 border-[#2A42B0] bg-[#13288A] px-3 text-xs font-bold text-white placeholder-[#8FA4E8] outline-none focus:border-[#FFC043]"
            />
            <Button
              size="sm"
              variant="secondary"
              disabled={!note.trim()}
              aria-label="Send note only"
              onClick={() => {
                onCaptureRealRoof({
                  transcript: note.trim(),
                  label: "Voice note",
                });
                setNote("");
              }}
            >
              <PaperPlaneRight size={17} weight="bold" />
            </Button>
          </div>

          {/* Real Reonic Sample Roof Photos from Backend */}
          {presets.length > 0 && (
            <div className="mt-3.5">
              <p className="mb-2 text-[11px] font-extrabold tracking-wider text-[#B7C6F5] uppercase">
                Real Reonic Roof Photos (tap to analyze live)
              </p>
              <div className="grid grid-cols-2 gap-2">
                {presets.slice(0, 4).map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => {
                      onCaptureRealRoof({
                        presetId: preset.id,
                        transcript: note.trim() || null,
                        label: preset.label,
                      });
                      setNote("");
                    }}
                    className="reonic-tactile flex cursor-pointer items-center gap-2.5 overflow-hidden rounded-2xl border-2 border-[#2A42B0] border-b-[4px] bg-[#13288A] p-2 text-left hover:border-[#FFC043] active:border-b-2"
                  >
                    {preset.photo_url ? (
                      <img
                        src={preset.photo_url}
                        alt={preset.label}
                        className="h-11 w-11 shrink-0 rounded-xl border border-white/20 object-cover"
                      />
                    ) : (
                      <span className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#071B71] text-[#FFC043]">
                        <Camera size={20} weight="bold" />
                      </span>
                    )}
                    <div className="min-w-0">
                      <p className="truncate text-xs font-extrabold text-white">
                        {preset.label}
                      </p>
                      <p className="truncate text-[10px] font-semibold text-[#B7C6F5]">
                        {preset.badge || preset.description}
                      </p>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* 2. OTHER TEAMMATES' DOMAIN SIMULATORS */}
        <div className="rounded-3xl border-2 border-[#1C36AD] bg-[#071B71]/70 p-3.5">
          <p className="mb-2.5 text-[11px] font-extrabold tracking-wider text-[#B7C6F5] uppercase">
            Other Domain Captures (Simulated for Full Demo)
          </p>
          <div className="grid grid-cols-2 gap-2">
            {OTHER_DOMAIN_SCENARIOS.map((sc) => (
              <button
                key={sc.id}
                type="button"
                onClick={() => onCaptureScenario(sc.id)}
                className="reonic-tactile flex cursor-pointer items-center gap-2 rounded-2xl border-2 border-[#2A42B0] border-b-[3px] bg-[#13288A] p-2 text-left hover:bg-[#1C36AD] active:border-b-2"
              >
                <IconBadge tone={sc.tone} size="sm">
                  {sc.icon}
                </IconBadge>
                <div className="min-w-0">
                  <p className="truncate text-xs font-extrabold text-white">{sc.title}</p>
                  <p className="truncate text-[10px] font-semibold text-[#B7C6F5]">
                    {sc.subtitle}
                  </p>
                </div>
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
