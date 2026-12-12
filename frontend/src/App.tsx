import { useEffect, useState } from "react";
import { ArrowLeft, Lightning } from "@phosphor-icons/react";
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

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [view, activeProject?.id]);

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
    <div className="min-h-dvh bg-[#E2E9F7]">
      <div className="mx-auto min-h-dvh w-full max-w-[440px] bg-[#F2F5FC] sm:border-x-2 sm:border-[#C7D4F5] sm:shadow-[0_12px_48px_rgba(7,27,113,0.16)]">
        {/* Sticky Reonic Navy Top Bar */}
        <header className="sticky top-0 z-30 border-b-2 border-[#1C36AD] bg-[#071B71] text-white shadow-[0_6px_20px_rgba(7,27,113,0.22)]">
          <div className="flex min-w-0 items-center gap-2 px-2.5 py-1.5 sm:px-3.5">
            {view === "visit" ? (
              <Button
                size="sm"
                variant="onNavyOutline"
                aria-label="Back to projects"
                className="size-10 shrink-0 !px-0"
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
              <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white text-[#071B71]">
                <Lightning size={20} weight="bold" />
              </span>
            )}

            <div className="min-w-0">
              <p className="text-[10px] font-extrabold tracking-wider text-[#FFC043] uppercase">
                Reonic Field Copilot
              </p>
              <h1 className="truncate text-sm leading-tight font-extrabold" title={activeProject?.metadata.name}>
                {view === "visit" && activeProject
                  ? activeProject.metadata.name
                  : "Customer Site Visits"}
              </h1>
            </div>
          </div>
        </header>

        {restoreError && <p role="alert" className="p-4 text-sm font-bold text-[#991B1B]">{restoreError}</p>}
        {restoring ? (
          <p role="status" className="p-4 text-sm font-bold text-[#586A9C]">Reopening visit…</p>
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
    </div>
  );
}

export default App;
