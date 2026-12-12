import React, { useState } from "react";
import {
  Check,
  PencilSimple,
  CaretDown,
  Camera,
  Microphone,
  MapPin,
  CalendarBlank,
  ListBullets,
  X,
} from "@phosphor-icons/react";
import { Button } from "./Button";
import { IconBadge } from "./IconBadge";
import { ConfidenceChip, StatusBadge, type ReviewStatus } from "./StatusBadge";

export type FieldInputKind = "text" | "date" | "select" | "image";

export interface ConflictChoice {
  sourceLabel: string;
  sourceType: "photo" | "transcript" | "maps";
  value: string;
}

export interface ChecklistRowProps {
  icon: React.ReactNode;
  label: string;
  value?: string;
  placeholder?: string;
  /** Low-confidence AI/Maps suggestion shown as a 1-tap pill when value is still unconfirmed */
  suggestion?: string;
  status: ReviewStatus;
  confidence?: number;
  evidenceSummary?: string;
  /** Controls the direct-tap input box affordance & editor UI */
  inputKind?: FieldInputKind;
  /** Quick-tap options for select or date presets */
  options?: string[];
  version?: string;
  dateMax?: string;
  selectedValues?: string[];
  editableValue?: boolean;
  conflictChoices?: [ConflictChoice, ConflictChoice];
  onConfirm?: () => void;
  onDismiss?: () => void;
  onSnapPhoto?: () => void;
  onChangeValue?: (nextValue: string, version?: string) => void | boolean | Promise<boolean>;
  onChangeSelection?: (nextValues: string[], version?: string) => boolean | Promise<boolean>;
  onResolveConflict?: (chosenValue: string) => void;
  className?: string;
}

function sourceIcon(type: ConflictChoice["sourceType"]) {
  if (type === "photo") return <Camera size={16} weight="bold" />;
  if (type === "transcript") return <Microphone size={16} weight="bold" />;
  return <MapPin size={16} weight="bold" />;
}

function inputAffordanceIcon(kind: FieldInputKind) {
  if (kind === "date") return <CalendarBlank size={18} weight="bold" />;
  if (kind === "select") return <ListBullets size={18} weight="bold" />;
  return <PencilSimple size={16} weight="bold" />;
}

/**
 * Canonical checklist item row with crystal-clear 2-part visual anatomy:
 * 1. TOP BAR: Icon + Explicit Field Name + Status/Confidence badge.
 * 2. BOTTOM INPUT BOX: Directly tappable filled-value well (tap anywhere to edit/select/pick date),
 *    or side-by-side visual VS cards for conflicts (zero paragraphs needed!).
 */
export const ChecklistRow: React.FC<ChecklistRowProps> = ({
  icon,
  label,
  value,
  placeholder,
  suggestion,
  status,
  confidence,
  evidenceSummary,
  inputKind = "text",
  options,
  version,
  dateMax,
  selectedValues,
  editableValue = true,
  conflictChoices,
  onConfirm,
  onDismiss,
  onSnapPhoto,
  onChangeValue,
  onChangeSelection,
  onResolveConflict,
  className = "",
}) => {
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value ?? "");
  const [basis, setBasis] = useState(version);
  const [saving, setSaving] = useState(false);
  const [selection, setSelection] = useState<string[]>(selectedValues ?? []);

  const canDirectEdit =
    inputKind !== "image" && editableValue && Boolean(onChangeValue || onChangeSelection);

  const rowBg =
    status === "conflict"
      ? "bg-[#FFF5F5] border-[#F8B4B4]"
      : status === "human_confirmed"
      ? "bg-[#F6FDF9] border-[#B6E8C9]"
      : status === "transcript_preliminary"
      ? "bg-[#EFF6FF] border-[#93C5FD]"
      : status === "ai_preliminary" || status === "needs_review"
      ? "bg-[#FFFDF5] border-[#F3C85C]"
      : "bg-[#F8FAFF] border-[#D4DDF5]";

  const defaultPlaceholder =
    placeholder ??
    (inputKind === "image"
      ? "No photo attached yet"
      : inputKind === "date"
      ? "Tap to pick date or quarter…"
      : inputKind === "select"
      ? "Tap to choose option…"
      : "Tap to enter value…");

  const startEdit = () => {
    if (!canDirectEdit) return;
    setDraft(value ?? "");
    setSelection(selectedValues ?? []);
    setBasis(version);
    setEditing(true);
  };

  const commitDraft = async (nextVal: string) => {
    if (saving || (inputKind === "date" && dateMax && nextVal > dateMax)) return;
    setSaving(true);
    try {
      if (await onChangeValue?.(nextVal, basis) !== false) setEditing(false);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className={`@container min-w-0 rounded-2xl border-2 p-2.5 transition sm:p-3 ${rowBg} ${className}`}>
      {/* PART 1: EXPLICIT FIELD HEADER (What is this field?) */}
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <div className="flex min-w-0 max-w-full flex-auto items-center gap-2 @min-[400px]:basis-[12rem]">
          <IconBadge
            size="sm"
            tone={
              status === "human_confirmed"
                ? "confirmed"
                : status === "conflict" || status === "outdated"
                ? "danger"
                : status === "transcript_preliminary"
                ? "softBlue"
                : status === "ai_preliminary" || status === "needs_review"
                ? "gold"
                : "softBlue"
            }
          >
            {icon}
          </IconBadge>
          <span className="min-w-0 text-[13px] leading-snug font-extrabold wrap-anywhere text-[#071B71] sm:text-sm">
            {label}
          </span>
        </div>

        <div className="flex max-w-full flex-wrap items-center gap-1">
          <StatusBadge status={status} compact />
          {typeof confidence === "number" && <ConfidenceChip confidence={confidence} />}
          {onDismiss && (status === "ai_preliminary" || status === "transcript_preliminary") && (
            <Button
              size="sm"
              variant="ghost"
              type="button"
              onClick={onDismiss}
              title="Discard estimate"
              aria-label={`Discard estimate for ${label}`}
              className="min-w-10"
            >
              <X size={14} weight="bold" />
            </Button>
          )}
        </div>
      </div>

      {/* PART 2: EXPLICIT VALUE / INTERACTION WELL (What is filled — tap directly!) */}
      <div className="mt-2">
        {status === "conflict" && conflictChoices && !editing ? (
          /* Visual Side-by-Side VS Picker + Custom Fallback */
          <div className="space-y-2">
            <p className="text-[11px] font-extrabold tracking-wide text-[#B91C1C] uppercase">
              Sources disagree — tap the correct value
            </p>
            <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-stretch gap-1 sm:gap-2">
              {conflictChoices.map((choice, idx) => (
                <React.Fragment key={choice.sourceLabel}>
                  <button
                    type="button"
                    onClick={() => onResolveConflict?.(choice.value)}
                    className="reonic-tactile flex min-w-0 cursor-pointer flex-col items-center justify-between gap-1.5 rounded-xl border-2 border-[#F8B4B4] border-b-[4px] bg-white px-1.5 py-2 text-center hover:border-[#071B71] hover:bg-[#F2F5FC] active:border-b-2 sm:p-2.5"
                  >
                    <span className="flex max-w-full flex-wrap items-center justify-center gap-1 rounded-xl bg-[#FEE8E8] px-1.5 py-1 text-[10px] leading-tight font-extrabold text-[#B91C1C]">
                      {sourceIcon(choice.sourceType)}
                      <span className="min-w-0 wrap-anywhere">{choice.sourceLabel}</span>
                    </span>
                    <span className="max-w-full text-xs leading-snug font-extrabold wrap-anywhere whitespace-pre-line text-[#071B71] sm:text-sm">
                      {choice.value}
                    </span>
                    <span className="text-[10px] font-extrabold tracking-wide text-[#13288A] uppercase">
                      Tap to pick
                    </span>
                  </button>
                  {idx === 0 && (
                    <div className="flex items-center justify-center">
                      <span className="inline-flex size-5 items-center justify-center rounded-full bg-[#DC2626] text-[9px] font-extrabold text-white sm:size-7 sm:text-[10px]">
                        VS
                      </span>
                    </div>
                  )}
                </React.Fragment>
              ))}
            </div>
            {canDirectEdit && (
              <Button size="sm" variant="outline" onClick={startEdit}>Enter a different answer</Button>
            )}
          </div>
        ) : editing ? (
          /* Active Direct-Tap Editor */
          <div
            className="min-w-0 space-y-2 rounded-xl border-2 border-[#071B71] bg-white p-2 shadow-xs"
            onKeyDown={(event) => {
              if (event.key === "Escape") {
                event.preventDefault();
                event.stopPropagation();
                setEditing(false);
              }
            }}
          >
            {basis !== version && (
              <div role="status" className="space-y-1 text-xs">
                <p className="wrap-anywhere">Current answer changed to <strong>{value || "unfilled"}</strong>.</p>
                <Button size="sm" variant="outline" onClick={() => setBasis(version)}>Keep my draft</Button>
              </div>
            )}
            {/* Quick-pick option pills (for select or date quarters) */}
            {options && options.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {options.map((opt) => (
                  <button
                    key={opt}
                    type="button"
                    disabled={saving || basis !== version}
                    aria-pressed={onChangeSelection ? selection.includes(opt) : undefined}
                    onClick={() => onChangeSelection
                      ? setSelection((selected) => selected.includes(opt)
                        ? selected.filter((value) => value !== opt) : [...selected, opt])
                      : void commitDraft(opt)}
                    className={`reonic-tactile min-h-10 max-w-full cursor-pointer rounded-xl border-2 border-b-[3px] px-2.5 py-1.5 text-xs leading-tight font-extrabold wrap-anywhere active:border-b-2 ${
                      (onChangeSelection ? selection.includes(opt) : value === opt)
                        ? "border-[#16A34A] bg-[#E7F9EE] text-[#117A37]"
                        : "border-[#C7D4F5] bg-[#F2F5FC] text-[#071B71] hover:bg-[#E6ECFF]"
                    }`}
                  >
                    {opt}
                  </button>
                ))}
              </div>
            )}

            {/* Native date picker or auto-expanding multiline textarea */}
            {inputKind !== "select" && inputKind !== "image" && (
              <div className="space-y-2">
                {inputKind === "date" ? (
                  <div className="flex flex-wrap items-center justify-end gap-2">
                    <input
                      autoFocus
                      type="date"
                      aria-label={label}
                      max={dateMax}
                      value={draft}
                      onChange={(e) => setDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && draft.trim()) commitDraft(draft.trim());
                      }}
                      placeholder={defaultPlaceholder}
                      className="h-11 w-full min-w-0 flex-[1_1_100%] rounded-xl border-2 border-[#C7D4F5] bg-[#F8FAFF] px-2.5 text-base font-extrabold text-[#071B71] outline-none focus:border-[#071B71] @min-[400px]:basis-[10rem]"
                    />
                    <Button
                      size="sm"
                      variant="success"
                      leftIcon={<Check size={16} weight="bold" />}
                      onClick={() => draft.trim() && commitDraft(draft.trim())}
                      disabled={saving || basis !== version || !draft.trim() || Boolean(dateMax && draft > dateMax)}
                    >
                      Save
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      aria-label="Cancel editing"
                      onClick={() => setEditing(false)}
                    >
                      <X size={16} weight="bold" />
                    </Button>
                  </div>
                ) : (
                  <>
                    <textarea
                      autoFocus
                      aria-label={label}
                      rows={Math.min(
                        10,
                        Math.max(
                          2,
                          draft.split("\n").reduce(
                            (acc, line) => acc + Math.max(1, Math.ceil((line.length + 1) / 48)),
                            0
                          )
                        )
                      )}
                      value={draft}
                      onChange={(e) => setDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if ((e.metaKey || e.ctrlKey) && e.key === "Enter" && draft.trim()) {
                          commitDraft(draft.trim());
                        }
                      }}
                      placeholder={defaultPlaceholder}
                      className="w-full min-w-0 resize-y rounded-xl border-2 border-[#C7D4F5] bg-[#F8FAFF] p-2.5 text-base leading-snug font-semibold text-[#071B71] outline-none focus:border-[#071B71]"
                    />
                    <div className="flex items-center justify-end gap-2">
                      <Button
                        size="sm"
                        variant="outline"
                        aria-label="Cancel editing"
                        onClick={() => setEditing(false)}
                      >
                        Cancel
                      </Button>
                      <Button
                        size="sm"
                        variant="success"
                        leftIcon={<Check size={16} weight="bold" />}
                        onClick={() => draft.trim() && commitDraft(draft.trim())}
                        disabled={saving || basis !== version || !draft.trim()}
                      >
                        Save
                      </Button>
                    </div>
                  </>
                )}
              </div>
            )}

            {inputKind === "select" && (
              <div className="flex flex-wrap justify-end gap-2">
                <Button size="sm" variant="ghost" onClick={() => setEditing(false)}>
                  Cancel
                </Button>
                {onChangeSelection && (
                  <Button size="sm" variant="success" disabled={saving || basis !== version || !selection.length}
                    onClick={async () => {
                      setSaving(true);
                      try {
                        if (await onChangeSelection(selection, basis)) setEditing(false);
                      } finally {
                        setSaving(false);
                      }
                    }}>Save selection</Button>
                )}
              </div>
            )}
          </div>
        ) : (
          /* Directly Tappable Value Box + Optional One-Tap Confirm / Snap Button */
          <div className="flex min-w-0 flex-wrap items-start justify-end gap-1.5">
            <button
              type="button"
              disabled={!canDirectEdit}
              onClick={startEdit}
              className={`group flex min-h-11 min-w-0 flex-[1_1_12rem] items-center justify-between gap-2 rounded-xl border-2 px-2 py-1.5 text-left transition @min-[400px]:basis-[10rem] ${
                canDirectEdit
                  ? "cursor-pointer border-[#C7D4F5] bg-white hover:border-[#071B71] hover:bg-[#F7F9FF]"
                  : "cursor-default border-[#DCE5FF] bg-white/80"
              }`}
            >
              <span className="flex min-w-0 flex-1 items-center gap-1.5">
                {inputKind === "date" && (
                  <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#E6ECFF] text-[#071B71]">
                    <CalendarBlank size={16} weight="bold" />
                  </span>
                )}
                {inputKind === "image" && (
                  <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#E6ECFF] text-[#071B71]">
                    <Camera size={16} weight="bold" />
                  </span>
                )}
                <span
                  className={`min-w-0 text-[13px] leading-snug wrap-anywhere whitespace-pre-line sm:text-sm ${
                    value ? "font-extrabold text-[#071B71]" : "font-semibold text-[#586A9C]"
                  }`}
                >
                  {value || defaultPlaceholder}
                </span>
              </span>

              {canDirectEdit && (
                <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#F2F5FC] text-[#394B82] group-hover:bg-[#071B71] group-hover:text-white">
                  {inputKind === "select" ? (
                    <CaretDown size={15} weight="bold" />
                  ) : (
                    inputAffordanceIcon(inputKind)
                  )}
                </span>
              )}
            </button>

            {inputKind === "image" && onSnapPhoto && (
              <Button
                size="sm"
                variant="gold"
                leftIcon={<Camera size={16} weight="bold" />}
                onClick={onSnapPhoto}
                className="min-h-11"
              >
                {value ? "Add Photo" : "Take Photo"}
              </Button>
            )}

            {(status === "ai_preliminary" ||
              status === "transcript_preliminary") &&
              onConfirm && (
              <Button
                size="sm"
                variant="success"
                leftIcon={<Check size={16} weight="bold" />}
                onClick={onConfirm}
                className="min-h-11"
              >
                Confirm
              </Button>
            )}
          </div>
        )}

        {/* Low-confidence AI / Maps 1-tap suggestion chip when value is empty */}
        {!editing && !value && suggestion && onChangeValue && status !== "conflict" && (
          <button
            type="button"
            onClick={() => onChangeValue(suggestion)}
            className="reonic-tactile mt-2 inline-flex min-h-10 max-w-full cursor-pointer flex-wrap items-center gap-1.5 rounded-xl border-2 border-[#D4920E] border-b-[3px] bg-[#FFF6DC] px-2.5 py-1 text-left text-xs font-extrabold text-[#071B71] hover:bg-[#FFEBB3] active:border-b-2"
          >
            <span className="shrink-0 rounded-md bg-[#FFC043] px-1.5 py-0.5 text-[10px]">
              Use AI guess
            </span>
            <span className="min-w-0 wrap-anywhere">{suggestion}</span>
          </button>
        )}
      </div>

      {/* Collapsible Evidence Details (hidden by default) */}
      {evidenceSummary && (
        <div className="mt-0.5">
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
            <p className="rounded-xl border-2 border-[#DCE5FF] bg-white px-2.5 py-2 text-xs leading-snug font-semibold wrap-anywhere whitespace-pre-line text-[#394B82]">
              {evidenceSummary}
            </p>
          )}
        </div>
      )}
    </div>
  );
};
