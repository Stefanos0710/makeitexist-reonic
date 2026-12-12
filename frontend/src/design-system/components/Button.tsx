import React from "react";
import { Camera } from "@phosphor-icons/react";

export type ButtonVariant =
  | "primary"
  | "secondary"
  | "gold"
  | "success"
  | "danger"
  | "outline"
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
  primary: "border-transparent bg-action text-white hover:bg-action-hover",
  secondary: "border-transparent bg-blue-soft text-link hover:border-blue-line",
  gold: "border-amber-line bg-amber-soft text-amber hover:border-amber",
  success: "border-green-line bg-green-soft text-green-deep hover:border-green",
  danger: "border-red-line bg-red-soft text-red-deep hover:border-red",
  outline: "border-line bg-paper text-ink hover:border-line-strong hover:bg-canvas",
  ghost: "border-transparent bg-transparent text-muted hover:bg-well hover:text-ink",
};

const SIZE_CLASSES: Record<ButtonSize, string> = {
  sm: "min-h-11 rounded-control px-3 py-1.5 text-sm gap-1.5",
  md: "min-h-12 rounded-control px-4 py-2 text-sm gap-2",
  lg: "min-h-14 rounded-2xl px-5 py-2.5 text-base gap-2",
};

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
      className={`reonic-interactive inline-flex min-w-0 max-w-full cursor-pointer border items-center justify-center text-center leading-tight font-semibold select-none disabled:cursor-not-allowed disabled:opacity-45 ${VARIANT_CLASSES[variant]} ${SIZE_CLASSES[size]} ${fullWidth ? "w-full" : ""} ${className}`}
      {...rest}
    >
      {leftIcon && <span className="inline-flex shrink-0 items-center">{leftIcon}</span>}
      {children != null && <span className="min-w-0 wrap-anywhere">{children}</span>}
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
      className={`reonic-interactive relative inline-flex size-14 cursor-pointer items-center justify-center rounded-full bg-action text-white shadow-capture hover:bg-action-hover ${className}`}
      {...rest}
    >
      <Camera size={28} weight="regular" />
      {typeof badgeCount === "number" && badgeCount > 0 && (
        <span className="absolute -top-2 -right-2 inline-flex h-6 min-w-6 items-center justify-center rounded-full border border-white bg-ink px-1.5 text-[11px] font-semibold text-white">
          {badgeCount}
        </span>
      )}
    </button>
  );
};
