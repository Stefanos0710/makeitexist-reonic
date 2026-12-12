import { useEffect, useState } from "react";
import { ArrowLeft, Lightning, Palette, Flask } from "@phosphor-icons/react";
import { Button } from "./design-system";
import { DesignSystemShowcase } from "./design-system/DesignSystemShowcase";
import { copilotApi, type ProjectState } from "./api/copilotApi";
import { ProjectsScreen } from "./screens/ProjectsScreen";
import { ChecklistHomeScreen } from "./screens/ChecklistHomeScreen";

type AppView = "projects" | "visit" | "design_system";

export function App() {
  const [restoring, setRestoring] = useState(() => /^#\/visit\/[a-f0-9]+$/.test(location.hash));
  const [restoreError, setRestoreError] = useState("");
  const [activeProject, setActiveProject] = useState<ProjectState | null>(null);
  const [view, setView] = useState<AppView>("projects");
  const [listVersion, setListVersion] = useState(0);

  const handleCreateCustomer = async (name: string, mode: "offline" | "live") => {
    const created = await copilotApi.createProject(name, { mode });
    setActiveProject(created);
    setView("visit");
    history.replaceState(null, "", `#/visit/${created.id}`);
  };

  const handleSelectVisit = async (pid: string) => {
    const loaded = await copilotApi.getProject(pid);
    setActiveProject(loaded);
    setView("visit");
    history.replaceState(null, "", `#/visit/${loaded.id}`);
  };

  useEffect(() => {
    const pid = /^#\/visit\/([a-f0-9]+)$/.exec(location.hash)?.[1];
    if (!pid) return;
    let active = true;
    copilotApi.getProject(pid).then((project) => {
      if (active) {
        setActiveProject(project);
        setView("visit");
      }
    }).catch(() => {
      if (active) setRestoreError("Could not reopen this visit. Choose it from Projects to retry.");
    }).finally(() => {
      if (active) setRestoring(false);
    });
    return () => { active = false; };
  }, []);

  if (view === "design_system") {
    return (
      <div>
        <div className="sticky top-0 z-50 flex items-center justify-between border-b-2 border-[#1C36AD] bg-[#04104A] px-4 py-2 text-white">
          <Button
            size="sm"
            variant="gold"
            leftIcon={<ArrowLeft size={16} weight="bold" />}
            onClick={() => setView(activeProject ? "visit" : "projects")}
          >
            Back to App
          </Button>
          <span className="text-xs font-extrabold text-[#B7C6F5]">Design System Kit</span>
        </div>
        <DesignSystemShowcase />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#F2F5FC]">
      {/* Sticky Reonic Navy Top Bar */}
      <header className="sticky top-0 z-30 border-b-2 border-[#1C36AD] bg-[#071B71] text-white shadow-[0_6px_20px_rgba(7,27,113,0.22)]">
        <div className="mx-auto flex max-w-2xl items-center justify-between gap-2 px-4 py-3 sm:px-6">
          <div className="flex min-w-0 items-center gap-2.5">
            {view === "visit" ? (
              <Button
                size="sm"
                variant="onNavyOutline"
                aria-label="Back to projects"
                onClick={() => {
                  setListVersion((v) => v + 1);
                  setRestoreError("");
                  history.replaceState(null, "", "#/visit");
                  setView("projects");
                }}
              >
                <ArrowLeft size={18} weight="bold" />
              </Button>
            ) : (
              <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white text-[#071B71]">
                <Lightning size={22} weight="bold" />
              </span>
            )}

            <div className="min-w-0">
              <p className="text-[10px] font-extrabold tracking-wider text-[#FFC043] uppercase">
                Reonic Site Visit Copilot
              </p>
              <h1 className="truncate text-sm leading-tight font-extrabold sm:text-base">
                {view === "visit" && activeProject
                  ? `${activeProject.metadata.name} · ${activeProject.metadata.mode === "live" ? "Live AI" : "Offline"}`
                  : "Customer Projects"}
              </h1>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            <a
              href="http://127.0.0.1:8001"
              target="_blank"
              rel="noreferrer"
              title="Open Pipeline Agent Lab (run python -m copilot.lab --port 8001)"
              className="hidden items-center gap-1 rounded-xl border-2 border-[#314BC2] bg-[#13288A] px-2.5 py-1.5 text-xs font-extrabold text-white hover:bg-[#1C36AD] sm:inline-flex"
            >
              <Flask size={15} weight="bold" />
              <span>Lab</span>
            </a>
            <Button
              size="sm"
              variant="onNavyOutline"
              leftIcon={<Palette size={16} weight="bold" />}
              onClick={() => setView("design_system")}
            >
              UI Kit
            </Button>
          </div>
        </div>
      </header>

      {restoreError && <p role="alert" className="mx-auto max-w-2xl p-4 text-sm">{restoreError}</p>}
      {restoring ? (
        <p role="status" className="mx-auto max-w-2xl p-4 text-sm">Reopening visit…</p>
      ) : view === "projects" || !activeProject ? (
        <ProjectsScreen
          key={listVersion}
          onCreateCustomer={handleCreateCustomer}
          onSelectVisit={handleSelectVisit}
        />
      ) : (
        <ChecklistHomeScreen
          key={activeProject.id}
          initialProject={activeProject}
          onProjectUpdate={(next) => setActiveProject((current) =>
            current?.id === next.id && current.revision <= next.revision ? next : current
          )}
        />
      )}
    </div>
  );
}

export default App;
