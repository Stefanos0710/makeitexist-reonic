import React from "react";
import {
  CheckCircle,
  Sparkle,
  Warning,
  ArrowsLeftRight,
  CircleDashed,
  ShieldWarning,
  ChatCircleText,
} from "@phosphor-icons/react";

export type ReviewStatus =
  | "human_confirmed"
  | "ai_preliminary"
  | "transcript_preliminary"
  | "needs_review"
  | "conflict"
  | "missing"
  | "outdated";

interface StatusBadgeProps {
  status: ReviewStatus;
  compact?: boolean;
  label?: string;
  className?: string;
}

const STATUS_META: Record<
  ReviewStatus,
  {
    defaultLabel: string;
    classes: string;
    icon: React.ReactNode;
  }
> = {
  human_confirmed: {
    defaultLabel: "Confirmed",
    classes: "bg-green-soft text-green-deep border-green-line",
    icon: <CheckCircle size={16} weight="regular" />,
  },
  ai_preliminary: {
    defaultLabel: "AI Estimate",
    classes: "bg-amber-soft text-amber border-amber-line",
    icon: <Sparkle size={16} weight="regular" />,
  },
  transcript_preliminary: {
    defaultLabel: "From Transcript",
    classes: "bg-blue-soft text-link border-blue-line",
    icon: <ChatCircleText size={16} weight="regular" />,
  },
  needs_review: {
    defaultLabel: "Needs Review",
    classes: "bg-amber-soft text-amber border-amber-line",
    icon: <Warning size={16} weight="regular" />,
  },
  conflict: {
    defaultLabel: "Conflict",
    classes: "bg-red-soft text-red-deep border-red-line",
    icon: <ArrowsLeftRight size={16} weight="regular" />,
  },
  missing: {
    defaultLabel: "Unfilled",
    classes: "bg-blue-soft text-muted border-line border-dashed",
    icon: <CircleDashed size={16} weight="regular" />,
  },
  outdated: {
    defaultLabel: "Incompatible",
    classes: "bg-red-soft text-red-deep",
    icon: <ShieldWarning size={16} weight="regular" />,
  },
};

/**
 * Standardized status chip aligned with copilot/schema.py ReviewState.
 */
export const StatusBadge: React.FC<StatusBadgeProps> = ({
  status,
  compact = false,
  label,
  className = "",
}) => {
  const meta = STATUS_META[status];
  return (
    <span
      className={`inline-flex min-w-0 max-w-full items-center gap-1 rounded-full leading-tight font-semibold ${
        compact ? "px-1.5 py-0.5 text-[11px] [&>svg]:size-3" : "px-2.5 py-1 text-xs"
      } [&>svg]:shrink-0 ${meta.classes} ${className}`}
    >
      {meta.icon}
      <span className="min-w-0 wrap-anywhere">{label ?? meta.defaultLabel}</span>
    </span>
  );
};

interface ConfidenceChipProps {
  confidence: number; // 0..1
  className?: string;
}

/**
 * Clean, decluttered AI confidence percentage pill.
 */
export const ConfidenceChip: React.FC<ConfidenceChipProps> = ({
  confidence,
  className = "",
}) => {
  const pct = Math.round(confidence * 100);
  const low = confidence < 0.7;
  return (
    <span
      className={`inline-flex items-center rounded-lg border px-1.5 py-0.5 text-[11px] leading-tight font-semibold tabular-nums ${
        low
          ? "border-amber-line bg-amber-soft text-amber"
          : "border-line bg-canvas text-link"
      } ${className}`}
      title="AI extraction confidence"
    >
      {pct}%
    </span>
  );
};
