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
      className={`reonic-tactile relative flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 p-3 text-center active:border-b-2 ${borderClasses} ${className}`}
    >
      {/* Top-right status pill */}
      {confirmed ? (
        <span className="absolute top-2 right-2 inline-flex h-6 w-6 items-center justify-center rounded-full bg-[#16A34A] text-white">
          <CheckCircle size={15} weight="bold" />
        </span>
      ) : aiRecommended ? (
        <span className="absolute top-2 right-2 inline-flex items-center gap-0.5 rounded-full bg-[#FFC043] px-1.5 py-0.5 text-[10px] font-extrabold text-[#071B71]">
          <Sparkle size={11} weight="bold" />
          AI
        </span>
      ) : null}

      {visual && (
        <div className="mb-2 flex h-12 w-12 items-center justify-center rounded-xl bg-white/80 text-[#071B71] shadow-xs">
          {visual}
        </div>
      )}

      <span className="text-sm leading-tight font-extrabold text-[#071B71]">{label}</span>
      {hint && (
        <span className="mt-0.5 text-[11px] leading-tight font-semibold text-[#586A9C]">
          {hint}
        </span>
      )}
    </button>
  );
};
