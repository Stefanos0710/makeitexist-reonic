import React from "react";
import { Microphone, Camera } from "@phosphor-icons/react";

export type ButtonVariant =
  | "primary"
  | "secondary"
  | "gold"
  | "success"
  | "danger"
  | "outline"
  | "onNavyOutline"
  | "ghost";

export type ButtonSize = "sm" | "md" | "lg";

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  leftIcon?: React.ReactNode;
  rightIcon?: React.ReactNode;
  fullWidth?: boolean;
}

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary:
    "bg-[#071B71] text-white border-2 border-[#04104A] border-b-[4px] hover:bg-[#13288A] active:border-b-2",
  secondary:
    "bg-[#13288A] text-white border-2 border-[#071B71] border-b-[4px] hover:bg-[#1C36AD] active:border-b-2",
  gold:
    "bg-[#FFC043] text-[#071B71] border-2 border-[#D4920E] border-b-[4px] hover:bg-[#FFCA5E] active:border-b-2",
  success:
    "bg-[#16A34A] text-white border-2 border-[#117A37] border-b-[4px] hover:bg-[#15803D] active:border-b-2",
  danger:
    "bg-[#DC2626] text-white border-2 border-[#A31818] border-b-[4px] hover:bg-[#B91C1C] active:border-b-2",
  outline:
    "bg-white text-[#071B71] border-2 border-[#C7D4F5] border-b-[4px] hover:bg-[#F2F5FC] active:border-b-2",
  onNavyOutline:
    "bg-[#13288A] text-white border-2 border-[#314BC2] border-b-[4px] hover:bg-[#1C36AD] active:border-b-2",
  ghost:
    "bg-transparent text-[#071B71] border-2 border-transparent hover:bg-[#E6ECFF]",
};

const SIZE_CLASSES: Record<ButtonSize, string> = {
  sm: "h-10 px-3.5 text-sm gap-1.5 rounded-xl",
  md: "h-12 px-4.5 text-[15px] gap-2 rounded-2xl",
  lg: "h-14 px-6 text-base gap-2.5 rounded-2xl",
};

/**
 * Heavy tactile button with Duolingo-grade 3D bottom lip & bold icon alignment.
 * Minimum 40px–56px touch target for gloved / outdoor field use.
 */
export const Button: React.FC<ButtonProps> = ({
  variant = "primary",
  size = "md",
  leftIcon,
  rightIcon,
  fullWidth = false,
  className = "",
  disabled,
  children,
  ...rest
}) => {
  return (
    <button
      type="button"
      disabled={disabled}
      className={`reonic-tactile inline-flex cursor-pointer items-center justify-center font-extrabold tracking-tight select-none disabled:cursor-not-allowed disabled:opacity-45 ${VARIANT_CLASSES[variant]} ${SIZE_CLASSES[size]} ${fullWidth ? "w-full" : ""} ${className}`}
      {...rest}
    >
      {leftIcon && <span className="inline-flex shrink-0 items-center">{leftIcon}</span>}
      <span>{children}</span>
      {rightIcon && <span className="inline-flex shrink-0 items-center">{rightIcon}</span>}
    </button>
  );
};

interface CameraFabProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  label?: string;
  badgeCount?: number;
}

/**
 * Persistent Golden-Rule Camera FAB.
 * Anchored bottom-right so the salesperson can capture a photo at ANY moment.
 */
export const CameraFab: React.FC<CameraFabProps> = ({
  label = "Take photo",
  badgeCount,
  className = "",
  ...rest
}) => {
  return (
    <button
      type="button"
      aria-label={label}
      className={`reonic-tactile relative inline-flex h-15 w-15 cursor-pointer items-center justify-center rounded-2xl border-2 border-[#D4920E] border-b-[5px] bg-[#FFC043] text-[#071B71] shadow-[0_8px_20px_rgba(7,27,113,0.28)] hover:bg-[#FFCA5E] active:border-b-2 ${className}`}
      {...rest}
    >
      <Camera size={28} weight="bold" />
      {typeof badgeCount === "number" && badgeCount > 0 && (
        <span className="absolute -top-2 -right-2 inline-flex h-6 min-w-6 items-center justify-center rounded-full border-2 border-white bg-[#071B71] px-1.5 text-[11px] font-extrabold text-white">
          {badgeCount}
        </span>
      )}
    </button>
  );
};


interface VoiceFabProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  label?: string;
  /** true while a voice call is live: pulsing gold ring, tap reopens the call sheet */
  active?: boolean;
}

/**
 * VOICE FAB: sibling of the CameraFab (same tactile anatomy, Navy surface). Starts / reopens the in-app voice
 * agent call — a capture action like the camera, so it lives next to it in the ToastDock.
 */
export const VoiceFab: React.FC<VoiceFabProps> = ({ label = "Talk to the voice agent", active = false, className = "", ...rest }) => (
  <button
    type="button"
    aria-label={label}
    className={`reonic-tactile relative inline-flex h-15 w-15 cursor-pointer items-center justify-center rounded-2xl border-2 border-[#04104A] border-b-[5px] bg-[#13288A] text-white shadow-[0_8px_20px_rgba(7,27,113,0.28)] hover:bg-[#1C36AD] active:border-b-2 ${active ? "ring-4 ring-[#FFC043] animate-pulse" : ""} ${className}`}
    {...rest}
  >
    <Microphone size={28} weight="bold" />
    {active && (
      <span className="absolute -top-2 -right-2 inline-flex h-6 items-center justify-center rounded-full border-2 border-white bg-[#16A34A] px-1.5 text-[10px] font-extrabold text-white">
        LIVE
      </span>
    )}
  </button>
);
