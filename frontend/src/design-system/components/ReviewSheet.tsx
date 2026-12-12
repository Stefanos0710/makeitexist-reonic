import React, { useEffect, useId, useRef } from "react";
import { CaretDown, Camera } from "@phosphor-icons/react";
import { Button } from "./Button";

export interface ReviewSheetProps {
  open: boolean;
  eyebrow?: string;
  title: string;
  subtitle?: string;
  onCompactToToast: () => void;
  onQuickCamera?: () => void;
  footer?: React.ReactNode;
  compact?: boolean;
  children: React.ReactNode;
}

/**
 * GOLDEN RULE BOTTOM-UP REVIEW SHEET:
 * Expands from the ToastDock when tapped, groups affected items cleanly,
 * and ALWAYS lets the user compact it right back into the toast queue or jump to the camera.
 */
export const ReviewSheet: React.FC<ReviewSheetProps> = ({
  open,
  eyebrow,
  title,
  subtitle,
  onCompactToToast,
  onQuickCamera,
  footer,
  compact = false,
  children,
}) => {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const titleId = useId();
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!open || !dialog) return;
    const opener = document.activeElement;
    dialog.showModal();
    headingRef.current?.focus();
    return () => {
      dialog.close();
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
    };
  }, [open]);
  if (!open) return null;

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        onCompactToToast();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) onCompactToToast();
      }}
      className="fixed inset-0 m-0 h-dvh max-h-none w-full max-w-none items-end justify-center overflow-hidden bg-transparent p-0 open:flex backdrop:bg-ink/50 sm:px-4"
    >
      <div className="flex max-h-[min(92dvh,100%)] min-w-0 w-full max-w-[var(--sheet-width)] flex-col overflow-hidden rounded-t-[24px] border border-b-0 border-line bg-paper shadow-float [@media(max-height:500px)]:max-h-full">
        <div className={`shrink-0 border-b border-line ${compact ? "px-3 pt-1.5" : "px-4 pt-2.5 pb-3.5 sm:px-6"}`}>
          <div aria-hidden="true" className={`mx-auto h-1 w-9 rounded-full bg-line-strong ${compact ? "mb-0.5" : "mb-4"}`} />
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              {eyebrow && (
                <p className="mb-0.5 text-[11px] font-semibold tracking-wider text-muted uppercase">
                  {eyebrow}
                </p>
              )}
              <h2 ref={headingRef} id={titleId} tabIndex={-1}
                className={`leading-tight font-semibold tracking-tight wrap-anywhere ${compact ? "text-base" : "text-xl sm:text-2xl"}`}>{title}</h2>
            </div>

            <div className="flex shrink-0 items-center gap-1">
              {onQuickCamera && (
                <Button
                  size="sm"
                  variant="secondary"
                  aria-label="Take another photo"
                  className="size-11 !px-0"
                  onClick={onQuickCamera}
                >
                  <Camera size={18} weight="regular" />
                </Button>
              )}
              <Button
                size="sm"
                variant="ghost"
                aria-label="Minimize"
                title="Minimize"
                className="size-11 !px-0"
                onClick={onCompactToToast}
              >
                <CaretDown size={18} weight="regular" />
              </Button>
            </div>
          </div>
        </div>

        {/* Scrollable Body */}
        <div className={`min-h-0 flex-1 overflow-y-auto overscroll-contain wrap-anywhere ${compact ? "space-y-2 px-3 py-2" : "space-y-3 p-4 sm:p-6"}`}>
          {subtitle && (
            <p className="text-sm leading-relaxed text-muted">{subtitle}</p>
          )}
          {children}
        </div>

        {/* Sticky Footer */}
        {footer && (
          <div className={`shrink-0 border-t border-line bg-paper ${compact ? "px-3 pt-1 pb-[max(0.25rem,env(safe-area-inset-bottom))]" : "px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-6"}`}>
            {footer}
          </div>
        )}
      </div>
    </dialog>
  );
};
