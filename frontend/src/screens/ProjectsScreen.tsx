import React, { useEffect, useId, useState } from "react";
import { CaretRight, CheckCircle, FolderOpen, House, MapPin, Plus } from "@phosphor-icons/react";
import { Button, IconBadge, StatusBadge } from "../design-system";
import { copilotApi, type ProjectSummary, type VisitType, visitTypeNames } from "../api/copilotApi";

interface ProjectsScreenProps {
  onCreateCustomer: (name: string, mode: "offline" | "live", visitType: VisitType) => Promise<void>;
  onSelectVisit: (projectId: string) => Promise<void>;
}

export const ProjectsScreen: React.FC<ProjectsScreenProps> = ({ onCreateCustomer, onSelectVisit }) => {
  const [projects, setProjects] = useState<ProjectSummary[] | null>(null);
  const [mode, setMode] = useState<"live" | "offline" | null>(null);
  const [creating, setCreating] = useState(false);
  const [customerName, setCustomerName] = useState("");
  const [visitType, setVisitType] = useState<VisitType | null>(null);
  const [busy, setBusy] = useState(false);
  const [opening, setOpening] = useState<string | null>(null);
  const [loadError, setLoadError] = useState("");
  const [error, setError] = useState("");
  const nameInputId = useId();

  const refresh = () => {
    setLoadError("");
    copilotApi.listProjects().then(setProjects).catch(() => setLoadError("Could not load site visits."));
    copilotApi.systemStatus().then((status) => setMode(status.default_mode)).catch(() => setMode("offline"));
  };

  useEffect(refresh, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!customerName.trim() || busy || !mode || !visitType) return;
    setBusy(true);
    setError("");
    try {
      await onCreateCustomer(customerName.trim(), mode, visitType);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create the visit.");
    } finally {
      setBusy(false);
    }
  };

  const openVisit = async (id: string) => {
    setOpening(id);
    setError("");
    try {
      await onSelectVisit(id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not open the visit.");
    } finally {
      setOpening(null);
    }
  };

  return (
    <main className="mx-auto grid max-w-[var(--app-width)] gap-7 px-[var(--app-gutter)] pt-8 pb-12 sm:pt-12 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.35fr)] lg:gap-16 lg:pt-20">
      <section aria-labelledby="projects-title" className="min-w-0">
        <h1 id="projects-title" className="text-[clamp(2.5rem,5.1vw,4.5rem)] leading-[0.98] font-bold tracking-[-0.06em]">
          Customer<br className="hidden lg:block" /> site visits
        </h1>
        <p className="mt-3 max-w-[32ch] text-base leading-relaxed text-muted sm:mt-4 sm:text-lg">
          Capture photos, review findings, and prepare the engineer handoff.
        </p>

        {!creating ? (
          <Button
            size="lg"
            leftIcon={<Plus size={21} />}
            onClick={() => { setError(""); setCreating(true); }}
            className="mt-5 sm:mt-7"
          >
            Create New Customer
          </Button>
        ) : (
          <form
            onSubmit={handleSubmit}
            className="mt-5 space-y-3 rounded-panel border border-line bg-paper p-4 sm:mt-7"
            onKeyDown={(e) => {
              if (e.key === "Escape" && !busy) {
                setCreating(false);
                setError("");
              }
            }}
          >
            <label htmlFor={nameInputId} className="block text-sm font-semibold">Customer / family name</label>
            <input
              id={nameInputId}
              autoFocus
              value={customerName}
              onChange={(e) => setCustomerName(e.target.value)}
              placeholder="e.g. Family Weber"
              className="min-h-12 w-full rounded-control border border-line bg-well px-3 text-base placeholder:text-muted"
            />
            <fieldset>
              <legend className="mb-1.5 text-sm font-semibold">Visit type</legend>
              <div className="flex flex-wrap gap-2">
                {(Object.keys(visitTypeNames) as VisitType[]).map((type) => (
                  <Button key={type} size="sm" variant={visitType === type ? "primary" : "outline"}
                    aria-pressed={visitType === type} onClick={() => setVisitType(type)}>{visitTypeNames[type]}</Button>
                ))}
              </div>
            </fieldset>
            <div className="flex flex-wrap justify-end gap-2">
              <Button variant="ghost" size="sm" disabled={busy} onClick={() => { setCreating(false); setError(""); }}>
                Cancel
              </Button>
              <Button type="submit" size="sm" disabled={!customerName.trim() || busy || !mode || !visitType}>
                {busy ? "Creating…" : "Create visit"}
              </Button>
            </div>
          </form>
        )}
        {error && <p role="alert" className="mt-3 rounded-control bg-red-soft p-3 text-sm wrap-anywhere text-red-deep">{error}</p>}
      </section>

      <section aria-labelledby="project-list-title" className="min-w-0">
        <div className="mb-3 flex items-baseline justify-between gap-3 sm:mb-4">
          <h2 id="project-list-title" className="text-xl font-semibold tracking-tight sm:text-2xl">Projects</h2>
          {projects && projects.length > 0 && (
            <span className="text-sm tabular-nums text-muted">{projects.length} {projects.length === 1 ? "visit" : "visits"}</span>
          )}
        </div>
        {loadError ? (
          <div className="rounded-panel border border-line bg-paper p-4 text-sm">
            <p role="alert" className="mb-2 text-red-deep">{loadError}</p>
            <Button variant="outline" size="sm" onClick={refresh}>Retry</Button>
          </div>
        ) : projects === null ? (
          <p role="status" className="rounded-panel border border-line bg-paper p-4 text-sm text-muted">Loading visits…</p>
        ) : projects.length === 0 ? (
          <div className="flex items-center gap-3 rounded-panel border border-dashed border-line-strong bg-paper p-4 sm:p-5">
            <IconBadge><FolderOpen size={22} /></IconBadge>
            <p className="text-sm font-medium text-muted">No site visits yet.</p>
          </div>
        ) : (
          <ul className="overflow-hidden rounded-panel border border-line bg-paper">
            {projects.map((project) => {
              const progress = project.total ? Math.round((project.verified / project.total) * 100) : 0;
              return (
                <li key={project.id} className="border-b border-line last:border-b-0">
                  <button
                    type="button"
                    disabled={opening !== null}
                    aria-busy={opening === project.id}
                    onClick={() => void openVisit(project.id)}
                    className="reonic-interactive grid w-full cursor-pointer grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 px-3 py-3.5 text-left hover:bg-canvas focus-visible:-outline-offset-2 disabled:cursor-wait sm:gap-4 sm:px-4"
                  >
                    <IconBadge tone={project.finished ? "confirmed" : "neutral"}>
                      {project.finished ? <CheckCircle size={21} /> : <House size={21} />}
                    </IconBadge>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        <span className="text-base leading-snug font-semibold tracking-tight wrap-anywhere">{project.name}</span>
                        {project.lena_pending > 0 && (
                          <StatusBadge status="transcript_preliminary" compact label={`Lena · ${project.lena_pending} to review`} />
                        )}
                        {project.finished ? (
                          <StatusBadge status="human_confirmed" compact label="Finished" />
                        ) : project.submitted_at ? (
                          <StatusBadge status="needs_review" compact label="Submitted with open items" />
                        ) : project.conflicts > 0 ? (
                          <StatusBadge status="conflict" compact label={`${project.conflicts} ${project.conflicts === 1 ? "conflict" : "conflicts"}`} />
                        ) : null}
                      </div>
                      <p className="mt-0.5 flex items-start gap-1 text-[13px] leading-snug text-muted">
                        <MapPin size={14} className="mt-0.5 shrink-0" />
                        <span className="wrap-anywhere">{visitTypeNames[project.visit_type]} · {project.address || "Address pending"}</span>
                      </p>
                    </div>
                    <div className="flex items-center gap-2.5 text-muted">
                      <span className="w-12 text-center">
                        <span className="block text-xs font-medium tabular-nums">{project.verified}/{project.total}</span>
                        <span className="mt-1.5 block h-1 overflow-hidden rounded-full bg-well" aria-hidden="true">
                          <span className={`block h-full rounded-full ${project.finished ? "bg-green" : "bg-action"}`} style={{ width: `${progress}%` }} />
                        </span>
                      </span>
                      <CaretRight size={16} className="shrink-0" />
                    </div>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </main>
  );
};
