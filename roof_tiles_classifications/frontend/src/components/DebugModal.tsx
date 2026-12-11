import React, { useState } from "react";
import { Check, Copy, X } from "lucide-react";
import type { ConfirmDecisionsResponse, RoofTileAnalysisResponse } from "../types";

interface DebugModalProps {
  open: boolean;
  onClose: () => void;
  analysis: RoofTileAnalysisResponse | null;
  confirmed: ConfirmDecisionsResponse | null;
}

export const DebugModal: React.FC<DebugModalProps> = ({
  open,
  onClose,
  analysis,
  confirmed,
}) => {
  const [tab, setTab] = useState<"contract" | "trace">("contract");
  const [copied, setCopied] = useState(false);

  if (!open) return null;

  const contractPayload = confirmed
    ? {
        analysis_id: confirmed.analysis_id,
        checklist_items: confirmed.checklist_items,
        flags: confirmed.flags,
        summary_notes: confirmed.summary_notes,
      }
    : analysis
    ? {
        analysis_id: analysis.analysis_id,
        checklist_items: analysis.checklist_items,
        flags: analysis.flags,
      }
    : { status: "No analysis run yet." };

  const tracePayload = analysis?.pipeline_trace ?? {
    status: "No pipeline trace yet.",
  };

  const activeJson = JSON.stringify(
    tab === "contract" ? contractPayload : tracePayload,
    null,
    2
  );

  const handleCopy = async () => {
    await navigator.clipboard.writeText(activeJson);
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs">
      <div className="flex max-h-[85vh] w-full max-w-2xl flex-col overflow-hidden rounded-3xl border-2 border-slate-200 bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setTab("contract")}
              className={`rounded-xl px-3 py-1.5 text-xs font-extrabold ${
                tab === "contract"
                  ? "bg-slate-900 text-white"
                  : "bg-slate-100 text-slate-600 hover:bg-slate-200"
              }`}
            >
              Reonic Shared Contract
            </button>
            <button
              type="button"
              onClick={() => setTab("trace")}
              className={`rounded-xl px-3 py-1.5 text-xs font-extrabold ${
                tab === "trace"
                  ? "bg-slate-900 text-white"
                  : "bg-slate-100 text-slate-600 hover:bg-slate-200"
              }`}
            >
              3-Stage Pipeline Trace
            </button>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-100"
            >
              {copied ? (
                <>
                  <Check className="h-3.5 w-3.5 text-emerald-600" />
                  Copied
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" />
                  Copy
                </>
              )}
            </button>
            <button
              type="button"
              onClick={onClose}
              className="flex h-8 w-8 items-center justify-center rounded-xl bg-slate-100 text-slate-600 hover:bg-slate-200"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <pre className="flex-1 overflow-auto bg-slate-950 p-5 font-mono text-xs leading-relaxed text-emerald-300">
          {activeJson}
        </pre>
      </div>
    </div>
  );
};
