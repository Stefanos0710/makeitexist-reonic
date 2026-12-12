import React, { useEffect, useId, useState } from "react";
import {
  Plus,
  House,
  MapPin,
  ArrowRight,
  CheckCircle,
  Sparkle,
  FolderOpen,
  UserPlus,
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
  const nameInputId = useId();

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
    <main className="space-y-3 px-2.5 py-3 sm:px-3.5">
      {/* Reonic Navy Hero */}
      <SectionCard
        surface="navy"
        title="Start a site visit"
        icon={<Sparkle size={20} weight="bold" />}
        progressText={status?.openai_configured ? "AI Ready" : "Standard"}
      >
        {error && (
          <p className="mb-3 rounded-xl border-2 border-[#F8B4B4] bg-[#FEE8E8] px-3 py-2 text-xs font-extrabold wrap-anywhere text-[#991B1B]" role="alert">
            {error}
          </p>
        )}

        {!creating ? (
          <Button
            variant="gold"
            size="md"
            fullWidth
            leftIcon={<Plus size={22} weight="bold" />}
            onClick={() => setCreating(true)}
          >
            Create New Customer
          </Button>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-2" onKeyDown={(e) => {
            if (e.key === "Escape" && !busy) setCreating(false);
          }}>
            <label htmlFor={nameInputId} className="block text-xs font-extrabold text-[#FFC043]">
              Customer / Family Name
            </label>
            <input
              id={nameInputId}
              autoFocus
              value={customerName}
              onChange={(e) => setCustomerName(e.target.value)}
              placeholder="e.g. Family Weber"
              className="h-11 w-full rounded-xl border-2 border-[#314BC2] bg-[#13288A] px-3 text-base font-bold text-white placeholder-[#8FA4E8] outline-none focus:border-[#FFC043]"
            />
            <div className="grid grid-cols-[auto_minmax(0,1fr)] gap-2">
              <Button
                type="button"
                variant="onNavyOutline"
                size="sm"
                disabled={busy}
                onClick={() => setCreating(false)}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                variant="gold"
                size="sm"
                fullWidth
                leftIcon={<UserPlus size={16} weight="bold" />}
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
        title="Projects"
        icon={<FolderOpen size={20} weight="bold" />}
        iconTone="navy"
      >
        {projects.length === 0 ? (
          <div className="rounded-xl border-2 border-dashed border-[#C7D4F5] bg-[#F8FAFF] p-4 text-center">
            <p className="text-sm font-extrabold text-[#071B71]">No site visits yet</p>
          </div>
        ) : (
          <div className="space-y-2">
            {projects.map((p) => {
              const pct = p.total ? Math.round((p.filled / p.total) * 100) : 0;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => onSelectVisit(p.id)}
                  className="reonic-tactile grid w-full cursor-pointer grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2 rounded-xl border-2 border-[#C7D4F5] border-b-[4px] bg-white p-2 text-left hover:bg-[#F7F9FF] active:border-b-2"
                >
                  <IconBadge tone={p.finished ? "confirmed" : "softBlue"} size="sm">
                    {p.finished ? (
                      <CheckCircle size={18} weight="bold" />
                    ) : (
                      <House size={18} weight="bold" />
                    )}
                  </IconBadge>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <span className="min-w-0 text-sm leading-snug font-extrabold wrap-anywhere text-[#071B71]">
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
                    <p className="mt-1 flex items-start gap-1 text-xs leading-snug font-semibold text-[#586A9C]">
                      <MapPin size={14} weight="bold" className="shrink-0" />
                      <span className="min-w-0 wrap-anywhere">{p.address || "No address pinned"}</span>
                    </p>
                    <div className="mt-1.5 h-1.5 w-full max-w-40 overflow-hidden rounded-full bg-[#E6ECFF]">
                      <div
                        className={`h-full rounded-full transition-all ${
                          p.finished ? "bg-[#16A34A]" : "bg-[#13288A]"
                        }`}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>

                  <span className="inline-flex size-7 items-center justify-center rounded-lg bg-[#F2F5FC] text-[#071B71]">
                    <ArrowRight size={15} weight="bold" />
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </SectionCard>
    </main>
  );
};
