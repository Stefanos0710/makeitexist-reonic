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
    classes: "bg-[#E7F9EE] text-[#117A37] border-[#9EE2B8]",
    icon: <CheckCircle size={16} weight="bold" />,
  },
  ai_preliminary: {
    defaultLabel: "AI Estimate",
    classes: "bg-[#FFF6DC] text-[#7D5200] border-[#F3C85C]",
    icon: <Sparkle size={16} weight="bold" />,
  },
  transcript_preliminary: {
    defaultLabel: "From Transcript",
    classes: "bg-[#DBEAFE] text-[#1D4ED8] border-[#60A5FA]",
    icon: <ChatCircleText size={16} weight="bold" />,
  },
  needs_review: {
    defaultLabel: "Needs Review",
    classes: "bg-[#FFF6DC] text-[#8A5600] border-[#D4920E]",
    icon: <Warning size={16} weight="bold" />,
  },
  conflict: {
    defaultLabel: "Conflict",
    classes: "bg-[#FEE8E8] text-[#B91C1C] border-[#F8B4B4]",
    icon: <ArrowsLeftRight size={16} weight="bold" />,
  },
  missing: {
    defaultLabel: "Unfilled",
    classes: "bg-[#EAF0FB] text-[#495C94] border-[#C7D4F5] border-dashed",
    icon: <CircleDashed size={16} weight="bold" />,
  },
  outdated: {
    defaultLabel: "Incompatible",
    classes: "bg-[#DC2626] text-white border-[#A31818]",
    icon: <ShieldWarning size={16} weight="bold" />,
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
      className={`inline-flex items-center gap-1.5 rounded-full border-2 font-extrabold tracking-tight ${
        compact ? "px-2 py-0.5 text-[11px]" : "px-2.5 py-1 text-xs"
      } ${meta.classes} ${className}`}
    >
      {meta.icon}
      <span>{label ?? meta.defaultLabel}</span>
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
      className={`inline-flex items-center rounded-lg border-2 px-2 py-0.5 text-[11px] font-extrabold tabular-nums ${
        low
          ? "border-[#F3C85C] bg-[#FFF6DC] text-[#8A5600]"
          : "border-[#C7D4F5] bg-[#F2F5FC] text-[#13288A]"
      } ${className}`}
      title="AI extraction confidence"
    >
      {pct}%
    </span>
  );
};
