import React from "react";

export type IconBadgeTone =
  | "navy"
  | "royal"
  | "gold"
  | "softBlue"
  | "confirmed"
  | "danger"
  | "onNavy";

export type IconBadgeSize = "sm" | "md" | "lg";

interface IconBadgeProps {
  children: React.ReactNode;
  tone?: IconBadgeTone;
  size?: IconBadgeSize;
  className?: string;
}

const TONE_CLASSES: Record<IconBadgeTone, string> = {
  navy: "bg-[#071B71] text-white border-[#04104A]",
  royal: "bg-[#13288A] text-white border-[#071B71]",
  gold: "bg-[#FFC043] text-[#071B71] border-[#D4920E]",
  softBlue: "bg-[#E6ECFF] text-[#071B71] border-[#C7D4F5]",
  confirmed: "bg-[#E7F9EE] text-[#117A37] border-[#9EE2B8]",
  danger: "bg-[#FEE8E8] text-[#B91C1C] border-[#F8B4B4]",
  onNavy: "bg-[#13288A] text-[#FFC043] border-[#2A42B0]",
};

const SIZE_CLASSES: Record<IconBadgeSize, string> = {
  sm: "h-9 w-9 rounded-xl border-2",
  md: "h-11 w-11 rounded-2xl border-2",
  lg: "h-13 w-13 rounded-2xl border-2",
};

/**
 * Standardized heavy-stroke icon container.
 * Always pass a @phosphor-icons/react icon with weight="bold".
 */
export const IconBadge: React.FC<IconBadgeProps> = ({
  children,
  tone = "softBlue",
  size = "md",
  className = "",
}) => {
  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center ${TONE_CLASSES[tone]} ${SIZE_CLASSES[size]} ${className}`}
    >
      {children}
    </span>
  );
};
