import { useEffect, useState } from "react";
import { CaretLeft, Lightning } from "@phosphor-icons/react";
import { Button } from "./design-system";
import { DesignSystemShowcase } from "./design-system/DesignSystemShowcase";
import { copilotApi, ProjectVersionError, type ProjectState, type VisitType } from "./api/copilotApi";
import { ProjectsScreen } from "./screens/ProjectsScreen";
import { ChecklistHomeScreen } from "./screens/ChecklistHomeScreen";
import { visitWindow } from "./visitWindow";

type AppView = "projects" | "visit" | "design_system";

export function App() {
  const [restoring, setRestoring] = useState(() => /^#\/visit\/[a-f0-9]+(?:\/[a-z_]+)?$/.test(visitWindow.location.hash));
  const [restoreError, setRestoreError] = useState("");
  const [activeProject, setActiveProject] = useState<ProjectState | null>(null);
  const [view, setView] = useState<AppView>("projects");
  const [listVersion, setListVersion] = useState(0);

  const handleCreateCustomer = async (name: string, mode: "offline" | "live", visitType: VisitType) => {
    const created = await copilotApi.createProject(name, { mode, visit_type: visitType });
    setActiveProject(created);
    setView("visit");
    visitWindow.history.replaceState(null, "", `#/visit/${created.id}`);
  };

  const handleSelectVisit = async (pid: string) => {
    const loaded = await copilotApi.getProject(pid);
    setActiveProject(loaded);
    setView("visit");
    visitWindow.history.replaceState(null, "", `#/visit/${loaded.id}`);
  };

  useEffect(() => {
    const pid = /^#\/visit\/([a-f0-9]+)(?:\/[a-z_]+)?$/.exec(visitWindow.location.hash)?.[1];
    if (!pid) return;
    let active = true;
    copilotApi.getProject(pid).then((project) => {
      if (active) {
        setActiveProject(project);
        setView("visit");
      }
    }).catch((error) => {
      if (active) setRestoreError(error instanceof ProjectVersionError
        ? error.message : "Could not reopen this visit. Choose it from Projects to retry.");
    }).finally(() => {
      if (active) setRestoring(false);
    });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [view, activeProject?.id]);

  const inVisit = view === "visit" && activeProject;
  const inKit = view === "design_system";

  const openProjects = () => {
    setListVersion((v) => v + 1);
    setRestoreError("");
    visitWindow.history.replaceState(null, "", "#/visit");
    setView("projects");
  };

  return (
    <div className="min-h-dvh">
      {!inVisit && (
        <header className="sticky top-0 z-30 border-b border-line bg-paper/95 backdrop-blur-md">
          <div className="mx-auto flex min-h-12 w-full max-w-[var(--app-width)] items-center justify-between gap-2 px-[var(--app-gutter)]">
            <div className="flex items-center gap-3">
              {inKit ? (
                <Button size="sm" variant="ghost" aria-label="Back to app" className="size-11 !px-0" onClick={openProjects}>
                  <CaretLeft size={22} />
                </Button>
              ) : (
                <span className="inline-flex size-9 items-center justify-center rounded-[11px] bg-ink text-white">
                  <Lightning size={20} weight="fill" />
                </span>
              )}
              <span className="text-sm font-semibold tracking-tight sm:text-base">Site Visit Copilot</span>
            </div>
            {!inKit && <Button size="sm" variant="ghost" onClick={() => setView("design_system")}>UI Kit</Button>}
          </div>
        </header>
      )}

      {inKit ? <DesignSystemShowcase /> : (
        <>
          {restoreError && <p role="alert" className="mx-auto max-w-[var(--app-width)] px-[var(--app-gutter)] py-4 text-sm text-red-deep">{restoreError}</p>}
          {restoring ? (
            <p role="status" className="mx-auto max-w-[var(--app-width)] px-[var(--app-gutter)] py-4 text-sm text-muted">Reopening visit…</p>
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
              onBackToProjects={openProjects}
              onProjectUpdate={(next) => setActiveProject((current) =>
                current?.id === next.id && current.revision <= next.revision ? next : current
              )}
            />
          )}
        </>
      )}
    </div>
  );
}

export default App;
