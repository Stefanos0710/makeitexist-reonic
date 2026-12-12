import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { CaretDown, Check, Clock } from "@phosphor-icons/react";
import { Button, StatusBadge, type ConflictChoice, type ReviewStatus } from "../design-system";
import { OptionIllustration, OPTION_HINTS } from "./roof/RoofSvgs";
import type { CardId } from "./roof/roofTypes";

type Answer = string | string[];

export type TaskEditor =
  | { kind: "text" | "date"; value: string; max?: string }
  | { kind: "single"; value: string; options: string[]; visual?: CardId }
  | { kind: "multiple"; value: string[]; options: string[] };

interface VisitTaskRowProps {
  id: string;
  label: string;
  open: boolean;
  onToggle: () => void;
  onSaved: () => void;
  status: ReviewStatus;
  statusLabel?: string;
  summary?: string;
  hint?: string;
  icon?: ReactNode;
  editor?: TaskEditor;
  version?: string;
  suggestion?: string;
  conflictChoices?: readonly ConflictChoice[];
  evidence?: string;
  busy?: boolean;
  deferred?: boolean;
  onFollowUp?: () => void;
  onConfirm?: () => Promise<boolean>;
  onAnswer?: (answer: Answer, version?: string) => Promise<boolean>;
  children?: ReactNode;
}

function answerMatches(left: Answer, right: Answer) {
  if (typeof left === "string" || typeof right === "string") return left === right;
  return left.length === right.length && left.every((value) => right.includes(value));
}

export function VisitTaskRow({
  id, label, open, onToggle, onSaved, status, statusLabel, summary, hint, icon,
  editor, version, suggestion, conflictChoices, evidence, busy, deferred, onFollowUp, onConfirm, onAnswer, children,
}: VisitTaskRowProps) {
  const panelId = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const [draft, setDraft] = useState<{ value: Answer; version?: string }>();
  const value = draft?.value ?? editor?.value ?? "";
  const changed = Boolean(draft && editor && !answerMatches(draft.value, editor.value));
  const stale = changed && draft?.version !== version;
  const inputValue = typeof value === "string" ? value : "";
  const typed = editor?.kind === "text" || editor?.kind === "date";
  const selected = editor?.kind === "multiple" && Array.isArray(value) ? value : [];
  const hasDraftEditor = typed || editor?.kind === "multiple";
  const answer = typed ? inputValue.trim() : selected;
  const canSave = changed && !stale && answer.length > 0
    && !(editor?.kind === "date" && editor.max && inputValue > editor.max);
  const usableSuggestion = onAnswer && suggestion && !conflictChoices
    && (editor?.kind !== "single" || editor.options.includes(suggestion));
  const edit = (next: Answer) => setDraft((previous) => editor && answerMatches(next, editor.value)
    ? undefined : { value: next, version: previous ? previous.version : version });

  useEffect(() => {
    if (!open) return;
    const frame = requestAnimationFrame(() => {
      const bounds = trigger.current?.getBoundingClientRect();
      if (!bounds || !panel.current) return;
      const headerClearance = 80;
      const floatingActionsClearance = 132;
      const firstControls = Math.min(panel.current.offsetHeight, 144);
      const overflow = bounds.bottom + firstControls - (window.innerHeight - floatingActionsClearance);
      const distance = Math.min(Math.max(overflow, 0), bounds.top - headerClearance);
      if (distance) window.scrollBy({ top: distance, behavior: "instant" });
    });
    return () => cancelAnimationFrame(frame);
  }, [open]);

  async function commit(save: () => Promise<boolean>) {
    if (busy) return;
    const startedInPanel = panel.current?.contains(document.activeElement);
    if (!await save()) return;
    setDraft(undefined);
    if (panel.current && !panel.current.hidden
      && (panel.current.contains(document.activeElement) || (startedInPanel && document.activeElement === document.body))) {
      trigger.current?.focus({ preventScroll: true });
    }
    onSaved();
  }

  function useSource(value: string) {
    if (!onAnswer) return;
    const answer = editor?.kind === "multiple" ? value.split(", ").filter(Boolean) : value;
    if (answer.length) void commit(() => onAnswer(answer, version));
  }

  return (
    <article id={`item-${id}`} className={`min-w-0 scroll-mt-20 rounded-xl border bg-paper ${
      status === "conflict" ? "border-red-line" : open ? "border-blue-line" : "border-line"
    }`}
      onKeyDown={(event) => {
        if (event.key !== "Escape" || !open || event.defaultPrevented) return;
        event.stopPropagation();
        trigger.current?.focus({ preventScroll: true });
        onToggle();
      }}>
      <button ref={trigger} id={`${panelId}-toggle`} type="button" aria-expanded={open} aria-controls={panelId}
        aria-labelledby={`${panelId}-title`} aria-describedby={`${summary || hint ? `${panelId}-summary ` : ""}${panelId}-status`}
        className={`reonic-interactive flex min-h-14 w-full cursor-pointer items-center gap-2.5 rounded-xl px-3 py-2.5 text-left ${
          open ? "rounded-b-none bg-blue-soft/40" : "hover:bg-canvas"
        }`}
        onClick={onToggle}>
        {icon && <span className="grid size-7 shrink-0 place-items-center rounded-lg bg-well text-subtle" aria-hidden="true">{icon}</span>}
        <span className="min-w-0 flex-1">
          <span id={`${panelId}-title`} className="block text-sm leading-tight font-semibold wrap-anywhere text-ink">{label}</span>
          {(summary || hint) && <span id={`${panelId}-summary`} className="mt-0.5 block truncate text-xs leading-snug text-muted">{summary || hint}</span>}
        </span>
        <span id={`${panelId}-status`} className="flex max-w-[42%] shrink-0 flex-col items-end gap-0.5">
          {status === "missing" && !statusLabel
            ? <span className="whitespace-nowrap text-[11px] font-medium text-muted">To do</span>
            : <StatusBadge status={status} compact label={statusLabel} />}
          {changed && <span className="text-[11px] font-medium text-muted">Draft</span>}
        </span>
        <CaretDown size={16} aria-hidden="true" className={`shrink-0 text-muted ${open ? "rotate-180" : ""}`} />
      </button>
      <div id={panelId} ref={panel} role="group" aria-labelledby={`${panelId}-toggle`} hidden={!open}
        className="space-y-2.5 border-t border-line px-3 py-2.5">
        {open && <>
          {hint && summary && <p className="text-xs leading-snug text-muted">{hint}</p>}
          {(onConfirm || usableSuggestion) && (
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-control bg-well px-2.5 py-1.5">
              <div className="min-w-0 flex-1 basis-32">
                <p className="text-xs text-muted">Suggested answer</p>
                <p className="text-sm font-semibold wrap-anywhere whitespace-pre-line">{summary || suggestion}</p>
              </div>
              <Button size="sm" variant="success" disabled={busy || changed} leftIcon={<Check size={16} />}
                onClick={() => { if (onConfirm) void commit(onConfirm); else if (suggestion) useSource(suggestion); }}>
                {onConfirm ? "Confirm" : "Use suggestion"}
              </Button>
            </div>
          )}
          {conflictChoices && (
            <div className="grid grid-cols-2 gap-1.5">
              {conflictChoices.map((choice) => (
                <button key={choice.sourceLabel} type="button" disabled={busy || changed}
                  className="reonic-interactive min-w-0 rounded-control border border-line p-2.5 text-left hover:border-action disabled:opacity-50"
                  onClick={() => useSource(choice.value)}>
                  <span className="block text-xs text-muted">{choice.sourceLabel}</span>
                  <span className="mt-0.5 block text-sm font-semibold wrap-anywhere">{choice.value}</span>
                  <span className="mt-1 block text-xs font-medium text-link">Use this answer</span>
                </button>
              ))}
            </div>
          )}
          {evidence && <p className="text-sm leading-snug wrap-anywhere whitespace-pre-line text-subtle">{evidence}</p>}

          {editor?.kind === "single" && (
            <div className={`grid gap-1.5 ${editor.visual ? "grid-cols-2 sm:grid-cols-3" : "sm:grid-cols-2"}`}>
              {editor.options.map((option) => {
                const current = editor.value === option;
                const locked = current && (Boolean(onConfirm) || status === "human_confirmed");
                return (
                  <button key={option} type="button" aria-pressed={current} aria-disabled={locked || undefined} disabled={busy}
                    className={`reonic-interactive flex min-h-11 min-w-0 flex-col rounded-control border px-2.5 py-1.5 text-left text-sm font-medium wrap-anywhere disabled:opacity-50 ${
                      current ? "border-blue-line bg-blue-soft text-link" : "border-line hover:border-action hover:bg-canvas"
                    } ${editor.visual ? "justify-start" : "justify-center"}`}
                    onClick={() => { if (!locked) useSource(option); }}>
                    {editor.visual && <OptionIllustration cardId={editor.visual} option={option} className="mb-1 h-12 w-full" />}
                    <span className="flex w-full items-center justify-between gap-1">
                      <span>{option}</span>
                      {current && <Check size={14} className="shrink-0" aria-hidden="true" />}
                    </span>
                    {editor.visual && OPTION_HINTS[option] && <span className="text-xs font-normal text-muted">{OPTION_HINTS[option]}</span>}
                  </button>
                );
              })}
            </div>
          )}

          {hasDraftEditor && onAnswer && (
            <form className="space-y-2" onSubmit={(event) => {
              event.preventDefault();
              if (canSave) void commit(() => onAnswer(answer, draft?.version));
            }}>
              {editor.kind === "text" && (
                <textarea aria-label={`Answer for ${label}`} rows={2} placeholder="Enter answer" value={inputValue} readOnly={busy}
                  className="block w-full resize-y rounded-control border border-line bg-paper px-2.5 py-2 text-base text-ink placeholder:text-muted focus:border-action"
                  onChange={(event) => edit(event.target.value)} />
              )}
              {editor.kind === "date" && (
                <input aria-label={`Answer for ${label}`} type="date" max={editor.max} value={inputValue} readOnly={busy}
                  className="block min-h-11 w-full rounded-control border border-line bg-paper px-2.5 text-base text-ink focus:border-action"
                  onChange={(event) => edit(event.target.value)} />
              )}
              {editor.kind === "multiple" && (
                <div className="grid gap-1.5 sm:grid-cols-2">
                  {editor.options.map((option) => (
                    <label key={option} className="flex min-h-11 cursor-pointer items-center gap-2 rounded-control border border-line px-2.5 py-1.5 text-sm wrap-anywhere has-checked:border-blue-line has-checked:bg-blue-soft">
                      <input type="checkbox" className="size-4 shrink-0 accent-action" checked={selected.includes(option)} disabled={busy}
                        onChange={(event) => edit(event.target.checked ? [...selected, option] : selected.filter((item) => item !== option))} />
                      {option}
                    </label>
                  ))}
                </div>
              )}
              {stale && <p role="status" className="text-xs text-amber">The saved answer changed while you were editing.</p>}
              {changed && (
                <div className="flex flex-wrap justify-end gap-1.5">
                  <Button size="sm" variant="ghost" disabled={busy} onClick={() => setDraft(undefined)}>Discard draft</Button>
                  {stale
                    ? <Button size="sm" variant="outline" disabled={busy} onClick={() => setDraft({ value, version })}>Keep my draft</Button>
                    : <Button size="sm" type="submit" disabled={busy || !canSave}>Save answer</Button>}
                </div>
              )}
            </form>
          )}
          {children}
          {onFollowUp && (
            <div className="flex justify-start border-t border-line pt-0.5">
              <Button size="sm" variant="ghost" disabled={busy} className="!px-1.5 !text-xs" leftIcon={<Clock size={15} />} onClick={onFollowUp}>
                {deferred ? "Reopen item" : "Follow up later"}
              </Button>
            </div>
          )}
        </>}
      </div>
    </article>
  );
}
