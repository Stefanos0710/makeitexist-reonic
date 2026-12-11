import React, { useState } from "react";
import { CaretDown, WarningCircle } from "@phosphor-icons/react";
import { IconBadge, type IconBadgeTone } from "./IconBadge";

export interface SectionCardProps {
  eyebrow?: string;
  title: string;
  subtitle?: string;
  icon?: React.ReactNode;
  iconTone?: IconBadgeTone;
  surface?: "light" | "navy";
  progressText?: string;
  attentionBadge?: boolean;
  collapsible?: boolean;
  defaultOpen?: boolean;
  headerRight?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}

/**
 * Clear visual sectioning container with heavy 2px borders, unmistakable icon header,
 * optional Reonic Navy slide surface, and finish-gate `!` indicator.
 */
export const SectionCard: React.FC<SectionCardProps> = ({
  eyebrow,
  title,
  subtitle,
  icon,
  iconTone,
  surface = "light",
  progressText,
  attentionBadge = false,
  collapsible = false,
  defaultOpen = true,
  headerRight,
  children,
  className = "",
}) => {
  const [open, setOpen] = useState(defaultOpen);
  const isNavy = surface === "navy";

  const wrapperClasses = isNavy
    ? "bg-[#071B71] text-white border-2 border-[#1C36AD] shadow-[0_10px_28px_rgba(7,27,113,0.22)]"
    : "bg-white text-[#071B71] border-2 border-[#C7D4F5] shadow-[0_4px_14px_rgba(7,27,113,0.06)]";

  const headerContent = (
    <div className="flex w-full items-center justify-between gap-3">
      <div className="flex min-w-0 items-center gap-3">
        {icon && (
          <IconBadge tone={iconTone ?? (isNavy ? "onNavy" : "navy")} size="md">
            {icon}
          </IconBadge>
        )}
        <div className="min-w-0 text-left">
          {eyebrow && (
            <p
              className={`text-[11px] font-extrabold tracking-wider uppercase ${
                isNavy ? "text-[#FFC043]" : "text-[#13288A]"
              }`}
            >
              {eyebrow}
            </p>
          )}
          <div className="flex items-center gap-2">
            <h2 className="truncate text-lg font-extrabold tracking-tight">{title}</h2>
            {attentionBadge && (
              <span
                className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#DC2626] text-white shadow-sm"
                title="Required items missing"
              >
                <WarningCircle size={16} weight="bold" />
              </span>
            )}
          </div>
          {subtitle && (
            <p
              className={`mt-0.5 text-xs font-semibold ${
                isNavy ? "text-[#B7C6F5]" : "text-[#586A9C]"
              }`}
            >
              {subtitle}
            </p>
          )}
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-2">
        {progressText && (
          <span
            className={`rounded-full border-2 px-2.5 py-1 text-xs font-extrabold tabular-nums ${
              isNavy
                ? "border-[#2A42B0] bg-[#13288A] text-[#FFC043]"
                : "border-[#C7D4F5] bg-[#F2F5FC] text-[#071B71]"
            }`}
          >
            {progressText}
          </span>
        )}
        {headerRight}
        {collapsible && (
          <span
            className={`inline-flex h-9 w-9 items-center justify-center rounded-xl border-2 transition-transform ${
              isNavy
                ? "border-[#2A42B0] bg-[#13288A] text-white"
                : "border-[#C7D4F5] bg-[#F2F5FC] text-[#071B71]"
            } ${open ? "rotate-180" : ""}`}
          >
            <CaretDown size={18} weight="bold" />
          </span>
        )}
      </div>
    </div>
  );

  return (
    <section className={`rounded-[20px] ${wrapperClasses} ${className}`}>
      {collapsible ? (
        <button
          type="button"
          onClick={() => setOpen((prev) => !prev)}
          className="flex w-full cursor-pointer items-center p-4 sm:p-5"
        >
          {headerContent}
        </button>
      ) : (
        <div className="p-4 sm:p-5">{headerContent}</div>
      )}

      {(!collapsible || open) && (
        <div
          className={`border-t-2 px-4 pt-3.5 pb-4 sm:px-5 sm:pb-5 ${
            isNavy ? "border-[#1B33A1]" : "border-[#E6ECFF]"
          }`}
        >
          {children}
        </div>
      )}
    </section>
  );
};
