import { useEffect, useState } from "react";
import { CaretLeft, Lightning } from "@phosphor-icons/react";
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

  const inVisit = view === "visit" && activeProject;
  const inKit = view === "design_system";

  const openProjects = () => {
    setListVersion((v) => v + 1);
    setRestoreError("");
    history.replaceState(null, "", "#/visit");
    setView("projects");
  };

  return (
    <div className="min-h-dvh">
      <header className="sticky top-0 z-30 border-b border-line bg-paper/95 backdrop-blur-md">
        <div className="mx-auto grid min-h-16 w-full max-w-[var(--app-width)] grid-cols-[1fr_auto] items-center gap-2 px-[var(--app-gutter)] sm:min-h-18">
          <div className="flex min-w-0 items-center gap-3">
            {inVisit || inKit ? (
              <Button
                size="sm"
                variant="ghost"
                aria-label={inKit ? "Back to app" : "Back to projects"}
                className="size-11 shrink-0 !px-0"
                onClick={inKit ? () => setView("projects") : openProjects}
              >
                <CaretLeft size={22} />
              </Button>
            ) : (
              <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-[11px] bg-ink text-white">
                <Lightning size={20} weight="fill" />
              </span>
            )}
            <div className="min-w-0 py-2">
              {inVisit ? (
                <>
                  <span className="block text-xs leading-tight text-muted">Site visit</span>
                  <h1 className="mt-0.5 text-lg leading-tight font-semibold tracking-tight wrap-anywhere sm:text-xl">{activeProject.metadata.name}</h1>
                </>
              ) : (
                <span className="text-sm font-semibold tracking-tight sm:text-base">Site Visit Copilot</span>
              )}
            </div>
          </div>
          {!inKit && !inVisit && (
            <Button size="sm" variant="ghost" onClick={() => setView("design_system")}>UI Kit</Button>
          )}
        </div>
      </header>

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
