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
    wrapper: "bg-[#FEE8E8] border-[#DC2626] text-[#7F1D1D]",
    iconBg: "bg-[#DC2626] text-white",
    title: "text-[#991B1B]",
    body: "text-[#7F1D1D]",
    tag: "bg-white border-[#F8B4B4] text-[#991B1B]",
    icon: <ShieldWarning size={18} weight="bold" />,
  },
  gold: {
    wrapper: "bg-[#FFF6DC] border-[#D4920E] text-[#664100]",
    iconBg: "bg-[#FFC043] text-[#071B71]",
    title: "text-[#071B71]",
    body: "text-[#5C3D00]",
    tag: "bg-white border-[#F3C85C] text-[#071B71]",
    icon: <CubeFocus size={18} weight="bold" />,
  },
  navy: {
    wrapper: "bg-[#13288A] border-[#2D48C4] text-white",
    iconBg: "bg-[#FFC043] text-[#071B71]",
    title: "text-white",
    body: "text-[#D4DFFA]",
    tag: "bg-[#071B71] border-[#314BC2] text-[#FFC043]",
    icon: <Info size={18} weight="bold" />,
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
    <div className={`min-w-0 rounded-2xl border-2 p-2.5 sm:p-3.5 ${style.wrapper} ${className}`}>
      <div className="flex min-w-0 items-center gap-2">
        <span
          className={`inline-flex size-8 shrink-0 items-center justify-center rounded-lg ${style.iconBg}`}
        >
          {style.icon}
        </span>
        <h3 className={`min-w-0 flex-1 text-[13px] leading-snug font-extrabold wrap-anywhere sm:text-sm ${style.title}`}>
          {title}
        </h3>
        {details && (
          <Button
            size="sm"
            variant={tone === "navy" ? "onNavyOutline" : "outline"}
            onClick={() => setShowDetails((value) => !value)}
            aria-label="Toggle explanation"
            aria-expanded={showDetails}
            className="min-w-10 shrink-0"
          >
            <Question size={18} weight="bold" />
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
          className={`mt-2 rounded-xl border-2 p-2.5 text-xs leading-normal font-semibold wrap-anywhere whitespace-pre-line ${
            tone === "navy"
              ? "border-[#2D48C4] bg-[#071B71]/70 text-[#DCE5FF]"
              : "border-current/20 bg-white/85 text-[#071B71]"
          }`}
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
                  <Check size={16} weight="bold" />
                ) : (
                  <NotePencil size={16} weight="bold" />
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
              leftIcon={<X size={15} weight="bold" />}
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
