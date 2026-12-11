import React, { useState } from "react";
import {
  Check,
  PencilSimple,
  CaretDown,
  Camera,
  Microphone,
  MapPin,
} from "@phosphor-icons/react";
import { Button } from "./Button";
import { IconBadge } from "./IconBadge";
import { ConfidenceChip, StatusBadge, type ReviewStatus } from "./StatusBadge";

export interface ConflictChoice {
  sourceLabel: string;
  sourceType: "photo" | "transcript" | "maps";
  value: string;
}

export interface ChecklistRowProps {
  icon: React.ReactNode;
  label: string;
  value?: string;
  status: ReviewStatus;
  confidence?: number;
  evidenceSummary?: string;
  editableValue?: boolean;
  conflictChoices?: [ConflictChoice, ConflictChoice];
  onConfirm?: () => void;
  onChangeValue?: (nextValue: string) => void;
  onResolveConflict?: (chosenValue: string) => void;
  className?: string;
}

function sourceIcon(type: ConflictChoice["sourceType"]) {
  if (type === "photo") return <Camera size={15} weight="bold" />;
  if (type === "transcript") return <Microphone size={15} weight="bold" />;
  return <MapPin size={15} weight="bold" />;
}

/**
 * Canonical checklist item row shared across all domains (Roof, Electrical, Maps, Voice).
 * Keeps evidence & extra reasoning collapsed in a clean expandable Details drawer.
 */
export const ChecklistRow: React.FC<ChecklistRowProps> = ({
  icon,
  label,
  value,
  status,
  confidence,
  evidenceSummary,
  editableValue = false,
  conflictChoices,
  onConfirm,
  onChangeValue,
  onResolveConflict,
  className = "",
}) => {
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value ?? "");

  const rowBg =
    status === "conflict"
      ? "bg-[#FFF5F5] border-[#F8B4B4]"
      : status === "human_confirmed"
      ? "bg-[#F6FDF9] border-[#B6E8C9]"
      : status === "ai_preliminary" || status === "needs_review"
      ? "bg-[#FFFDF5] border-[#F3C85C]"
      : "bg-[#F8FAFF] border-[#D4DDF5]";

  return (
    <div className={`rounded-2xl border-2 p-3.5 transition ${rowBg} ${className}`}>
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3">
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

          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs font-extrabold tracking-wide text-[#586A9C] uppercase">
                {label}
              </span>
              <StatusBadge status={status} compact />
              {typeof confidence === "number" && <ConfidenceChip confidence={confidence} />}
            </div>

            {editing ? (
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <input
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  className="h-10 min-w-[160px] flex-1 rounded-xl border-2 border-[#071B71] bg-white px-3 text-sm font-extrabold text-[#071B71] outline-none"
                />
                <Button
                  size="sm"
                  variant="success"
                  leftIcon={<Check size={15} weight="bold" />}
                  onClick={() => {
                    onChangeValue?.(draft);
                    setEditing(false);
                  }}
                >
                  Save
                </Button>
              </div>
            ) : (
              <p className="mt-1 text-base font-extrabold text-[#071B71]">
                {value || <span className="text-[#7A8AB8]">Not captured yet</span>}
              </p>
            )}
          </div>
        </div>

        {/* One-tap actions */}
        {!editing && status !== "conflict" && (
          <div className="flex shrink-0 items-center gap-1.5">
            {(status === "ai_preliminary" || status === "needs_review") && onConfirm && (
              <Button
                size="sm"
                variant="success"
                leftIcon={<Check size={16} weight="bold" />}
                onClick={onConfirm}
              >
                Confirm
              </Button>
            )}
            {editableValue && (
              <Button
                size="sm"
                variant="outline"
                aria-label={`Edit ${label}`}
                onClick={() => {
                  setDraft(value ?? "");
                  setEditing(true);
                }}
              >
                <PencilSimple size={16} weight="bold" />
              </Button>
            )}
          </div>
        )}
      </div>

      {/* Inline conflict resolution (only when status === "conflict") */}
      {status === "conflict" && conflictChoices && (
        <div className="mt-3 rounded-xl border-2 border-[#F8B4B4] bg-white p-2.5">
          <p className="mb-2 text-xs font-extrabold text-[#991B1B]">
            Sources disagree — tap the correct value:
          </p>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {conflictChoices.map((choice) => (
              <Button
                key={choice.sourceLabel}
                size="sm"
                variant="outline"
                fullWidth
                leftIcon={sourceIcon(choice.sourceType)}
                onClick={() => onResolveConflict?.(choice.value)}
                className="justify-start text-left"
              >
                <span className="truncate">
                  {choice.sourceLabel}: <strong>{choice.value}</strong>
                </span>
              </Button>
            ))}
          </div>
        </div>
      )}

      {/* Clean expandable evidence details (hidden by default to prevent clutter) */}
      {evidenceSummary && (
        <div className="mt-2.5">
          <button
            type="button"
            onClick={() => setDetailsOpen((o) => !o)}
            className="inline-flex cursor-pointer items-center gap-1 text-xs font-extrabold text-[#13288A] hover:underline"
          >
            <span>Details & evidence</span>
            <CaretDown
              size={14}
              weight="bold"
              className={`transition-transform ${detailsOpen ? "rotate-180" : ""}`}
            />
          </button>
          {detailsOpen && (
            <p className="mt-1.5 rounded-xl border-2 border-[#DCE5FF] bg-white px-3 py-2 text-xs leading-relaxed font-semibold text-[#394B82]">
              {evidenceSummary}
            </p>
          )}
        </div>
      )}
    </div>
  );
};
