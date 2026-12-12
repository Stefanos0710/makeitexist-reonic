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

  const shellBg =
    status === "conflict"
      ? "bg-[#FFF5F5] border-[#F8B4B4]"
      : status === "human_confirmed"
      ? "bg-[#F6FDF9] border-[#B6E8C9]"
      : status === "ai_preliminary" || status === "needs_review"
      ? "bg-[#FFFDF5] border-[#F3C85C]"
      : "bg-[#F8FAFF] border-[#D4DDF5]";

  const gridCols =
    options.length === 3
      ? "grid-cols-3"
      : options.length === 4
      ? "grid-cols-2 sm:grid-cols-4"
      : "grid-cols-2 sm:grid-cols-5";

  return (
    <div className={`min-w-0 rounded-2xl border-2 p-2.5 transition sm:p-3 ${shellBg}`}>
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
                : "softBlue"
            }
          >
            {icon}
          </IconBadge>
          <span className="min-w-0 [overflow-wrap:anywhere] text-sm leading-snug font-extrabold tracking-tight text-[#071B71]">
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
              leftIcon={<Check size={14} weight="bold" />}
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
              <X size={14} weight="bold" />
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
                className="reonic-tactile flex min-w-0 cursor-pointer flex-col items-center justify-between gap-1 rounded-xl border-2 border-[#F8B4B4] border-b-[4px] bg-white p-1.5 text-center hover:border-[#071B71] active:border-b-2"
              >
                <span className="inline-flex max-w-full items-center gap-1 rounded-xl bg-[#FEE8E8] px-1.5 py-0.5 [overflow-wrap:anywhere] text-[10px] font-extrabold text-[#B91C1C]">
                  {choice.sourceType === "photo" ? (
                    <Camera size={13} weight="bold" className="shrink-0" />
                  ) : (
                    <Microphone size={13} weight="bold" className="shrink-0" />
                  )}
                  <span className="min-w-0">{choice.sourceLabel}</span>
                </span>
                <span className="max-w-full [overflow-wrap:anywhere] text-xs font-extrabold text-[#071B71]">{choice.value}</span>
              </button>
              {idx === 0 && (
                <div className="flex items-center justify-center">
                  <span className="inline-flex size-5 items-center justify-center rounded-full bg-[#DC2626] text-[9px] font-extrabold text-white">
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
            ? "border-[#16A34A] border-b-[4px] bg-[#E7F9EE]"
            : isAiPick
            ? "border-[#D4920E] border-b-[4px] bg-[#FFF6DC]"
            : "border-[#C7D4F5] border-b-[4px] bg-white hover:border-[#071B71]";

          return (
            <button
              key={opt}
              type="button"
              onClick={() => onSelect(opt)}
              aria-pressed={isSelected}
              className={`reonic-tactile relative flex min-w-0 cursor-pointer flex-col items-center overflow-hidden rounded-xl border-2 p-1.5 text-center active:border-b-2 ${tileBorder}`}
            >
              {isConfirmed ? (
                <span className="absolute top-2 right-2 z-10 inline-flex h-6 w-6 items-center justify-center rounded-full bg-[#16A34A] text-white shadow-xs">
                  <CheckCircle size={15} weight="bold" />
                </span>
              ) : isAiPick ? (
                <span className="absolute top-2 right-2 z-10 inline-flex items-center gap-0.5 rounded-full bg-[#FFC043] px-1.5 py-0.5 text-[10px] font-extrabold text-[#071B71] shadow-xs">
                  <Sparkle size={11} weight="bold" />
                  AI
                </span>
              ) : null}

              <Roof3DGraphic
                cardId={cardId}
                option={opt}
                selected={isSelected}
                className="h-14 w-full sm:h-20"
              />

              <span className="mt-1 max-w-full [overflow-wrap:anywhere] text-xs leading-tight font-extrabold text-[#071B71]">
                {opt}
              </span>
              {OPTION_HINTS[opt] && (
                <span className="mt-0.5 max-w-full [overflow-wrap:anywhere] text-[10px] leading-tight font-semibold text-[#586A9C]">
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
            className="inline-flex min-h-10 cursor-pointer items-center gap-1 text-xs font-extrabold text-[#13288A] hover:underline"
          >
            <span>Evidence</span>
            <CaretDown
              size={13}
              weight="bold"
              className={`transition-transform ${detailsOpen ? "rotate-180" : ""}`}
            />
          </button>
          {detailsOpen && (
            <p className="rounded-xl border-2 border-[#DCE5FF] bg-white px-3 py-2 [overflow-wrap:anywhere] text-xs leading-relaxed font-semibold text-[#394B82]">
              {evidenceSummary}
            </p>
          )}
        </div>
      )}
    </div>
  );
};
