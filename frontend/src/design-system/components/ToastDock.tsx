import React, { useState } from "react";
import {
  SpinnerGap,
  Sparkle,
  Warning,
  ArrowsLeftRight,
  CubeFocus,
  CaretUp,
  CaretDown,
  Stack,
  X,
} from "@phosphor-icons/react";
import { CameraFab, VoiceFab } from "./Button";

export type ToastKind = "analyzing" | "ready" | "warning" | "conflict" | "angle_360";

export interface ToastItem {
  id: string;
  kind: ToastKind;
  title: string;
  subtitle: string;
  countBadge?: number;
}

interface ToastDockProps {
  /** Full ordered queue of pending toast tasks (index 0 = top/most urgent) */
  toasts?: ToastItem[];
  /** Legacy single-toast prop (still supported for DesignSystemShowcase) */
  activeToast?: ToastItem | null;
  queuedCount?: number;
  onExpandToast?: (toast: ToastItem) => void;
  onDismissToast?: (toastId: string) => void;
  onCameraClick?: () => void;
  /** Optional in-app voice agent button, stacked above the camera */
  onVoiceClick?: () => void;
  voiceActive?: boolean;
  voiceLabel?: string;
  inlinePreview?: boolean;
  className?: string;
}

const TOAST_STYLES: Record<
  ToastKind,
  { shell: string; iconBox: string; icon: React.ReactNode; sub: string; pill: string }
> = {
  analyzing: {
    shell: "bg-[#071B71] text-white border-[#1C36AD]",
    iconBox: "bg-[#13288A] text-[#FFC043]",
    icon: <SpinnerGap size={20} weight="bold" className="animate-spin" />,
    sub: "text-[#B7C6F5]",
    pill: "bg-[#13288A] text-[#FFC043]",
  },
  ready: {
    shell: "bg-[#071B71] text-white border-[#FFC043]",
    iconBox: "bg-[#FFC043] text-[#071B71]",
    icon: <Sparkle size={20} weight="bold" />,
    sub: "text-[#DCE5FF]",
    pill: "bg-[#FFC043] text-[#071B71]",
  },
  warning: {
    shell: "bg-[#FFF6DC] text-[#071B71] border-[#D4920E]",
    iconBox: "bg-[#FFC043] text-[#071B71]",
    icon: <Warning size={20} weight="bold" />,
    sub: "text-[#664100]",
    pill: "bg-[#FFC043] text-[#071B71]",
  },
  conflict: {
    shell: "bg-[#DC2626] text-white border-[#991B1B]",
    iconBox: "bg-white text-[#DC2626]",
    icon: <ArrowsLeftRight size={20} weight="bold" />,
    sub: "text-[#FEE2E2]",
    pill: "bg-white text-[#DC2626]",
  },
  angle_360: {
    shell: "bg-[#13288A] text-white border-[#FFC043]",
    iconBox: "bg-[#FFC043] text-[#071B71]",
    icon: <CubeFocus size={20} weight="bold" />,
    sub: "text-[#DCE5FF]",
    pill: "bg-[#FFC043] text-[#071B71]",
  },
};

/**
 * GOLDEN RULE EXPANDABLE TODO TOAST STACK + PERSISTENT CAMERA FAB:
 * - Bottom-left stack button (or hover on desktop) expands the full pending todo list
 *   so the user can choose which review/conflict/retake step to tackle in any order.
 * - Live-synced with the root checklist: items resolved anywhere vanish automatically.
 */
export const ToastDock: React.FC<ToastDockProps> = ({
  toasts,
  activeToast,
  queuedCount = 0,
  onExpandToast,
  onDismissToast,
  onCameraClick,
  onVoiceClick,
  voiceActive,
  voiceLabel,
  inlinePreview = false,
  className = "",
}) => {
  const [stackOpen, setStackOpen] = useState(false);

  const items: ToastItem[] =
    toasts !== undefined ? toasts : activeToast ? [activeToast] : [];
  const topToast = items[0] ?? null;
  const totalCount = toasts !== undefined ? items.length : topToast ? 1 + queuedCount : 0;
  const hasMultiple = items.length > 1;

  const positionClasses = inlinePreview
    ? "relative w-full"
    : "fixed inset-x-0 bottom-0 z-40 mx-auto max-w-2xl px-4 pb-4 pointer-events-none";

  const topStyle = topToast ? TOAST_STYLES[topToast.kind] : null;

  return (
    <div className={`${positionClasses} ${className}`}>
      <div
        className="pointer-events-auto flex flex-col gap-2"
        onMouseLeave={() => {
          // Collapse hover-expanded stack cleanly on desktop when cursor leaves
          if (stackOpen && items.length <= 1) setStackOpen(false);
        }}
      >
        {/* EXPANDED STEP-BY-STEP PENDING TODO LIST */}
        {stackOpen && items.length > 0 && (
          <div className="rounded-3xl border-2 border-[#1C36AD] bg-[#071B71]/96 p-3 text-white shadow-[0_14px_36px_rgba(7,27,113,0.42)] backdrop-blur-sm">
            <div className="mb-2.5 flex items-center justify-between px-1">
              <div className="flex items-center gap-2">
                <Stack size={18} weight="bold" className="text-[#FFC043]" />
                <span className="text-xs font-extrabold tracking-wider text-[#FFC043] uppercase">
                  Review Queue ({items.length}) — Tap any step
                </span>
              </div>
              <button
                type="button"
                onClick={() => setStackOpen(false)}
                className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg bg-[#13288A] text-white hover:bg-[#1C36AD]"
                aria-label="Collapse queue"
              >
                <CaretDown size={16} weight="bold" />
              </button>
            </div>

            <div className="max-h-64 space-y-2 overflow-y-auto pr-0.5">
              {items.map((item, idx) => {
                const st = TOAST_STYLES[item.kind];
                return (
                  <div
                    key={item.id}
                    className={`flex items-center gap-2 rounded-2xl border-2 border-b-[3px] p-2.5 transition ${st.shell}`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setStackOpen(false);
                        onExpandToast?.(item);
                      }}
                      className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5 text-left"
                    >
                      <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-black/20 text-[11px] font-extrabold">
                        {idx + 1}
                      </span>
                      <span
                        className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${st.iconBox}`}
                      >
                        {st.icon}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-extrabold tracking-tight">
                          {item.title}
                        </p>
                        <p className={`truncate text-[11px] font-semibold ${st.sub}`}>
                          {item.subtitle}
                        </p>
                      </div>
                    </button>

                    {onDismissToast && item.kind !== "analyzing" && (
                      <button
                        type="button"
                        onClick={() => onDismissToast(item.id)}
                        aria-label="Dismiss toast"
                        className="inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-xl bg-black/15 hover:bg-black/25"
                      >
                        <X size={15} weight="bold" />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* BOTTOM DOCK BAR: [Stack Expand Button] + [Active Toast Pill] + [Gold Camera FAB] */}
        <div className="flex items-end justify-end gap-2.5">
          {items.length > 0 && (
            <button
              type="button"
              onClick={() => setStackOpen((o) => !o)}
              onMouseEnter={() => {
                if (hasMultiple) setStackOpen(true);
              }}
              aria-label="Expand review queue"
              className={`reonic-tactile relative inline-flex h-15 w-14 shrink-0 cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-b-[4px] shadow-[0_8px_20px_rgba(7,27,113,0.28)] active:border-b-2 ${
                stackOpen
                  ? "border-[#D4920E] bg-[#FFC043] text-[#071B71]"
                  : "border-[#1C36AD] bg-[#071B71] text-white hover:bg-[#13288A]"
              }`}
            >
              <Stack size={22} weight="bold" />
              <span className="mt-0.5 text-[10px] leading-none font-extrabold tabular-nums">
                {totalCount}
              </span>
            </button>
          )}

          {topToast && topStyle ? (
            <button
              type="button"
              onClick={() => {
                setStackOpen(false);
                onExpandToast?.(topToast);
              }}
              className={`reonic-tactile relative flex min-h-15 flex-1 cursor-pointer items-center gap-3 rounded-2xl border-2 border-b-[4px] px-3.5 py-2.5 text-left shadow-[0_10px_28px_rgba(7,27,113,0.28)] active:border-b-2 ${topStyle.shell}`}
            >
              {totalCount > 1 && !stackOpen && (
                <span className="absolute -top-3 left-3 rounded-full border-2 border-white bg-[#FFC043] px-2 py-0.5 text-[10px] font-extrabold text-[#071B71] shadow-xs">
                  +{totalCount - 1} more in queue
                </span>
              )}

              <span
                className={`inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${topStyle.iconBox}`}
              >
                {topStyle.icon}
              </span>

              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-extrabold tracking-tight">
                  {topToast.title}
                </p>
                <p className={`truncate text-xs font-semibold ${topStyle.sub}`}>
                  {topToast.subtitle}
                </p>
              </div>

              <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-white/15">
                <CaretUp size={18} weight="bold" />
              </span>
            </button>
          ) : (
            <div className="flex-1" />
          )}

          <div className="flex flex-col items-center gap-2">
            {onVoiceClick && <VoiceFab onClick={onVoiceClick} active={voiceActive} label={voiceLabel} />}
            <CameraFab onClick={onCameraClick} />
          </div>
        </div>
      </div>
    </div>
  );
};
