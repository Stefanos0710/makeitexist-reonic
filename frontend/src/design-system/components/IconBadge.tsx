import React from "react";

export type IconBadgeTone = "neutral" | "blue" | "gold" | "softBlue" | "confirmed" | "danger";
export type IconBadgeSize = "sm" | "md" | "lg";

interface IconBadgeProps {
  children: React.ReactNode;
  tone?: IconBadgeTone;
  size?: IconBadgeSize;
  className?: string;
}

const TONE_CLASSES: Record<IconBadgeTone, string> = {
  neutral: "bg-well text-ink",
  blue: "bg-blue-soft text-action",
  gold: "bg-amber-soft text-amber",
  softBlue: "bg-blue-soft text-link",
  confirmed: "bg-green-soft text-green",
  danger: "bg-red-soft text-red",
};

const SIZE_CLASSES: Record<IconBadgeSize, string> = {
  sm: "size-8 rounded-[10px]",
  md: "size-11 rounded-control",
  lg: "size-13 rounded-2xl",
};

export const IconBadge: React.FC<IconBadgeProps> = ({
  children,
  tone = "neutral",
  size = "md",
  className = "",
}) => (
  <span className={`inline-flex shrink-0 items-center justify-center ${TONE_CLASSES[tone]} ${SIZE_CLASSES[size]} ${className}`}>
    {children}
  </span>
);
