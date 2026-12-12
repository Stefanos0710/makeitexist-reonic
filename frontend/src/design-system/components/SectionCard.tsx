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
    <div className="flex w-full flex-wrap items-center justify-between gap-x-2 gap-y-1.5 sm:gap-x-3">
      <div className="flex min-w-0 flex-[1_1_10rem] items-center gap-2 sm:gap-3">
        {icon && (
          <IconBadge tone={iconTone ?? (isNavy ? "onNavy" : "navy")} size="sm">
            {icon}
          </IconBadge>
        )}
        <div className="min-w-0 text-left">
          {eyebrow && (
            <p
              className={`text-[11px] leading-snug font-extrabold tracking-wide wrap-anywhere uppercase ${
                isNavy ? "text-[#FFC043]" : "text-[#13288A]"
              }`}
            >
              {eyebrow}
            </p>
          )}
          <div className="flex items-center gap-2">
            <h2 className="min-w-0 text-[15px] leading-snug font-extrabold tracking-tight wrap-anywhere sm:text-lg">{title}</h2>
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
              className={`mt-0.5 text-xs leading-snug font-semibold wrap-anywhere ${
                isNavy ? "text-[#B7C6F5]" : "text-[#586A9C]"
              }`}
            >
              {subtitle}
            </p>
          )}
        </div>
      </div>

      <div className="ml-auto flex max-w-full flex-wrap items-center justify-end gap-1.5 sm:gap-2">
        {progressText && (
          <span
            className={`min-w-0 rounded-full border-2 px-2 py-0.5 text-[11px] leading-snug font-extrabold wrap-anywhere tabular-nums sm:px-2.5 sm:py-1 sm:text-xs ${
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
            className={`inline-flex size-8 shrink-0 items-center justify-center rounded-xl border-2 transition-transform ${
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
    <section className={`min-w-0 rounded-[20px] ${wrapperClasses} ${className}`}>
      {collapsible ? (
        <button
          type="button"
          onClick={() => setOpen((prev) => !prev)}
          aria-expanded={open}
          className="flex w-full cursor-pointer items-center p-2.5 sm:p-5"
        >
          {headerContent}
        </button>
      ) : (
        <div className="p-2.5 sm:p-5">{headerContent}</div>
      )}

      {(!collapsible || open) && (
        <div
          className={`min-w-0 border-t-2 p-2.5 sm:px-5 sm:pt-3.5 sm:pb-5 ${
            isNavy ? "border-[#1B33A1]" : "border-[#E6ECFF]"
          }`}
        >
          {children}
        </div>
      )}
    </section>
  );
};
