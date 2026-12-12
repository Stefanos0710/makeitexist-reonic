import React, { useEffect, useState } from "react";
import { CheckCircle, Copy, Check, DownloadSimple, FileCode } from "@phosphor-icons/react";
import { Button, ReviewSheet, StatusBadge } from "../design-system";
import {
  copilotApi,
  toReviewStatus,
  valueText,
  type ProjectState,
} from "../api/copilotApi";

interface EngineerExportModalProps {
  open: boolean;
  project: ProjectState;
  onClose: () => void;
}

export const EngineerExportModal: React.FC<EngineerExportModalProps> = ({
  open,
  project,
  onClose,
}) => {
  const [copied, setCopied] = useState(false);
  const [exportData, setExportData] = useState<Record<string, unknown> | null>(null);
  const [error, setError] = useState("");
  const [requestNumber, setRequestNumber] = useState(0);

  useEffect(() => {
    if (!open) return;
    let active = true;
    setCopied(false);
    setError("");
    setExportData(null);
    copilotApi.exportProject(project.id)
      .then((data) => { if (active) setExportData(data); })
      .catch(() => { if (active) setError("Could not load the handoff. Retry to get the current export."); });
    return () => { active = false; };
  }, [open, project.id, requestNumber]);

  const jsonText = exportData ? JSON.stringify(exportData, null, 2) : "";
  const metrics = (exportData?.metrics as { filled?: number; human_verified_pct?: number; ai_estimated_pct?: number } | undefined) ?? {};
  const filledItems = project.checklist.items.filter((i) => i.status === "filled");

  const download = () => {
    const url = URL.createObjectURL(new Blob([jsonText], { type: "application/json" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `reonic-visit-${project.id}.json`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <ReviewSheet
      open={open}
      title="Engineer handoff"
      subtitle={project.metadata.name}
      onCompactToToast={onClose}
      footer={
        <div className="flex flex-wrap items-center justify-end gap-2">
          <Button
            variant={copied ? "success" : "primary"}
            size="sm"
            disabled={!exportData}
            leftIcon={
              copied ? <Check size={16} weight="bold" /> : <Copy size={16} weight="bold" />
            }
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(jsonText);
                setError("");
                setCopied(true);
              } catch {
                setError("Could not copy to the clipboard. Download the JSON instead.");
              }
            }}
          >
            {copied ? "Copied JSON" : "Copy JSON"}
          </Button>
          <Button variant="outline" size="sm" disabled={!exportData} leftIcon={<DownloadSimple size={16} weight="bold" />}
            onClick={download}>Download JSON</Button>
        </div>
      }
    >
      {error && (
        <div role="alert" className="space-y-2 text-sm">
          <p>{error}</p>
          {!exportData && <Button size="sm" variant="outline" onClick={() => setRequestNumber((n) => n + 1)}>Retry</Button>}
        </div>
      )}
      <div className="rounded-2xl border-2 border-[#9EE2B8] bg-[#E7F9EE] p-3.5">
        <div className="flex items-center gap-2.5">
          <CheckCircle size={22} weight="bold" className="shrink-0 text-[#16A34A]" />
          <div>
            <p className="text-sm font-extrabold text-[#117A37]">
              {project.finished ? "Project Approved & Complete" : "Draft Handover Ready"}
            </p>
            {exportData && <p className="text-xs font-semibold text-[#166534]">
              {metrics.filled} filled · {metrics.human_verified_pct}% human-verified · {metrics.ai_estimated_pct}% AI-estimated
            </p>}
          </div>
        </div>
      </div>

      <details className="rounded-2xl border-2 border-[#1C36AD] bg-[#071B71] px-3 text-white">
        <summary className="cursor-pointer py-3 text-xs font-extrabold text-[#FFC043]">
          <FileCode size={16} weight="bold" className="mx-1.5 inline align-middle" />
          Reonic JSON preview
        </summary>
        <pre className="mb-3 rounded-xl bg-[#04104A] p-2.5 [overflow-wrap:anywhere] text-xs leading-relaxed whitespace-pre-wrap text-[#DCE5FF]">
          {jsonText || (error ? "Export unavailable" : "Loading export…")}
        </pre>
      </details>

      <div className="rounded-2xl border-2 border-[#C7D4F5] bg-white p-3.5">
        <p className="mb-2 text-xs font-extrabold tracking-wider text-[#13288A] uppercase">
          Filled Checklist Summary ({filledItems.length})
        </p>
        <div className="divide-y-2 divide-[#E6ECFF]">
          {filledItems.map((item) => (
            <div key={item.id} className="flex flex-wrap items-start justify-between gap-x-2 gap-y-1 py-2">
              <div className="min-w-0 flex-[1_1_10rem] [overflow-wrap:anywhere]">
                <p className="text-xs font-bold text-[#586A9C]">{item.title}</p>
                <p className="text-sm font-extrabold text-[#071B71]">
                  {valueText(item)}
                </p>
              </div>
              <StatusBadge status={toReviewStatus(item)} compact />
            </div>
          ))}
        </div>
      </div>

    </ReviewSheet>
  );
};
