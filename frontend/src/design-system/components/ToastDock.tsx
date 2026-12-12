import React, { useEffect, useId, useRef, useState } from "react";
import {
  SpinnerGap,
  Sparkle,
  Warning,
  ArrowsLeftRight,
  ShieldWarning,
  CubeFocus,
  CaretUp,
  CaretDown,
  Stack,
  X,
} from "@phosphor-icons/react";
import { Button, CameraFab } from "./Button";

export type ToastKind = "analyzing" | "ready" | "warning" | "alert" | "conflict" | "angle_360";

export interface ToastItem {
  id: string;
  kind: ToastKind;
  title: string;
  subtitle: string;
  countBadge?: number;
  canDismiss?: boolean;
}

interface ToastDockProps {
  /** Full ordered queue of pending toast tasks (index 0 = top/most urgent) */
  toasts?: ToastItem[];
  activeToast?: ToastItem | null;
  queuedCount?: number;
  onExpandToast?: (toast: ToastItem) => void;
  onDismissToast?: (toastId: string) => void;
  onCameraClick?: () => void;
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
    icon: <SpinnerGap size={20} weight="bold" className="animate-spin" />,
    sub: "text-[#B7C6F5]",
  },
  ready: {
    shell: "bg-[#071B71] text-white border-[#FFC043]",
    iconBox: "bg-[#FFC043] text-[#071B71]",
    icon: <Sparkle size={20} weight="bold" />,
    sub: "text-[#DCE5FF]",
  },
  warning: {
    shell: "bg-[#FFF6DC] text-[#071B71] border-[#D4920E]",
    iconBox: "bg-[#FFC043] text-[#071B71]",
    icon: <Warning size={20} weight="bold" />,
    sub: "text-[#664100]",
  },
  alert: {
    shell: "bg-[#DC2626] text-white border-[#991B1B]",
    iconBox: "bg-white text-[#DC2626]",
    icon: <ShieldWarning size={20} weight="bold" />,
    sub: "text-[#FEE2E2]",
  },
  conflict: {
    shell: "bg-[#DC2626] text-white border-[#991B1B]",
    iconBox: "bg-white text-[#DC2626]",
    icon: <ArrowsLeftRight size={20} weight="bold" />,
    sub: "text-[#FEE2E2]",
  },
  angle_360: {
    shell: "bg-[#13288A] text-white border-[#FFC043]",
    iconBox: "bg-[#FFC043] text-[#071B71]",
    icon: <CubeFocus size={20} weight="bold" />,
    sub: "text-[#DCE5FF]",
  },
};

/**
 * GOLDEN RULE EXPANDABLE TODO TOAST STACK + PERSISTENT CAMERA FAB:
 * - Bottom-left stack button expands the full pending todo list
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
  inlinePreview = false,
  className = "",
}) => {
  const [stackOpen, setStackOpen] = useState(false);
  const queueId = useId();
  const queuePanel = useRef<HTMLDivElement>(null);
  const queueToggle = useRef<HTMLButtonElement>(null);

  const items: ToastItem[] =
    toasts !== undefined ? toasts : activeToast ? [activeToast] : [];
  const topToast = items[0] ?? null;
  const totalCount = toasts?.length ?? (topToast ? 1 + queuedCount : 0);
  const queueVisible = stackOpen && items.length > 0;
  useEffect(() => {
    if (!items.length) setStackOpen(false);
  }, [items.length]);
  useEffect(() => {
    if (queueVisible) queuePanel.current?.focus({ preventScroll: true });
  }, [queueVisible]);

  const closeQueue = () => {
    setStackOpen(false);
    queueToggle.current?.focus({ preventScroll: true });
  };

  const positionClasses = inlinePreview
    ? "relative w-full"
    : "pointer-events-none fixed inset-x-0 bottom-0 z-40 mx-auto w-full max-w-[440px] px-2.5 pb-[max(0.5rem,env(safe-area-inset-bottom))]";

  const topStyle = topToast ? TOAST_STYLES[topToast.kind] : null;

  return (
    <div className={`${positionClasses} ${className}`}>
      <div className="flex min-w-0 flex-col gap-2">
        {queueVisible && (
          <div
            ref={queuePanel}
            id={queueId}
            role="region"
            aria-label="Review queue"
            tabIndex={-1}
            onKeyDown={(event) => {
              if (event.key === "Escape") closeQueue();
            }}
            className="pointer-events-auto min-w-0 rounded-2xl border-2 border-[#1C36AD] bg-[#071B71]/96 p-2 text-white shadow-[0_14px_36px_rgba(7,27,113,0.42)]"
          >
            <div className="mb-1.5 flex items-center justify-between gap-2 px-1">
              <div className="flex items-center gap-2">
                <Stack size={18} weight="bold" className="text-[#FFC043]" />
                <span className="text-xs font-extrabold tracking-wider text-[#FFC043] uppercase">
                  Review queue ({items.length})
                </span>
              </div>
              <Button
                size="sm"
                variant="onNavyOutline"
                onClick={closeQueue}
                className="size-10 !px-0"
                aria-label="Collapse queue"
              >
                <CaretDown size={16} weight="bold" />
              </Button>
            </div>

            <div className="max-h-[min(16rem,42dvh)] space-y-1.5 overflow-y-auto overscroll-contain">
              {items.map((item) => {
                const st = TOAST_STYLES[item.kind];
                return (
                  <div
                    key={item.id}
                    className={`flex min-w-0 items-center gap-1.5 rounded-xl border-2 border-b-[3px] p-1.5 ${st.shell}`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        closeQueue();
                        onExpandToast?.(item);
                      }}
                      disabled={item.kind === "analyzing"}
                      className="flex min-h-10 min-w-0 flex-1 cursor-pointer items-center gap-2 text-left disabled:cursor-default"
                    >
                      <span
                        className={`inline-flex size-7 shrink-0 items-center justify-center rounded-lg ${st.iconBox}`}
                      >
                        {st.icon}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="text-xs leading-snug font-extrabold wrap-anywhere">
                          {item.title}
                        </p>
                        {item.subtitle && <p className={`mt-0.5 text-[11px] leading-tight font-semibold wrap-anywhere ${st.sub}`}>{item.subtitle}</p>}
                      </div>
                    </button>

                    {onDismissToast && item.kind !== "analyzing" && item.canDismiss !== false && (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => onDismissToast(item.id)}
                        aria-label="Keep estimates"
                        className="size-10 shrink-0 !px-0"
                      >
                        <X size={15} weight="bold" />
                      </Button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* BOTTOM DOCK BAR: [Stack Expand Button] + [Active Toast Pill] + [Gold Camera FAB] */}
        <div className="flex min-w-0 items-end justify-end gap-1.5">
          {items.length > 0 && (
            <button
              type="button"
              ref={queueToggle}
              onClick={() => setStackOpen((o) => !o)}
              aria-label={queueVisible ? "Collapse review queue" : "Expand review queue"}
              aria-expanded={queueVisible}
              aria-controls={queueVisible ? queueId : undefined}
              className={`pointer-events-auto reonic-tactile inline-flex size-11 shrink-0 cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-b-[4px] shadow-[0_8px_20px_rgba(7,27,113,0.28)] active:border-b-2 ${
                queueVisible
                  ? "border-[#D4920E] bg-[#FFC043] text-[#071B71]"
                  : "border-[#1C36AD] bg-[#071B71] text-white hover:bg-[#13288A]"
              }`}
            >
              <Stack size={17} weight="bold" />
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
              disabled={topToast.kind === "analyzing"}
              className={`pointer-events-auto reonic-tactile flex min-h-12 min-w-0 flex-1 cursor-pointer items-center gap-1.5 rounded-xl border-2 border-b-[4px] px-2 py-1.5 text-left shadow-[0_10px_28px_rgba(7,27,113,0.28)] active:border-b-2 disabled:cursor-default ${topStyle.shell}`}
            >
              <span
                className={`inline-flex size-7 shrink-0 items-center justify-center rounded-lg ${topStyle.iconBox}`}
              >
                {topStyle.icon}
              </span>

              <div className="min-w-0 flex-1">
                <p className="text-xs leading-snug font-extrabold wrap-anywhere">
                  {topToast.title}
                </p>
                {topToast.subtitle && <p className={`mt-0.5 text-[11px] leading-tight font-semibold wrap-anywhere ${topStyle.sub}`}>{topToast.subtitle}</p>}
              </div>

              {topToast.kind !== "analyzing" && <CaretUp size={14} weight="bold" className="shrink-0" />}
            </button>
          ) : (
            <div className="flex-1" />
          )}

          <CameraFab onClick={() => {
            setStackOpen(false);
            onCameraClick?.();
          }} className="pointer-events-auto !size-12 shrink-0 [&>svg]:size-6" />
        </div>
      </div>
    </div>
  );
};
