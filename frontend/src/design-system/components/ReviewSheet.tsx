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
      className="fixed inset-0 m-0 h-dvh max-h-none w-full max-w-none items-end justify-center overflow-hidden bg-transparent p-0 open:flex backdrop:bg-[#071B71]/55 backdrop:backdrop-blur-[2px] sm:p-3"
    >
      <div className="flex max-h-[min(92dvh,100%)] min-w-0 w-full max-w-[440px] flex-col overflow-hidden rounded-t-2xl border-2 border-[#1C36AD] bg-[#F2F5FC] shadow-[0_-12px_40px_rgba(7,27,113,0.38)] sm:rounded-2xl [@media(max-height:500px)]:max-h-full">
        <div className="shrink-0 bg-[#071B71] px-3 py-2 text-white sm:px-4">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              {eyebrow && (
                <p className="text-[10px] font-extrabold tracking-wide text-[#FFC043] uppercase">
                  {eyebrow}
                </p>
              )}
              <h2 ref={headingRef} id={titleId} tabIndex={-1}
                className="text-[15px] leading-snug font-extrabold tracking-tight wrap-anywhere sm:text-base">{title}</h2>
            </div>

            <div className="flex shrink-0 items-center gap-1">
              {onQuickCamera && (
                <Button
                  size="sm"
                  variant="gold"
                  aria-label="Take another photo"
                  className="size-10 !px-0"
                  onClick={onQuickCamera}
                >
                  <Camera size={18} weight="bold" />
                </Button>
              )}
              <Button
                size="sm"
                variant="onNavyOutline"
                aria-label="Minimize"
                title="Minimize"
                className="size-10 !px-0"
                onClick={onCompactToToast}
              >
                <CaretDown size={18} weight="bold" />
              </Button>
            </div>
          </div>
        </div>

        {/* Scrollable Body */}
        <div className="min-h-0 flex-1 space-y-2.5 overflow-y-auto overscroll-contain p-3 wrap-anywhere sm:p-4">
          {subtitle && (
            <p className="text-xs leading-relaxed font-semibold text-[var(--text-secondary)]">{subtitle}</p>
          )}
          {children}
        </div>

        {/* Sticky Footer */}
        {footer && (
          <div className="shrink-0 border-t-2 border-[#C7D4F5] bg-white px-3 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] sm:px-4">
            {footer}
          </div>
        )}
      </div>
    </dialog>
  );
};
