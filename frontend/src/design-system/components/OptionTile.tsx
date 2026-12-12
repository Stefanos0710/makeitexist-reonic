import React from "react";
import { CheckCircle, Sparkle } from "@phosphor-icons/react";

export interface OptionTileProps {
  label: string;
  hint?: string;
  visual?: React.ReactNode;
  selected?: boolean;
  aiRecommended?: boolean;
  confirmed?: boolean;
  onClick?: () => void;
  className?: string;
}

/**
 * Selectable card for visual choices (building type, roof tile,
 * mossiness, electrical cabinet state, etc.). Accepts either a heavy Phosphor icon or a 3D graphic.
 */
export const OptionTile: React.FC<OptionTileProps> = ({
  label,
  hint,
  visual,
  selected = false,
  aiRecommended = false,
  confirmed = false,
  onClick,
  className = "",
}) => {
  const borderClasses = confirmed
    ? "border-green bg-green-soft"
    : selected
    ? "border-blue-line bg-blue-soft"
    : aiRecommended
    ? "border-amber-line bg-amber-soft"
    : "border-line bg-white hover:bg-canvas";

  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={selected || confirmed}
      className={`reonic-interactive flex min-h-10 min-w-0 cursor-pointer flex-col items-center justify-center rounded-control border p-2.5 text-center sm:p-3 ${borderClasses} ${className}`}
    >
      {visual && (
        <span className="mb-1.5 flex aspect-square w-10 max-w-full items-center justify-center rounded-control bg-well text-ink sm:w-12">
          {visual}
        </span>
      )}

      <span className="max-w-full text-xs leading-snug font-semibold wrap-anywhere text-ink sm:text-sm">{label}</span>
      {hint && (
        <span className="mt-0.5 max-w-full text-[11px] leading-snug font-semibold wrap-anywhere text-muted">
          {hint}
        </span>
      )}
      {confirmed ? (
        <span className="mt-1 inline-flex size-5 items-center justify-center rounded-full bg-green text-white">
          <CheckCircle size={13} weight="regular" aria-label="Confirmed" />
        </span>
      ) : aiRecommended ? (
        <span className="mt-1 inline-flex items-center gap-0.5 rounded-full bg-amber-soft px-1.5 py-0.5 text-[10px] font-semibold text-amber">
          <Sparkle size={11} weight="regular" />
          AI
        </span>
      ) : null}
    </button>
  );
};
