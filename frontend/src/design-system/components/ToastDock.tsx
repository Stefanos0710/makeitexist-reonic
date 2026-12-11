import React from "react";
import {
  SpinnerGap,
  Sparkle,
  Warning,
  ArrowsLeftRight,
  CubeFocus,
  CaretUp,
} from "@phosphor-icons/react";
import { CameraFab } from "./Button";

export type ToastKind = "analyzing" | "ready" | "warning" | "conflict" | "angle_360";

export interface ToastItem {
  id: string;
  kind: ToastKind;
  title: string;
  subtitle: string;
  countBadge?: number;
}

interface ToastDockProps {
  activeToast: ToastItem | null;
  queuedCount?: number;
  onExpandToast?: (toast: ToastItem) => void;
  onCameraClick?: () => void;
  /** Render inline inside a demo frame instead of fixed to viewport */
  inlinePreview?: boolean;
  className?: string;
}

const TOAST_STYLES: Record<
  ToastKind,
  { shell: string; iconBox: string; icon: React.ReactNode; sub: string }
> = {
  analyzing: {
    shell: "bg-[#071B71] text-white border-[#1C36AD]",
    iconBox: "bg-[#13288A] text-[#FFC043]",
    icon: <SpinnerGap size={22} weight="bold" className="animate-spin" />,
    sub: "text-[#B7C6F5]",
  },
  ready: {
    shell: "bg-[#071B71] text-white border-[#FFC043]",
    iconBox: "bg-[#FFC043] text-[#071B71]",
    icon: <Sparkle size={22} weight="bold" />,
    sub: "text-[#DCE5FF]",
  },
  warning: {
    shell: "bg-[#FFF6DC] text-[#071B71] border-[#D4920E]",
    iconBox: "bg-[#FFC043] text-[#071B71]",
    icon: <Warning size={22} weight="bold" />,
    sub: "text-[#664100]",
  },
  conflict: {
    shell: "bg-[#DC2626] text-white border-[#991B1B]",
    iconBox: "bg-white text-[#DC2626]",
    icon: <ArrowsLeftRight size={22} weight="bold" />,
    sub: "text-[#FEE2E2]",
  },
  angle_360: {
    shell: "bg-[#13288A] text-white border-[#FFC043]",
    iconBox: "bg-[#FFC043] text-[#071B71]",
    icon: <CubeFocus size={22} weight="bold" />,
    sub: "text-[#DCE5FF]",
  },
};

/**
 * GOLDEN RULE FLOATING BOTTOM DOCK:
 * - Unreviewed AI updates, blurry retakes, conflicts & 360° nudges live here.
 * - Tapping the toast expands the ReviewSheet upwards.
 * - The chunky gold CameraFab is ALWAYS reachable bottom-right so any flow can be abandoned instantly.
 */
export const ToastDock: React.FC<ToastDockProps> = ({
  activeToast,
  queuedCount = 0,
  onExpandToast,
  onCameraClick,
  inlinePreview = false,
  className = "",
}) => {
  const positionClasses = inlinePreview
    ? "relative w-full"
    : "fixed inset-x-0 bottom-0 z-40 mx-auto max-w-xl px-4 pb-4 pointer-events-none";

  const style = activeToast ? TOAST_STYLES[activeToast.kind] : null;

  return (
    <div className={`${positionClasses} ${className}`}>
      <div className="pointer-events-auto flex items-end justify-end gap-3">
        {activeToast && style ? (
          <button
            type="button"
            onClick={() => onExpandToast?.(activeToast)}
            className={`reonic-tactile relative flex min-h-15 min-w-0 flex-1 cursor-pointer items-center gap-3 rounded-2xl border-2 border-b-[4px] px-3.5 py-2.5 text-left shadow-[0_10px_28px_rgba(7,27,113,0.28)] active:border-b-2 ${style.shell}`}
          >
            {queuedCount > 0 && (
              <span className="absolute -top-3 left-3 rounded-full border-2 border-white bg-[#FFC043] px-2 py-0.5 text-[10px] font-extrabold text-[#071B71] shadow-xs">
                +{queuedCount} in stack
              </span>
            )}

            <span
              className={`inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${style.iconBox}`}
            >
              {style.icon}
            </span>

            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-extrabold tracking-tight">
                {activeToast.title}
              </p>
              <p className={`truncate text-xs font-semibold ${style.sub}`}>
                {activeToast.subtitle}
              </p>
            </div>

            <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-white/15">
              <CaretUp size={18} weight="bold" />
            </span>
          </button>
        ) : (
          <div className="flex-1" />
        )}

        <CameraFab onClick={onCameraClick} />
      </div>
    </div>
  );
};
