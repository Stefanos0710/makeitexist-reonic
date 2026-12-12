import React, { useId, useState } from "react";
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
  compact?: boolean;
  statusLabel?: string;
  compactDetails?: React.ReactNode;
}

function sourceIcon(type: ConflictChoice["sourceType"]) {
  if (type === "photo") return <Camera size={16} weight="regular" />;
  if (type === "transcript") return <Microphone size={16} weight="regular" />;
  return <MapPin size={16} weight="regular" />;
}

function inputAffordanceIcon(kind: FieldInputKind) {
  if (kind === "date") return <CalendarBlank size={18} weight="regular" />;
  if (kind === "select") return <ListBullets size={18} weight="regular" />;
  return <PencilSimple size={16} weight="regular" />;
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
  compact = false,
  statusLabel,
  compactDetails,
}) => {
  const [detailsOpen, setDetailsOpen] = useState(false);
  const detailId = useId();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value ?? "");
  const [basis, setBasis] = useState(version);
  const [saving, setSaving] = useState(false);
  const [selection, setSelection] = useState<string[]>(selectedValues ?? []);

  const canDirectEdit =
    inputKind !== "image" && editableValue && Boolean(onChangeValue || onChangeSelection);

  const rowBorder = status === "conflict" ? "border-red-line" : "border-line";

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

  const hasDetails = Boolean(compactDetails || evidenceSummary || suggestion || (value && value.length > 38));
  const compactDetailPanel = compact && hasDetails && detailsOpen && (
    <div id={detailId} className="space-y-1 border-t border-line px-2.5 py-1.5">
      {value && value.length > 38 && <p className="text-sm break-words whitespace-pre-line">{value}</p>}
      {evidenceSummary && <p className="text-xs leading-snug text-subtle break-words whitespace-pre-line">{evidenceSummary}</p>}
      {!value && suggestion && onChangeValue && (
        <Button size="sm" variant="gold" onClick={() => onChangeValue(suggestion)}>Use AI guess · {suggestion}</Button>
      )}
      {compactDetails}
    </div>
  );
  const compactToggle = (
    <Button size="sm" variant="ghost" aria-label={`Details for ${label}`} aria-expanded={detailsOpen} aria-controls={detailId}
      title="Item details" className="size-11 shrink-0 !px-0" onClick={() => setDetailsOpen(!detailsOpen)}>
      <CaretDown size={15} className={detailsOpen ? "rotate-180" : ""} />
    </Button>
  );

  if (compact && !editing && !(status === "conflict" && conflictChoices)) {
    const summary = (
      <span className="grid min-w-0 flex-1 text-left">
        <span className="text-sm leading-tight font-semibold wrap-anywhere">{label}</span>
        {value && <span className="truncate text-xs leading-tight text-muted">{value}</span>}
      </span>
    );
    return (
      <div className={`min-w-0 rounded-control border bg-paper ${rowBorder} ${className}`}>
        <div className="flex min-h-[3rem] min-w-0 items-center gap-0.5 px-1">
          {canDirectEdit || hasDetails ? (
            <button type="button" aria-label={canDirectEdit ? `Edit ${label}` : `Open ${label}`}
              aria-expanded={canDirectEdit ? undefined : detailsOpen} onClick={canDirectEdit ? startEdit : () => setDetailsOpen(!detailsOpen)}
              className="reonic-interactive flex min-h-11 min-w-0 flex-1 items-center gap-1.5 rounded-lg px-1.5 py-1.5 hover:bg-well">
              {summary}
            </button>
          ) : <div className="flex min-h-11 min-w-0 flex-1 items-center px-1.5 py-1.5">{summary}</div>}
          <div className="flex shrink-0 items-center gap-0.5">
            <StatusBadge status={status} compact label={statusLabel} />
            {onConfirm && (status === "ai_preliminary" || status === "transcript_preliminary") && (
              <Button size="sm" variant="success" aria-label={`Confirm ${label}`} title="Confirm" className="size-11 !px-0" onClick={onConfirm}>
                <Check size={17} />
              </Button>
            )}
            {hasDetails && compactToggle}
            {onSnapPhoto && (
              <Button size="sm" variant="secondary" aria-label={`Take photo for ${label}`} className="size-11 !px-0" onClick={onSnapPhoto}>
                <Camera size={17} />
              </Button>
            )}
          </div>
        </div>
        {compactDetailPanel}
      </div>
    );
  }

  return (
    <div className={`@container min-w-0 rounded-2xl border bg-paper ${compact ? "p-2" : "p-3 sm:p-3.5"} ${rowBorder} ${className}`}>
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
                : "neutral"
            }
          >
            {icon}
          </IconBadge>
          <span className="min-w-0 text-sm leading-snug font-semibold wrap-anywhere text-ink sm:text-[15px]">
            {label}
          </span>
        </div>

        <div className="flex max-w-full flex-wrap items-center gap-1">
          <StatusBadge status={status} compact label={statusLabel} />
          {typeof confidence === "number" && <ConfidenceChip confidence={confidence} />}
          {compact && hasDetails && compactToggle}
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
              <X size={14} weight="regular" />
            </Button>
          )}
        </div>
      </div>

      {/* PART 2: EXPLICIT VALUE / INTERACTION WELL (What is filled — tap directly!) */}
      <div className="mt-2">
        {status === "conflict" && conflictChoices && !editing ? (
          /* Visual Side-by-Side VS Picker + Custom Fallback */
          <div className="space-y-2">
            <p className="text-xs font-medium text-red-deep">
              Choose the correct source
            </p>
            <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-stretch gap-1 sm:gap-2">
              {conflictChoices.map((choice, idx) => (
                <React.Fragment key={choice.sourceLabel}>
                  <button
                    type="button"
                    onClick={() => onResolveConflict?.(choice.value)}
                    className="reonic-interactive flex min-w-0 cursor-pointer flex-col items-center justify-between gap-1.5 rounded-xl border border-red-line bg-white px-1.5 py-2 text-center hover:border-action hover:bg-canvas sm:p-2.5"
                  >
                    <span className="flex max-w-full flex-wrap items-center justify-center gap-1 rounded-xl bg-red-soft px-1.5 py-1 text-[10px] leading-tight font-semibold text-red-deep">
                      {sourceIcon(choice.sourceType)}
                      <span className="min-w-0 wrap-anywhere">{choice.sourceLabel}</span>
                    </span>
                    <span className="max-w-full text-xs leading-snug font-semibold wrap-anywhere whitespace-pre-line text-ink sm:text-sm">
                      {choice.value}
                    </span>
                  </button>
                  {idx === 0 && (
                    <div className="flex items-center justify-center">
                      <span className="inline-flex size-5 items-center justify-center rounded-full bg-red text-[9px] font-semibold text-white sm:size-7 sm:text-[10px]">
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
            className="min-w-0 space-y-2 rounded-xl border border-action bg-white p-2 shadow-xs"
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
                    className={`reonic-interactive min-h-10 max-w-full cursor-pointer rounded-xl border px-2.5 py-1.5 text-xs leading-tight font-semibold wrap-anywhere ${
                      (onChangeSelection ? selection.includes(opt) : value === opt)
                        ? "border-green bg-green-soft text-green-deep"
                        : "border-line bg-canvas text-ink hover:bg-blue-soft"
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
                      className="h-11 w-full min-w-0 flex-[1_1_100%] rounded-xl border border-line bg-canvas px-2.5 text-base font-semibold text-ink outline-none focus:border-action @min-[400px]:basis-[10rem]"
                    />
                    <Button
                      size="sm"
                      variant="success"
                      leftIcon={<Check size={16} weight="regular" />}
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
                      <X size={16} weight="regular" />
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
                      className="w-full min-w-0 resize-y rounded-xl border border-line bg-canvas p-2.5 text-base leading-snug font-semibold text-ink outline-none focus:border-action"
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
                        leftIcon={<Check size={16} weight="regular" />}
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
              className={`group flex min-h-11 min-w-0 flex-[1_1_12rem] items-center justify-between gap-2 rounded-control border px-3 py-1.5 text-left transition @min-[400px]:basis-[10rem] ${
                canDirectEdit
                  ? "cursor-pointer border-transparent bg-well hover:border-blue-line hover:bg-blue-soft"
                  : "cursor-default border-line border-dashed bg-canvas"
              }`}
            >
              <span className="flex min-w-0 flex-1 items-center gap-1.5">
                {inputKind === "date" && (
                  <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-well text-muted">
                    <CalendarBlank size={16} weight="regular" />
                  </span>
                )}
                {inputKind === "image" && (
                  <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-well text-muted">
                    <Camera size={16} weight="regular" />
                  </span>
                )}
                <span
                  className={`min-w-0 text-[13px] leading-snug wrap-anywhere whitespace-pre-line sm:text-sm ${
                    value ? "font-medium text-ink" : "text-muted"
                  }`}
                >
                  {value || defaultPlaceholder}
                </span>
              </span>

              {canDirectEdit && (
                <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-muted group-hover:text-link">
                  {inputKind === "select" ? (
                    <CaretDown size={15} weight="regular" />
                  ) : (
                    inputAffordanceIcon(inputKind)
                  )}
                </span>
              )}
            </button>

            {inputKind === "image" && onSnapPhoto && (
              <Button
                size="sm"
                variant="secondary"
                leftIcon={<Camera size={16} weight="regular" />}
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
                leftIcon={<Check size={16} weight="regular" />}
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
            className="reonic-interactive mt-2 inline-flex min-h-10 max-w-full cursor-pointer flex-wrap items-center gap-1.5 rounded-xl border border-amber-line bg-amber-soft px-2.5 py-1 text-left text-xs font-semibold text-ink hover:bg-amber-soft "
          >
            <span className="shrink-0 rounded-md bg-white/70 px-1.5 py-0.5 text-[10px]">
              Use AI guess
            </span>
            <span className="min-w-0 wrap-anywhere">{suggestion}</span>
          </button>
        )}
      </div>

      {/* Collapsible Evidence Details (hidden by default) */}
      {compactDetailPanel}
      {!compact && evidenceSummary && (
        <div className="mt-0.5">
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
            <p className="rounded-xl border border-line bg-white px-2.5 py-2 text-xs leading-snug font-semibold wrap-anywhere whitespace-pre-line text-subtle">
              {evidenceSummary}
            </p>
          )}
        </div>
      )}
    </div>
  );
};
