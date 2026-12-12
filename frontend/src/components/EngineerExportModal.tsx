import React, { useState } from "react";
import { CheckCircle, Copy, Check, FileCode } from "@phosphor-icons/react";
import { Button, ReviewSheet, StatusBadge } from "../design-system";
import type { ProjectVisit } from "../types/visit";

interface EngineerExportModalProps {
  open: boolean;
  visit: ProjectVisit;
  onClose: () => void;
}

export const EngineerExportModal: React.FC<EngineerExportModalProps> = ({
  open,
  visit,
  onClose,
}) => {
  const [copied, setCopied] = useState(false);

  const exportPayload = {
    project_id: visit.id,
    customer_name: visit.customerName,
    address: visit.address,
    status: visit.finished ? "ready_for_engineering" : "draft",
    exterior_360_angles: visit.exteriorAngles,
    electrical_notes: visit.electricalNotes,
    checklist: visit.items.map((i) => ({
      item_id: i.id,
      section: i.sectionId,
      value: i.value ?? null,
      review_state: i.status,
      confidence: i.confidence ?? null,
    })),
    flags: visit.flags.map((f) => ({
      id: f.id,
      title: f.title,
      summary: f.summary,
    })),
  };

  const jsonText = JSON.stringify(exportPayload, null, 2);

  return (
    <ReviewSheet
      open={open}
      eyebrow="Engineering Handover"
      title={`${visit.customerName} — Completed Checklist`}
      subtitle="Structured Reonic JSON ready for downstream PV / heat-pump engineering import."
      onCompactToToast={onClose}
      footer={
        <div className="flex items-center justify-between gap-2">
          <Button variant="outline" size="md" onClick={onClose}>
            Back to Checklist
          </Button>
          <Button
            variant={copied ? "success" : "primary"}
            size="md"
            leftIcon={
              copied ? <Check size={18} weight="bold" /> : <Copy size={18} weight="bold" />
            }
            onClick={() => {
              navigator.clipboard?.writeText(jsonText).catch(() => {});
              setCopied(true);
              setTimeout(() => setCopied(false), 1800);
            }}
          >
            {copied ? "Copied JSON" : "Copy Reonic JSON"}
          </Button>
        </div>
      }
    >
      <div className="rounded-2xl border-2 border-[#9EE2B8] bg-[#E7F9EE] p-3.5">
        <div className="flex items-center gap-2.5">
          <CheckCircle size={24} weight="bold" className="text-[#16A34A]" />
          <div>
            <p className="text-sm font-extrabold text-[#117A37]">
              All required checklist sections verified
            </p>
            <p className="text-xs font-semibold text-[#166534]">
              {visit.items.filter((i) => i.status === "human_confirmed").length} human-confirmed ·{" "}
              {visit.items.filter((i) => i.status === "ai_preliminary").length} AI-preliminary
            </p>
          </div>
        </div>
      </div>

      {/* Engineer Summary Table */}
      <div className="rounded-2xl border-2 border-[#C7D4F5] bg-white p-3.5">
        <p className="mb-2 text-xs font-extrabold tracking-wider text-[#13288A] uppercase">
          Extracted Values Overview
        </p>
        <div className="divide-y-2 divide-[#E6ECFF]">
          {visit.items
            .filter((i) => i.value)
            .map((item) => (
              <div key={item.id} className="flex items-center justify-between gap-2 py-2">
                <div className="min-w-0">
                  <p className="text-xs font-bold text-[#586A9C]">{item.label}</p>
                  <p className="truncate text-sm font-extrabold text-[#071B71]">{item.value}</p>
                </div>
                <StatusBadge status={item.status} compact />
              </div>
            ))}
        </div>
      </div>

      {/* Raw JSON Preview */}
      <div className="rounded-2xl border-2 border-[#1C36AD] bg-[#071B71] p-3.5 text-white">
        <div className="mb-2 flex items-center gap-1.5 text-xs font-extrabold text-[#FFC043] uppercase">
          <FileCode size={16} weight="bold" />
          <span>Reonic JSON Payload</span>
        </div>
        <pre className="max-h-56 overflow-auto rounded-xl bg-[#04104A] p-3 text-[11px] leading-relaxed font-semibold text-[#DCE5FF]">
          {jsonText}
        </pre>
      </div>
    </ReviewSheet>
  );
};
