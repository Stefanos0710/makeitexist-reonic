import React, { useState } from "react";
import {
  Check,
  CheckCircle,
  Sparkle,
  CaretDown,
  Camera,
  Microphone,
  X,
} from "@phosphor-icons/react";
import {
  Button,
  ConfidenceChip,
  IconBadge,
  StatusBadge,
  type ConflictChoice,
  type ReviewStatus,
} from "../../design-system";
import { Roof3DGraphic } from "./Roof3DScene";
import { OPTION_HINTS } from "./RoofSvgs";
import type { CardId } from "./roofTypes";

interface Roof3DFieldCardProps {
  cardId: CardId;
  icon: React.ReactNode;
  label: string;
  options: string[];
  value?: string;
  status: ReviewStatus;
  confidence?: number;
  evidenceSummary?: string;
  conflictChoices?: [ConflictChoice, ConflictChoice];
  onSelect: (option: string) => void;
  onConfirm: () => void;
  onDismiss?: () => void;
  onResolveConflict?: (chosen: string) => void;
}

/**
 * Interactive Rotating 3D Roof Swatch Field Card styled with the Reonic Design System.
 * Used both inside Section 03 (Root Checklist) and inside the expandable Roof ReviewSheet!
 */
export const Roof3DFieldCard: React.FC<Roof3DFieldCardProps> = ({
  cardId,
  icon,
  label,
  options,
  value,
  status,
  confidence,
  evidenceSummary,
  conflictChoices,
  onSelect,
  onConfirm,
  onDismiss,
  onResolveConflict,
}) => {
  const [detailsOpen, setDetailsOpen] = useState(false);

  const shellBorder = status === "conflict" ? "border-red-line" : "border-line";

  const gridCols =
    options.length === 3
      ? "grid-cols-3"
      : options.length === 4
      ? "grid-cols-2 sm:grid-cols-4"
      : "grid-cols-2 sm:grid-cols-5";

  return (
    <div className={`min-w-0 rounded-2xl border bg-paper p-3 sm:p-3.5 ${shellBorder}`}>
      {/* Explicit Field Header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <IconBadge
            size="sm"
            tone={
              status === "human_confirmed"
                ? "confirmed"
                : status === "conflict"
                ? "danger"
                : status === "ai_preliminary" || status === "needs_review"
                ? "gold"
                : "neutral"
            }
          >
            {icon}
          </IconBadge>
          <span className="min-w-0 [overflow-wrap:anywhere] text-sm leading-snug font-semibold tracking-tight text-ink">
            {label}
          </span>
        </div>

        <div className="flex min-w-0 flex-wrap items-center gap-1">
          {typeof confidence === "number" && <ConfidenceChip confidence={confidence} />}
          <StatusBadge status={status} compact />
          {status === "ai_preliminary" && value && (
            <Button
              size="sm"
              variant="success"
              leftIcon={<Check size={14} weight="regular" />}
              onClick={onConfirm}
              className="px-2! text-xs!"
            >
              Confirm
            </Button>
          )}
          {onDismiss && status === "ai_preliminary" && (
            <Button
              variant="outline"
              size="sm"
              onClick={onDismiss}
              title="Discard estimate"
              aria-label={`Discard estimate for ${label}`}
              className="w-10 px-0!"
            >
              <X size={14} weight="regular" />
            </Button>
          )}
        </div>
      </div>

      {/* Visual VS Conflict Picker if Photo & Transcript disagree */}
      {status === "conflict" && conflictChoices && (
        <div className="mt-2 grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-stretch gap-1.5 sm:gap-2">
          {conflictChoices.map((choice, idx) => (
            <React.Fragment key={choice.sourceLabel}>
              <button
                type="button"
                onClick={() => onResolveConflict?.(choice.value)}
                className="reonic-interactive flex min-w-0 cursor-pointer flex-col items-center justify-between gap-1 rounded-xl border border-red-line bg-white p-1.5 text-center hover:border-action "
              >
                <span className="inline-flex max-w-full items-center gap-1 rounded-xl bg-red-soft px-1.5 py-0.5 [overflow-wrap:anywhere] text-[10px] font-semibold text-red-deep">
                  {choice.sourceType === "photo" ? (
                    <Camera size={13} weight="regular" className="shrink-0" />
                  ) : (
                    <Microphone size={13} weight="regular" className="shrink-0" />
                  )}
                  <span className="min-w-0">{choice.sourceLabel}</span>
                </span>
                <span className="max-w-full [overflow-wrap:anywhere] text-xs font-semibold text-ink">{choice.value}</span>
              </button>
              {idx === 0 && (
                <div className="flex items-center justify-center">
                  <span className="inline-flex size-5 items-center justify-center rounded-full bg-red text-[9px] font-semibold text-white">
                    VS
                  </span>
                </div>
              )}
            </React.Fragment>
          ))}
        </div>
      )}

      {/* Rotating 3D Visual Swatch Grid */}
      <div className={`mt-2 grid gap-1.5 sm:gap-2 ${gridCols}`}>
        {options.map((opt) => {
          const isSelected = value === opt;
          const isConfirmed = isSelected && status === "human_confirmed";
          const isAiPick =
            isSelected && (status === "ai_preliminary" || status === "needs_review");

          const tileBorder = isConfirmed
            ? "border-green bg-green-soft"
            : isAiPick
            ? "border-amber-line bg-amber-soft"
            : "border-line bg-white hover:border-action";

          return (
            <button
              key={opt}
              type="button"
              onClick={() => onSelect(opt)}
              aria-pressed={isSelected}
              className={`reonic-interactive relative flex min-w-0 cursor-pointer flex-col items-center overflow-hidden rounded-xl border p-1.5 text-center ${tileBorder}`}
            >
              {isConfirmed ? (
                <span className="absolute top-2 right-2 z-10 inline-flex h-6 w-6 items-center justify-center rounded-full bg-green text-white shadow-xs">
                  <CheckCircle size={15} weight="regular" />
                </span>
              ) : isAiPick ? (
                <span className="absolute top-2 right-2 z-10 inline-flex items-center gap-0.5 rounded-full bg-amber-soft px-1.5 py-0.5 text-[10px] font-semibold text-amber">
                  <Sparkle size={11} weight="regular" />
                  AI
                </span>
              ) : null}

              <Roof3DGraphic
                cardId={cardId}
                option={opt}
                selected={isSelected}
                className="h-14 w-full sm:h-20"
              />

              <span className="mt-1 max-w-full [overflow-wrap:anywhere] text-xs leading-tight font-semibold text-ink">
                {opt}
              </span>
              {OPTION_HINTS[opt] && (
                <span className="mt-0.5 max-w-full [overflow-wrap:anywhere] text-[10px] leading-tight font-semibold text-muted">
                  {OPTION_HINTS[opt]}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Collapsible Evidence Details */}
      {evidenceSummary && (
        <div className="mt-2">
          <button
            type="button"
            onClick={() => setDetailsOpen((o) => !o)}
            aria-expanded={detailsOpen}
            className="inline-flex min-h-10 cursor-pointer items-center gap-1 text-xs font-semibold text-link hover:underline"
          >
            <span>Evidence</span>
            <CaretDown
              size={13}
              weight="regular"
              className={`transition-transform ${detailsOpen ? "rotate-180" : ""}`}
            />
          </button>
          {detailsOpen && (
            <p className="rounded-xl border border-line bg-white px-3 py-2 [overflow-wrap:anywhere] text-xs leading-relaxed font-semibold text-subtle">
              {evidenceSummary}
            </p>
          )}
        </div>
      )}
    </div>
  );
};
