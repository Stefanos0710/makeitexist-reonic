import React, { useState } from "react";
import {
  AlertTriangle,
  Camera,
  Check,
  ChevronDown,
  ChevronRight,
  Flag,
  MessageSquareWarning,
  ShieldAlert,
  X,
} from "lucide-react";
import type {
  CardId,
  InteractiveCard,
  ReviewState,
  RoofTileAnalysisResponse,
} from "../types";
import { OPTION_HINTS } from "./RoofSvgs";
import { Roof3DGraphic } from "./Roof3DScene";

interface RoofChecklistCardProps {
  analysis: RoofTileAnalysisResponse;
  selections: Partial<Record<CardId, string | null>>;
  itemReviewStates: Record<CardId, ReviewState>;
  photoPreviewUrl: string | null;
  onSelectOption: (cardId: CardId, option: string) => void;
  onConfirmAll: () => void;
  onDismissAsAi: () => void;
  onFlagRetake: (cardId: CardId) => void;
  onTriggerUpload: () => void;
}

const SECTION_LABELS: Record<CardId, string> = {
  tile_type: "Tile type",
  mossiness: "Mossiness",
  roof_condition: "Roof condition",
};

const STATE_PILL: Record<ReviewState, { label: string; cls: string }> = {
  confirmed_by_user: {
    label: "Confirmed by human",
    cls: "bg-emerald-100 text-emerald-800",
  },
  corrected_by_user: {
    label: "Corrected by human",
    cls: "bg-sky-100 text-sky-800",
  },
  ai_estimate: {
    label: "Autofilled by AI",
    cls: "bg-slate-100 text-slate-600",
  },
  needs_retake: {
    label: "Retake flagged",
    cls: "bg-rose-100 text-rose-700",
  },
  skipped_by_user: {
    label: "Missing",
    cls: "bg-slate-100 text-slate-500",
  },
  missing: {
    label: "Missing",
    cls: "bg-slate-100 text-slate-500",
  },
};

export const RoofChecklistCard: React.FC<RoofChecklistCardProps> = ({
  analysis,
  selections,
  itemReviewStates,
  photoPreviewUrl,
  onSelectOption,
  onConfirmAll,
  onDismissAsAi,
  onFlagRetake,
  onTriggerUpload,
}) => {
  // Details are collapsed by default to eliminate clutter;
  // automatically open ONLY for cards that are uncertain, conflicting, or missing.
  const [expandedDetails, setExpandedDetails] = useState<Record<CardId, boolean>>(() => {
    const init: Record<CardId, boolean> = {
      tile_type: false,
      mossiness: false,
      roof_condition: false,
    };
    for (const c of analysis.cards) {
      if (c.conflict || (!c.can_one_tap_confirm && !c.missing_reason)) {
        init[c.card_id] = true;
      }
    }
    return init;
  });

  const toggleDetails = (cardId: CardId) => {
    setExpandedDetails((prev) => ({ ...prev, [cardId]: !prev[cardId] }));
  };

  // Detect whether user modified any chip from the AI's pre-selection
  const hasAnySelection = analysis.cards.some((c) => Boolean(selections[c.card_id]));
  const hasAnyEdits = analysis.cards.some((c) => {
    const sel = selections[c.card_id];
    return Boolean(sel && sel !== c.ai_suggested_value);
  });
  const allConfirmedAlready = analysis.cards.every(
    (c) =>
      itemReviewStates[c.card_id] === "confirmed_by_user" ||
      itemReviewStates[c.card_id] === "corrected_by_user" ||
      (c.missing_reason && !selections[c.card_id])
  );

  return (
    <div className="animate-pop-in space-y-4">
      {/* CRITICAL Asbestos Banner (pops up only when triggered) */}
      {analysis.asbestos_alert.triggered && (
        <div className="flex items-start gap-3 rounded-2xl border-2 border-rose-500 bg-rose-600 p-3.5 text-white shadow-sm">
          <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0" />
          <div className="text-xs font-bold leading-relaxed">
            <p className="text-sm font-black">
              {analysis.asbestos_alert.title} ·{" "}
              {Math.round(analysis.asbestos_alert.confidence * 100)}%
            </p>
            <p className="mt-0.5 text-rose-50">{analysis.asbestos_alert.message}</p>
          </div>
        </div>
      )}

      {/* Gatekeeper Block Banner (pops up only on blurry/finger/non-roof photo) */}
      {analysis.gatekeeper_blocked && analysis.gatekeeper_message && (
        <div className="flex flex-col gap-2.5 rounded-2xl border-2 border-amber-300 bg-amber-50 p-3.5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-2.5 text-xs font-bold text-amber-950">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
            <div>
              <p className="text-sm font-black">Couldn&apos;t auto-fill from this photo</p>
              <p className="mt-0.5 text-amber-900/90">{analysis.gatekeeper_message}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onTriggerUpload}
            className="duo-btn inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl border-b-3 border-amber-600 bg-amber-500 px-3 py-1.5 text-xs font-black text-white"
          >
            <Camera className="h-3.5 w-3.5" />
            Retake
          </button>
        </div>
      )}

      {/* All 3 Visual Chip Sections on One Clean Page */}
      <div className="divide-y divide-slate-100">
        {analysis.cards.map((card: InteractiveCard) => {
          const selected = selections[card.card_id] ?? null;
          const reviewState = itemReviewStates[card.card_id] ?? card.review_state;
          const isEdited = Boolean(selected && card.ai_suggested_value && selected !== card.ai_suggested_value);
          const isUnsure = !card.can_one_tap_confirm && !card.missing_reason && !selected;
          const detailsOpen = expandedDetails[card.card_id];
          const pill = STATE_PILL[reviewState] ?? STATE_PILL.ai_estimate;

          const gridCols =
            card.options.length === 5
              ? "grid-cols-2 sm:grid-cols-5"
              : card.options.length === 4
              ? "grid-cols-2 sm:grid-cols-4"
              : "grid-cols-3";

          return (
            <section key={card.card_id} className="py-4 first:pt-1 last:pb-1">
              {/* Compact Row Header */}
              <div className="mb-2.5 flex items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-sm font-black text-slate-900">
                    {SECTION_LABELS[card.card_id]}
                  </h3>

                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-extrabold ${pill.cls}`}
                  >
                    {pill.label}
                  </span>

                  {isUnsure && (
                    <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-extrabold text-amber-900">
                      Uncertain — please pick
                    </span>
                  )}

                  {card.missing_reason && !selected && (
                    <span className="text-[11px] font-bold text-slate-400">
                      Needs photo
                    </span>
                  )}
                </div>

                {/* Subtle Expandable Details Toggle */}
                <button
                  type="button"
                  onClick={() => toggleDetails(card.card_id)}
                  className="inline-flex items-center gap-0.5 rounded-lg px-2 py-1 text-[11px] font-extrabold text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
                >
                  {detailsOpen ? (
                    <ChevronDown className="h-3.5 w-3.5" />
                  ) : (
                    <ChevronRight className="h-3.5 w-3.5" />
                  )}
                  Details
                </button>
              </div>

              {/* Inline Conflict Pop-up (ONLY if photo vs transcript disagree) */}
              {card.conflict && (
                <div className="mb-3 flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-bold text-amber-950">
                  <MessageSquareWarning className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                  <div>
                    <span>
                      Photo: <strong>{card.conflict.photo_value}</strong> vs.{" "}
                      {card.conflict.transcript_speaker || "Note"}:{" "}
                      <strong>{card.conflict.transcript_value}</strong>
                    </span>
                    {card.conflict.transcript_quote && (
                      <span className="ml-1 italic text-amber-900/80">
                        (&ldquo;{card.conflict.transcript_quote}&rdquo;)
                      </span>
                    )}
                  </div>
                </div>
              )}

              {/* Visual SVG Chip Grid (confidence cleanly inside the chip!) */}
              <div className={`grid gap-2 ${gridCols}`}>
                {card.options.map((option) => {
                  const isSelected = selected === option;
                  const isAiSuggested = card.ai_suggested_value === option;
                  const isTopCandidate =
                    !card.can_one_tap_confirm && card.top_candidates.includes(option);
                  const pct = Math.round(card.confidence * 100);

                  return (
                    <button
                      key={option}
                      type="button"
                      onClick={() => onSelectOption(card.card_id, option)}
                      className={`duo-card relative flex flex-col items-center rounded-2xl border-2 border-b-4 px-2 py-2.5 text-center ${
                        isSelected
                          ? isEdited
                            ? "border-[#1CB0F6] bg-sky-50/90"
                            : "border-[#58CC02] bg-emerald-50/70"
                          : isTopCandidate
                          ? "border-amber-300 bg-amber-50/40 hover:border-amber-400"
                          : "border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50/70"
                      }`}
                    >
                      {/* Clean inline confidence chip in top-right corner */}
                      {isAiSuggested && card.confidence > 0 && (
                        <span
                          className={`absolute right-1.5 top-1.5 rounded-full px-1.5 py-0.5 text-[10px] font-black leading-none ${
                            card.can_one_tap_confirm
                              ? "bg-[#58CC02] text-white"
                              : "bg-amber-400 text-amber-950"
                          }`}
                        >
                          {pct}%
                        </span>
                      )}

                      {!isAiSuggested && isTopCandidate && (
                        <span className="absolute right-1.5 top-1.5 rounded-full bg-amber-200 px-1.5 py-0.5 text-[10px] font-black leading-none text-amber-950">
                          ?
                        </span>
                      )}

                      {/* Selected check dot in top-left */}
                      {isSelected && (
                        <span
                          className={`absolute left-1.5 top-1.5 flex h-4 w-4 items-center justify-center rounded-full text-white ${
                            isEdited ? "bg-[#1CB0F6]" : "bg-[#58CC02]"
                          }`}
                        >
                          <Check className="h-2.5 w-2.5 stroke-[3.5]" />
                        </span>
                      )}

                      <Roof3DGraphic
                        cardId={card.card_id}
                        option={option}
                        selected={isSelected}
                        className="h-20 w-full"
                      />

                      <span className="mt-1.5 text-xs font-black leading-tight text-slate-900">
                        {option}
                      </span>

                      {card.card_id === "tile_type" && (
                        <span className="mt-0.5 text-[10px] font-bold leading-tight text-slate-400">
                          {OPTION_HINTS[option]}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>

              {/* Collapsible Details & Evidence Drawer (cleanly hidden unless toggled or flagged) */}
              {detailsOpen && (
                <div className="mt-2.5 flex flex-col gap-2 rounded-xl bg-slate-50 p-3 text-xs font-bold text-slate-600 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex items-start gap-2.5">
                    {photoPreviewUrl && card.card_id === "tile_type" && (
                      <img
                        src={photoPreviewUrl}
                        alt="Evidence"
                        className="h-10 w-14 shrink-0 rounded-lg border border-slate-200 object-cover"
                      />
                    )}
                    <div>
                      <p className="leading-relaxed text-slate-700">{card.reasoning}</p>
                      {card.visual_cues.length > 0 && (
                        <div className="mt-1.5 flex flex-wrap gap-1">
                          {card.visual_cues.map((cue, idx) => (
                            <span
                              key={idx}
                              className="rounded-md bg-white px-2 py-0.5 text-[10px] font-bold text-slate-500 ring-1 ring-slate-200"
                            >
                              {cue}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => onFlagRetake(card.card_id)}
                    className="inline-flex shrink-0 items-center gap-1 self-start rounded-lg border border-rose-200 bg-white px-2.5 py-1.5 text-[11px] font-extrabold text-rose-600 hover:bg-rose-50 sm:self-center"
                  >
                    <Flag className="h-3 w-3" />
                    Flag retake
                  </button>
                </div>
              )}
            </section>
          );
        })}
      </div>

      {/* Single Frictionless Action Bar: Confirm (Approve) vs. X (Keep as AI) */}
      <div className="flex items-center gap-2.5 border-t border-slate-100 pt-3">
        <button
          type="button"
          disabled={!hasAnySelection}
          onClick={onConfirmAll}
          className={`duo-btn flex flex-1 items-center justify-center gap-2 rounded-2xl border-b-4 px-5 py-3.5 text-sm font-black uppercase tracking-wide text-white disabled:cursor-not-allowed disabled:border-slate-200 disabled:bg-slate-200 disabled:text-slate-400 ${
            hasAnyEdits
              ? "border-[#1899D6] bg-[#1CB0F6] hover:brightness-105"
              : "border-[#46A302] bg-[#58CC02] hover:brightness-105"
          }`}
        >
          <Check className="h-5 w-5 stroke-[3]" />
          {allConfirmedAlready && !hasAnyEdits
            ? "Confirmed"
            : hasAnyEdits
            ? "Confirm Changes"
            : "Confirm"}
        </button>

        <button
          type="button"
          onClick={onDismissAsAi}
          title="Close — stays autofilled by AI (not human-confirmed)"
          className="duo-btn flex items-center justify-center gap-1.5 rounded-2xl border-2 border-b-4 border-slate-200 bg-white px-4 py-3.5 text-xs font-black text-slate-600 hover:bg-slate-50"
        >
          <X className="h-4 w-4" />
          <span className="hidden sm:inline">Keep AI</span>
        </button>
      </div>
    </div>
  );
};
