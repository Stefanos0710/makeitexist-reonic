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

export function downloadVisitJson(projectId: string, data: Record<string, unknown>) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = `reonic-visit-${projectId}.json`;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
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

  return (
    <ReviewSheet
      compact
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
              copied ? <Check size={16} weight="regular" /> : <Copy size={16} weight="regular" />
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
          <Button variant="outline" size="sm" disabled={!exportData} leftIcon={<DownloadSimple size={16} weight="regular" />}
            onClick={() => exportData && downloadVisitJson(project.id, exportData)}>Download JSON</Button>
        </div>
      }
    >
      {error && (
        <div role="alert" className="space-y-2 text-sm">
          <p>{error}</p>
          {!exportData && <Button size="sm" variant="outline" onClick={() => setRequestNumber((n) => n + 1)}>Retry</Button>}
        </div>
      )}
      <div className={`rounded-2xl border p-3.5 ${project.finished ? "border-green-line bg-green-soft" : "border-amber-line bg-amber-soft"}`}>
        <div className="flex items-center gap-2.5">
          <CheckCircle size={22} weight="regular" className={`shrink-0 ${project.finished ? "text-green" : "text-amber"}`} />
          <div>
            <p className={`text-sm font-semibold ${project.finished ? "text-green-deep" : "text-amber"}`}>
              {project.finished ? "Submitted and complete" : project.submitted_at ? "Submitted with open items" : "Export includes open items"}
            </p>
            {exportData && <p className="text-xs font-semibold text-subtle">
              {metrics.filled} filled · {metrics.human_verified_pct}% human-verified · {metrics.ai_estimated_pct}% AI-estimated
            </p>}
          </div>
        </div>
      </div>

      {project.finish_readiness.blocking_sections.length > 0 && (
        <details className="rounded-2xl border border-line bg-paper px-3 text-ink">
          <summary className="cursor-pointer py-3 text-sm font-semibold">Open items in this export</summary>
          <div className="grid gap-2 pb-3 text-sm">
            {project.finish_readiness.blocking_sections.map((section, index) => (
              <div key={`${section.segment}-${index}`}><strong>{section.segment}</strong>
                <ul className="ml-4 list-disc text-muted">{section.reasons.map((reason, i) => <li key={i}>{reason}</li>)}</ul>
              </div>
            ))}
          </div>
        </details>
      )}
      <details className="rounded-2xl border border-line bg-paper px-3 text-ink">
        <summary className="cursor-pointer py-3 text-sm font-semibold text-link">
          <FileCode size={16} weight="regular" className="mx-1.5 inline align-middle" />
          Reonic JSON preview
        </summary>
        <pre className="mb-3 rounded-xl bg-well p-3 text-xs leading-relaxed wrap-anywhere whitespace-pre-wrap text-ink">
          {jsonText || (error ? "Export unavailable" : "Loading export…")}
        </pre>
      </details>

      <div className="rounded-2xl border border-line bg-white p-3.5">
        <p className="mb-2 text-sm font-semibold text-ink">
          Filled Checklist Summary ({filledItems.length})
        </p>
        <div className="divide-y divide-line">
          {filledItems.map((item) => (
            <div key={item.id} className="flex flex-wrap items-start justify-between gap-x-2 gap-y-1 py-2">
              <div className="min-w-0 flex-[1_1_10rem] [overflow-wrap:anywhere]">
                <p className="text-xs font-bold text-muted">{item.title}</p>
                <p className="text-sm font-semibold text-ink">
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
