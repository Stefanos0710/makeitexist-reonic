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
 * Tactile Duolingo-style selectable card for visual choices (building type, roof tile,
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
    ? "border-[#16A34A] border-b-[4px] bg-[#E7F9EE]"
    : selected
    ? "border-[#071B71] border-b-[4px] bg-[#E6ECFF]"
    : aiRecommended
    ? "border-[#D4920E] border-b-[4px] bg-[#FFF6DC]"
    : "border-[#C7D4F5] border-b-[4px] bg-white hover:bg-[#F7F9FF]";

  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={selected || confirmed}
      className={`reonic-tactile flex min-h-10 min-w-0 cursor-pointer flex-col items-center justify-center rounded-xl border-2 p-2 text-center active:border-b-2 sm:rounded-2xl sm:p-3 ${borderClasses} ${className}`}
    >
      {visual && (
        <span className="mb-1.5 flex aspect-square w-10 max-w-full items-center justify-center rounded-xl bg-white/80 text-[#071B71] shadow-xs sm:w-12">
          {visual}
        </span>
      )}

      <span className="max-w-full text-xs leading-snug font-extrabold wrap-anywhere text-[#071B71] sm:text-sm">{label}</span>
      {hint && (
        <span className="mt-0.5 max-w-full text-[11px] leading-snug font-semibold wrap-anywhere text-[#586A9C]">
          {hint}
        </span>
      )}
      {confirmed ? (
        <span className="mt-1 inline-flex size-5 items-center justify-center rounded-full bg-[#16A34A] text-white">
          <CheckCircle size={13} weight="bold" aria-label="Confirmed" />
        </span>
      ) : aiRecommended ? (
        <span className="mt-1 inline-flex items-center gap-0.5 rounded-full bg-[#FFC043] px-1.5 py-0.5 text-[10px] font-extrabold text-[#071B71]">
          <Sparkle size={11} weight="bold" />
          AI
        </span>
      ) : null}
    </button>
  );
};
