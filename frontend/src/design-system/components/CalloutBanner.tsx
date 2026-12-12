import React, { useState } from "react";
import {
  ShieldWarning,
  Question,
  Info,
  CubeFocus,
  NotePencil,
  Check,
  X,
} from "@phosphor-icons/react";
import { Button } from "./Button";

export type CalloutTone = "danger" | "gold" | "navy";

export interface CalloutBannerProps {
  tone?: CalloutTone;
  title: string;
  summary?: string;
  /** Compact scannable chips so the user grasps the issue without reading a paragraph */
  tags?: string[];
  details?: string;
  actionLabel?: string;
  actionDoneLabel?: string;
  onAction?: () => void;
  dismissLabel?: string;
  onDismiss?: () => void;
  className?: string;
}

const TONE_STYLES: Record<
  CalloutTone,
  { wrapper: string; iconBg: string; title: string; body: string; tag: string; icon: React.ReactNode }
> = {
  danger: {
    wrapper: "bg-red-soft border-red-line text-red-deep",
    iconBg: "bg-paper text-red",
    title: "text-red-deep",
    body: "text-red-deep",
    tag: "bg-white border-red-line text-red-deep",
    icon: <ShieldWarning size={18} weight="regular" />,
  },
  gold: {
    wrapper: "bg-amber-soft border-amber-line text-amber",
    iconBg: "bg-paper text-amber",
    title: "text-ink",
    body: "text-amber",
    tag: "bg-white border-amber-line text-ink",
    icon: <CubeFocus size={18} weight="regular" />,
  },
  navy: {
    wrapper: "bg-blue-soft border-blue-line text-ink",
    iconBg: "bg-paper text-link",
    title: "text-ink",
    body: "text-subtle",
    tag: "bg-paper border-blue-line text-link",
    icon: <Info size={18} weight="regular" />,
  },
};

/**
 * High-visibility callout banner with compact visual tags, expandable `?` technical details,
 * and one-tap note append.
 */
export const CalloutBanner: React.FC<CalloutBannerProps> = ({
  tone = "danger",
  title,
  summary,
  tags,
  details,
  actionLabel,
  actionDoneLabel = "Added to notes",
  onAction,
  dismissLabel = "Dismiss",
  onDismiss,
  className = "",
}) => {
  const [showDetails, setShowDetails] = useState(false);
  const [acted, setActed] = useState(false);
  const style = TONE_STYLES[tone];

  return (
    <div className={`min-w-0 rounded-2xl border p-2.5 sm:p-3.5 ${style.wrapper} ${className}`}>
      <div className="flex min-w-0 items-center gap-2">
        <span
          className={`inline-flex size-8 shrink-0 items-center justify-center rounded-lg ${style.iconBg}`}
        >
          {style.icon}
        </span>
        <h3 className={`min-w-0 flex-1 text-[13px] leading-snug font-semibold wrap-anywhere sm:text-sm ${style.title}`}>
          {title}
        </h3>
        {details && (
          <Button
            size="sm"
            variant="ghost"
            onClick={() => setShowDetails((value) => !value)}
            aria-label="Toggle explanation"
            aria-expanded={showDetails}
            className="min-w-10 shrink-0"
          >
            <Question size={18} weight="regular" />
          </Button>
        )}
      </div>

      {tags && tags.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {tags.map((tag) => (
            <span
              key={tag}
              className={`min-w-0 max-w-full rounded-lg border px-1.5 py-0.5 text-[11px] leading-snug font-bold wrap-anywhere ${style.tag}`}
            >
              {tag}
            </span>
          ))}
        </div>
      )}

      {summary && (
        <p className={`mt-1.5 text-xs leading-snug font-semibold wrap-anywhere ${style.body}`}>
          {summary}
        </p>
      )}

      {showDetails && details && (
        <div
          className="mt-2 rounded-control border border-line bg-paper p-2.5 text-sm leading-relaxed wrap-anywhere whitespace-pre-line"
        >
          {details}
        </div>
      )}

      {(actionLabel || onDismiss) && (
        <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
          {actionLabel && (
            <Button
              size="sm"
              variant={acted ? "outline" : tone === "danger" ? "danger" : "gold"}
              leftIcon={
                acted ? (
                  <Check size={16} weight="regular" />
                ) : (
                  <NotePencil size={16} weight="regular" />
                )
              }
              onClick={() => {
                setActed(true);
                onAction?.();
              }}
            >
              {acted ? actionDoneLabel : actionLabel}
            </Button>
          )}
          {onDismiss && (
            <Button
              size="sm"
              variant="outline"
              leftIcon={<X size={15} weight="regular" />}
              onClick={onDismiss}
            >
              {dismissLabel}
            </Button>
          )}
        </div>
      )}
    </div>
  );
};
