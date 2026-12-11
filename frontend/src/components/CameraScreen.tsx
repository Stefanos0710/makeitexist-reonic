import React from "react";
import {
  X,
  Camera,
  House,
  CubeFocus,
  Warning,
  Barcode,
  ShieldWarning,
  Thermometer,
} from "@phosphor-icons/react";
import { Button, IconBadge } from "../design-system";
import type { CameraScenarioId } from "../types/visit";

interface CameraScreenProps {
  open: boolean;
  onClose: () => void;
  onCaptureScenario: (scenario: CameraScenarioId) => void;
}

const SCENARIOS: Array<{
  id: CameraScenarioId;
  title: string;
  subtitle: string;
  tone: "navy" | "gold" | "danger" | "royal";
  icon: React.ReactNode;
}> = [
  {
    id: "roof_closeup",
    title: "Roof Close-Up",
    subtitle: "Autofills tile type, mossiness & condition",
    tone: "navy",
    icon: <House size={22} weight="bold" />,
  },
  {
    id: "exterior_360",
    title: "Outside House View (360°)",
    subtitle: "Triggers 3D multi-angle capture helper",
    tone: "royal",
    icon: <CubeFocus size={22} weight="bold" />,
  },
  {
    id: "meter_blurry",
    title: "Basement Meter (Blurry!)",
    subtitle: "Triggers blurry photo retake toast",
    tone: "gold",
    icon: <Warning size={22} weight="bold" />,
  },
  {
    id: "meter_ocr",
    title: "Basement Meter (Sharp OCR)",
    subtitle: "Extracts editable Meter ID via OCR",
    tone: "navy",
    icon: <Barcode size={22} weight="bold" />,
  },
  {
    id: "electrical_outdated",
    title: "Old Fuse Cabinet",
    subtitle: "Flags incompatible system + ? details",
    tone: "danger",
    icon: <ShieldWarning size={22} weight="bold" />,
  },
  {
    id: "hot_water_photo",
    title: "Hot Water Tank",
    subtitle: "Autofills 300L tank (test transcript conflict!)",
    tone: "royal",
    icon: <Thermometer size={22} weight="bold" />,
  },
];

/**
 * Full-screen mobile camera viewfinder (the ONLY non-toast full-screen takeover per the Golden Rule).
 * Includes 1-tap demo capture presets so every beat of the walkthrough is testable on any device.
 */
export const CameraScreen: React.FC<CameraScreenProps> = ({
  open,
  onClose,
  onCaptureScenario,
}) => {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-[#04104A] text-white">
      {/* Top Bar */}
      <div className="flex items-center justify-between border-b-2 border-[#13288A] px-4 py-3.5">
        <div>
          <p className="text-[11px] font-extrabold tracking-wider text-[#FFC043] uppercase">
            Instant Field Capture
          </p>
          <h2 className="text-base font-extrabold">Snap & Return to Checklist</h2>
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

      {/* Viewfinder Frame */}
      <div className="relative mx-auto flex w-full max-w-xl flex-1 flex-col justify-between p-4">
        <div className="relative flex flex-1 flex-col items-center justify-center rounded-3xl border-2 border-dashed border-[#3B57D9] bg-[#071B71]/80 p-5 text-center">
          {/* Corner Brackets */}
          <span className="absolute top-3 left-3 h-7 w-7 rounded-tl-xl border-t-4 border-l-4 border-[#FFC043]" />
          <span className="absolute top-3 right-3 h-7 w-7 rounded-tr-xl border-t-4 border-r-4 border-[#FFC043]" />
          <span className="absolute bottom-3 left-3 h-7 w-7 rounded-bl-xl border-b-4 border-l-4 border-[#FFC043]" />
          <span className="absolute right-3 bottom-3 h-7 w-7 rounded-br-xl border-r-4 border-b-4 border-[#FFC043]" />

          <span className="mb-3 inline-flex h-14 w-14 items-center justify-center rounded-2xl bg-[#13288A] text-[#FFC043]">
            <Camera size={30} weight="bold" />
          </span>
          <p className="text-sm font-extrabold text-white">
            Tap any scene below to simulate snapping a photo
          </p>
          <p className="mt-1 max-w-xs text-xs font-semibold text-[#B7C6F5]">
            Returns straight to your checklist while AI analyzes in the bottom Toast Stack.
          </p>

          <div className="mt-4 grid w-full grid-cols-1 gap-2 text-left sm:grid-cols-2">
            {SCENARIOS.map((sc) => (
              <button
                key={sc.id}
                type="button"
                onClick={() => onCaptureScenario(sc.id)}
                className="reonic-tactile flex cursor-pointer items-center gap-2.5 rounded-2xl border-2 border-[#2A42B0] border-b-[4px] bg-[#13288A] p-2.5 text-left hover:bg-[#1C36AD] active:border-b-2"
              >
                <IconBadge tone={sc.tone} size="sm">
                  {sc.icon}
                </IconBadge>
                <div className="min-w-0">
                  <p className="truncate text-xs font-extrabold text-white">{sc.title}</p>
                  <p className="truncate text-[11px] font-semibold text-[#B7C6F5]">
                    {sc.subtitle}
                  </p>
                </div>
              </button>
            ))}
          </div>
        </div>

        {/* Bottom Shutter Row */}
        <div className="mt-4 flex items-center justify-center gap-4 pb-1">
          <button
            type="button"
            onClick={() => onCaptureScenario("roof_closeup")}
            aria-label="Capture photo"
            className="reonic-tactile flex h-18 w-18 cursor-pointer items-center justify-center rounded-full border-4 border-white bg-[#FFC043] text-[#071B71] shadow-[0_0_0_5px_rgba(255,192,67,0.3)]"
          >
            <Camera size={30} weight="bold" />
          </button>
        </div>
      </div>
    </div>
  );
};
