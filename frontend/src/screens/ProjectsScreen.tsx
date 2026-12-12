import React, { useEffect, useState } from "react";
import {
  Plus,
  House,
  MapPin,
  ArrowRight,
  CheckCircle,
  Sparkle,
  FolderOpen,
  UserPlus,
  WifiHigh,
  Database,
} from "@phosphor-icons/react";
import { Button, IconBadge, SectionCard, StatusBadge } from "../design-system";
import { copilotApi, type ProjectSummary, type SystemStatus } from "../api/copilotApi";

interface ProjectsScreenProps {
  onCreateCustomer: (name: string, mode: "offline" | "live") => Promise<void>;
  onSelectVisit: (projectId: string) => void;
}

export const ProjectsScreen: React.FC<ProjectsScreenProps> = ({
  onCreateCustomer,
  onSelectVisit,
}) => {
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [status, setStatus] = useState<SystemStatus | null>(null);
  const [creating, setCreating] = useState(false);
  const [customerName, setCustomerName] = useState("");
  const [mode, setMode] = useState<"live" | "offline">("live");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refresh = () => {
    copilotApi.listProjects().then(setProjects).catch(() => {});
    copilotApi
      .systemStatus()
      .then((s) => {
        setStatus(s);
        setMode(s.default_mode);
      })
      .catch(() => {});
  };

  useEffect(refresh, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!customerName.trim() || busy) return;
    setBusy(true);
    setError(null);
    try {
      await onCreateCustomer(customerName.trim(), mode);
      setCustomerName("");
      setCreating(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create project");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-2xl space-y-5 px-4 py-6 sm:px-6">
      {/* Reonic Navy Hero */}
      <SectionCard
        surface="navy"
        eyebrow="Reonic Field Copilot"
        title="Customer Site Visits"
        subtitle="Non-blocking capture across Roof 3D, Electrical OCR, Maps + LoD2, and Voice + Mia."
        icon={<Sparkle size={24} weight="bold" />}
        progressText={status?.openai_configured ? "AI Ready" : "Offline Mode"}
      >
        {error && (
          <p className="mb-3 rounded-xl border-2 border-[#F8B4B4] bg-[#FEE8E8] px-3 py-2 text-xs font-extrabold text-[#991B1B]">
            {error}
          </p>
        )}

        {!creating ? (
          <div className="space-y-3">
            <Button
              variant="gold"
              size="lg"
              fullWidth
              leftIcon={<Plus size={22} weight="bold" />}
              onClick={() => setCreating(true)}
            >
              Create New Customer
            </Button>

            {/* Quick Mode Selector Pills */}
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border-2 border-[#2A42B0] bg-[#13288A] px-3 py-2">
              <span className="text-[11px] font-extrabold text-[#B7C6F5] uppercase">
                Pipeline Mode
              </span>
              <div className="flex gap-1.5">
                <button
                  type="button"
                  disabled={!status?.openai_configured}
                  onClick={() => setMode("live")}
                  className={`inline-flex cursor-pointer items-center gap-1 rounded-xl border-2 px-2.5 py-1 text-xs font-extrabold transition disabled:cursor-not-allowed disabled:opacity-45 ${
                    mode === "live"
                      ? "border-[#D4920E] bg-[#FFC043] text-[#071B71]"
                      : "border-[#2D48C4] bg-[#071B71] text-white"
                  }`}
                >
                  <WifiHigh size={14} weight="bold" />
                  <span>Live AI</span>
                </button>
                <button
                  type="button"
                  onClick={() => setMode("offline")}
                  className={`inline-flex cursor-pointer items-center gap-1 rounded-xl border-2 px-2.5 py-1 text-xs font-extrabold transition ${
                    mode === "offline"
                      ? "border-[#D4920E] bg-[#FFC043] text-[#071B71]"
                      : "border-[#2D48C4] bg-[#071B71] text-white"
                  }`}
                >
                  <Database size={14} weight="bold" />
                  <span>Offline Demo</span>
                </button>
              </div>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-3">
            <label className="block text-xs font-extrabold tracking-wider text-[#FFC043] uppercase">
              Customer / Family Name
            </label>
            <input
              autoFocus
              value={customerName}
              onChange={(e) => setCustomerName(e.target.value)}
              placeholder="e.g. Family Weber"
              className="h-13 w-full rounded-2xl border-2 border-[#314BC2] bg-[#13288A] px-4 text-base font-extrabold text-white placeholder-[#8FA4E8] outline-none focus:border-[#FFC043]"
            />
            <div className="flex gap-2.5">
              <Button
                type="button"
                variant="onNavyOutline"
                size="md"
                onClick={() => setCreating(false)}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                variant="gold"
                size="md"
                fullWidth
                leftIcon={<UserPlus size={20} weight="bold" />}
                disabled={!customerName.trim() || busy}
              >
                {busy ? "Creating…" : "Create Empty Checklist"}
              </Button>
            </div>
          </form>
        )}
      </SectionCard>

      {/* Active Projects List */}
      <SectionCard
        eyebrow="Active Workspace"
        title="Projects"
        subtitle={
          projects.length
            ? "Tap any project to continue capture & review."
            : "Create your first customer above to start a site visit."
        }
        icon={<FolderOpen size={24} weight="bold" />}
        iconTone="navy"
      >
        {projects.length === 0 ? (
          <div className="flex flex-col items-center rounded-2xl border-2 border-dashed border-[#C7D4F5] bg-[#F8FAFF] p-6 text-center">
            <Button
              variant="primary"
              size="md"
              leftIcon={<Plus size={18} weight="bold" />}
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                try {
                  await onCreateCustomer("Family Weber", mode);
                } finally {
                  setBusy(false);
                }
              }}
            >
              Quick Start: Family Weber
            </Button>
          </div>
        ) : (
          <div className="space-y-3">
            {projects.map((p) => {
              const pct = p.total ? Math.round((p.filled / p.total) * 100) : 0;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => onSelectVisit(p.id)}
                  className="reonic-tactile flex w-full cursor-pointer items-center justify-between gap-3 rounded-2xl border-2 border-[#C7D4F5] border-b-[4px] bg-white p-3.5 text-left hover:bg-[#F7F9FF] active:border-b-2"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <IconBadge tone={p.finished ? "confirmed" : "softBlue"} size="md">
                      {p.finished ? (
                        <CheckCircle size={24} weight="bold" />
                      ) : (
                        <House size={24} weight="bold" />
                      )}
                    </IconBadge>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="truncate text-base font-extrabold text-[#071B71]">
                          {p.name}
                        </span>
                        {p.finished ? (
                          <StatusBadge status="human_confirmed" compact label="Finished" />
                        ) : p.conflicts > 0 ? (
                          <StatusBadge
                            status="conflict"
                            compact
                            label={`${p.conflicts} conflict`}
                          />
                        ) : p.filled > 0 ? (
                          <StatusBadge
                            status="ai_preliminary"
                            compact
                            label={`${p.filled}/${p.total}`}
                          />
                        ) : (
                          <StatusBadge status="missing" compact label="Empty" />
                        )}
                      </div>
                      <p className="mt-1 flex items-center gap-1 truncate text-xs font-semibold text-[#586A9C]">
                        <MapPin size={14} weight="bold" />
                        <span>{p.address || "No address pinned yet"}</span>
                      </p>
                      <div className="mt-2 h-2 w-40 overflow-hidden rounded-full bg-[#E6ECFF]">
                        <div
                          className={`h-full rounded-full transition-all ${
                            p.finished ? "bg-[#16A34A]" : "bg-[#13288A]"
                          }`}
                          style={{ width: `${Math.max(4, pct)}%` }}
                        />
                      </div>
                    </div>
                  </div>

                  <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border-2 border-[#C7D4F5] bg-[#F2F5FC] text-[#071B71]">
                    <ArrowRight size={18} weight="bold" />
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </SectionCard>
    </div>
  );
};
