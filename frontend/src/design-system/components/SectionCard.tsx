import React, { useId, useState } from "react";
import { CaretDown, WarningCircle } from "@phosphor-icons/react";
import { IconBadge, type IconBadgeTone } from "./IconBadge";

export interface SectionCardProps {
  eyebrow?: string;
  title: string;
  subtitle?: string;
  icon?: React.ReactNode;
  iconTone?: IconBadgeTone;
  progressText?: string;
  attentionBadge?: boolean;
  collapsible?: boolean;
  defaultOpen?: boolean;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  headerRight?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}

export const SectionCard: React.FC<SectionCardProps> = ({
  eyebrow,
  title,
  subtitle,
  icon,
  iconTone = "neutral",
  progressText,
  attentionBadge = false,
  collapsible = false,
  defaultOpen = true,
  open: controlledOpen,
  onOpenChange,
  headerRight,
  children,
  className = "",
}) => {
  const [internalOpen, setInternalOpen] = useState(defaultOpen);
  const open = controlledOpen ?? internalOpen;
  const titleId = useId();
  const panelId = useId();
  const showBody = !collapsible || open;

  const label = (
    <>
      {icon && <IconBadge tone={iconTone} size="md">{icon}</IconBadge>}
      <span className="min-w-0 flex-1 text-left">
        {eyebrow && <span className="mb-1 block text-[11px] font-semibold tracking-wider text-muted uppercase">{eyebrow}</span>}
        <span id={titleId} role={collapsible ? undefined : "heading"} aria-level={collapsible ? undefined : 2} className="block text-base leading-tight font-semibold tracking-tight wrap-anywhere sm:text-lg">{title}</span>
        {subtitle && <span className="mt-1 block text-sm leading-snug wrap-anywhere text-muted">{subtitle}</span>}
      </span>
      {attentionBadge && (
        <WarningCircle size={20} weight="fill" className="shrink-0 text-red" aria-label="Required items missing" />
      )}
      {progressText && (
        <span className="shrink-0 rounded-full bg-well px-2.5 py-1 text-xs font-semibold whitespace-nowrap tabular-nums text-subtle">{progressText}</span>
      )}
    </>
  );
  const headerClass = "flex min-w-0 items-center gap-2.5 px-3 py-3 sm:gap-3 sm:px-4";

  return (
    <section aria-labelledby={titleId} className={`min-w-0 overflow-hidden rounded-panel border border-line bg-paper ${className}`}>
      {collapsible ? (
        <h2>
          <button
            type="button"
            onClick={() => {
              if (controlledOpen === undefined) setInternalOpen(!open);
              onOpenChange?.(!open);
            }}
            aria-expanded={open}
            aria-controls={panelId}
            className={`reonic-interactive w-full cursor-pointer rounded-panel hover:bg-canvas focus-visible:-outline-offset-2 ${headerClass}`}
          >
            {label}
            <CaretDown size={16} className={`shrink-0 text-muted transition-transform ${open ? "rotate-180" : ""}`} />
          </button>
        </h2>
      ) : (
        <div className={headerClass}>
          <div className="flex min-w-0 flex-1 items-center gap-2.5 sm:gap-3">{label}</div>
          {headerRight}
        </div>
      )}
      <div id={panelId} hidden={!showBody} className="min-w-0 border-t border-line px-3 pt-3 pb-3.5 sm:px-4 sm:pb-4">
        {showBody && children}
      </div>
    </section>
  );
};
