import React, { useEffect, useId, useRef, useState } from "react";
import {
  SpinnerGap,
  Sparkle,
  Warning,
  ArrowsLeftRight,
  ShieldWarning,
  CaretUp,
  CaretDown,
  Stack,
  X,
} from "@phosphor-icons/react";
import { Button, CameraFab } from "./Button";

export type ToastKind = "analyzing" | "ready" | "warning" | "alert" | "conflict";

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

const TOAST_STYLES: Record<ToastKind, { iconBox: string; icon: React.ReactNode }> = {
  analyzing: { iconBox: "bg-well text-muted", icon: <SpinnerGap size={20} className="motion-safe:animate-spin" /> },
  ready: { iconBox: "bg-blue-soft text-link", icon: <Sparkle size={20} /> },
  warning: { iconBox: "bg-amber-soft text-amber", icon: <Warning size={20} /> },
  alert: { iconBox: "bg-red-soft text-red", icon: <ShieldWarning size={20} /> },
  conflict: { iconBox: "bg-red-soft text-red", icon: <ArrowsLeftRight size={20} /> },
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
    : "pointer-events-none fixed inset-x-0 bottom-0 z-40 mx-auto flex w-full max-w-[var(--app-width)] justify-end px-[var(--app-gutter)] pb-[max(1rem,env(safe-area-inset-bottom))]";

  const topStyle = topToast ? TOAST_STYLES[topToast.kind] : null;

  return (
    <div className={`${positionClasses} ${className}`}>
      <div className="flex w-full min-w-0 flex-col gap-2 sm:max-w-[26rem]">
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
            className="pointer-events-auto min-w-0 rounded-panel border border-line bg-paper p-2.5 text-ink shadow-float"
          >
            <div className="mb-1.5 flex items-center justify-between gap-2 px-1">
              <div className="flex items-center gap-2">
                <Stack size={18} weight="regular" className="text-muted" />
                <span className="text-sm font-semibold text-ink">
                  Review queue ({items.length})
                </span>
              </div>
              <Button
                size="sm"
                variant="ghost"
                onClick={closeQueue}
                className="size-10 !px-0"
                aria-label="Collapse queue"
              >
                <CaretDown size={16} weight="regular" />
              </Button>
            </div>

            <div className="max-h-[min(16rem,42dvh)] space-y-1.5 overflow-y-auto overscroll-contain">
              {items.map((item) => {
                const st = TOAST_STYLES[item.kind];
                return (
                  <div
                    key={item.id}
                    className={`flex min-w-0 items-center gap-1.5 rounded-xl border p-1.5 bg-canvas border-line`}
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
                        className={`inline-flex size-8 shrink-0 items-center justify-center rounded-[10px] ${st.iconBox}`}
                      >
                        {st.icon}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="text-sm leading-snug font-semibold wrap-anywhere">
                          {item.title}
                        </p>
                        {item.subtitle && <p className={`mt-0.5 text-xs leading-tight wrap-anywhere text-muted`}>{item.subtitle}</p>}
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
                        <X size={15} weight="regular" />
                      </Button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* BOTTOM DOCK BAR: [Stack Expand Button] + [Active Toast Pill] + [Camera FAB] */}
        <div className="flex min-w-0 items-end justify-end gap-2">
          {items.length > 0 && (
            <button
              type="button"
              ref={queueToggle}
              onClick={() => setStackOpen((o) => !o)}
              aria-label={queueVisible ? "Collapse review queue" : "Expand review queue"}
              aria-expanded={queueVisible}
              aria-controls={queueVisible ? queueId : undefined}
              className={`pointer-events-auto reonic-interactive inline-flex size-11 shrink-0 cursor-pointer flex-col items-center justify-center rounded-full border shadow-float ${
                queueVisible
                  ? "border-blue-line bg-blue-soft text-link"
                  : "border-line bg-paper text-ink hover:bg-well"
              }`}
            >
              <Stack size={17} weight="regular" />
              <span className="mt-0.5 text-[10px] leading-none font-semibold tabular-nums">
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
              className={`pointer-events-auto reonic-interactive flex min-h-12 min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-2xl border border-line bg-paper px-2.5 py-2 text-left shadow-float hover:bg-canvas disabled:cursor-default`}
            >
              <span
                className={`inline-flex size-8 shrink-0 items-center justify-center rounded-[10px] ${topStyle.iconBox}`}
              >
                {topStyle.icon}
              </span>

              <div className="min-w-0 flex-1">
                <p className="text-sm leading-snug font-semibold wrap-anywhere">
                  {topToast.title}
                </p>
                {topToast.subtitle && <p className={`mt-0.5 text-xs leading-tight wrap-anywhere text-muted`}>{topToast.subtitle}</p>}
              </div>

              {topToast.kind !== "analyzing" && <CaretUp size={14} weight="regular" className="shrink-0" />}
            </button>
          ) : (
            <div className="flex-1" />
          )}

          <CameraFab onClick={() => {
            setStackOpen(false);
            onCameraClick?.();
          }} className="pointer-events-auto shrink-0 [&>svg]:size-6" />
        </div>
      </div>
    </div>
  );
};
