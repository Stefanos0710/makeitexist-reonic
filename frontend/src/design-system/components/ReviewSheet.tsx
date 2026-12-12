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
      className="fixed inset-0 m-0 h-full max-h-none w-full max-w-none items-end justify-center bg-transparent p-0 open:flex backdrop:bg-[#071B71]/55 backdrop:backdrop-blur-[2px] sm:p-4"
    >
      <div className="flex max-h-[88vh] w-full max-w-xl flex-col overflow-hidden rounded-t-[26px] border-2 border-[#1C36AD] bg-[#F2F5FC] shadow-[0_-12px_40px_rgba(7,27,113,0.38)] sm:rounded-[26px]">
        {/* Reonic Navy Sheet Header */}
        <div className="bg-[#071B71] px-4 pt-3 pb-4 text-white sm:px-5">
          <div className="mx-auto mb-3 h-1.5 w-12 rounded-full bg-white/25" />

          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              {eyebrow && (
                <p className="text-[11px] font-extrabold tracking-wider text-[#FFC043] uppercase">
                  {eyebrow}
                </p>
              )}
              <h2 ref={headingRef} id={titleId} tabIndex={-1}
                className="break-words text-lg leading-tight font-extrabold tracking-tight">{title}</h2>
              {subtitle && (
                <p className="mt-0.5 text-xs font-semibold text-[#B7C6F5]">{subtitle}</p>
              )}
            </div>

            <div className="flex shrink-0 items-center gap-2">
              {onQuickCamera && (
                <Button
                  size="sm"
                  variant="gold"
                  aria-label="Take another photo"
                  onClick={onQuickCamera}
                >
                  <Camera size={18} weight="bold" />
                </Button>
              )}
              <Button
                size="sm"
                variant="onNavyOutline"
                leftIcon={<CaretDown size={16} weight="bold" />}
                onClick={onCompactToToast}
              >
                Minimize
              </Button>
            </div>
          </div>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 space-y-3 overflow-y-auto p-4 sm:p-5">{children}</div>

        {/* Sticky Footer */}
        {footer && (
          <div className="border-t-2 border-[#C7D4F5] bg-white px-4 py-3 sm:px-5">
            {footer}
          </div>
        )}
      </div>
    </dialog>
  );
};
