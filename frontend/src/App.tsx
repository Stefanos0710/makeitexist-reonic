import { useState } from "react";
import { ArrowLeft, Lightning, Palette, FolderOpen } from "@phosphor-icons/react";
import { Button } from "./design-system";
import { DesignSystemShowcase } from "./design-system/DesignSystemShowcase";
import { createDemoVisit, createEmptyVisit } from "./data/mockVisit";
import { ProjectsScreen } from "./screens/ProjectsScreen";
import { ChecklistHomeScreen } from "./screens/ChecklistHomeScreen";
import type { ProjectVisit } from "./types/visit";

type AppView = "projects" | "visit" | "design_system";

export function App() {
  const [visits, setVisits] = useState<ProjectVisit[]>(() => [createDemoVisit()]);
  const [activeVisitId, setActiveVisitId] = useState<string>("visit-weber-demo");
  // Back from the separate voice page (legacy) ("Add to checklist" -> ?mia=<id>): open the visit straight away; it pulls the call in.
  const [view, setView] = useState<AppView>(() =>
    new URLSearchParams(window.location.search).has("mia") ? "visit" : "projects"
  );

  const activeVisit = visits.find((v) => v.id === activeVisitId) ?? visits[0];

  const handleCreateCustomer = (name: string) => {
    const created = createEmptyVisit(name);
    setVisits((prev) => [created, ...prev]);
    setActiveVisitId(created.id);
    setView("visit");
  };

  const handleUpdateActiveVisit = (updater: (prev: ProjectVisit) => ProjectVisit) => {
    setVisits((prev) =>
      prev.map((v) => (v.id === activeVisit.id ? updater(v) : v))
    );
  };

  if (view === "design_system") {
    return (
      <div>
        <div className="sticky top-0 z-50 flex items-center justify-between border-b-2 border-[#1C36AD] bg-[#04104A] px-4 py-2 text-white">
          <Button
            size="sm"
            variant="gold"
            leftIcon={<ArrowLeft size={16} weight="bold" />}
            onClick={() => setView("projects")}
          >
            Back to App Screens
          </Button>
          <span className="text-xs font-extrabold text-[#B7C6F5]">Design System Playground</span>
        </div>
        <DesignSystemShowcase />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#F2F5FC]">
      {/* Sticky Reonic Navy Top Navigation */}
      <header className="sticky top-0 z-30 border-b-2 border-[#1C36AD] bg-[#071B71] text-white shadow-[0_6px_20px_rgba(7,27,113,0.22)]">
        <div className="mx-auto flex max-w-2xl items-center justify-between gap-2 px-4 py-3 sm:px-6">
          <div className="flex min-w-0 items-center gap-2.5">
            {view === "visit" ? (
              <Button
                size="sm"
                variant="onNavyOutline"
                aria-label="Back to projects"
                onClick={() => setView("projects")}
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
                {view === "visit" ? activeVisit.customerName : "Customer Projects"}
              </h1>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {view === "projects" && activeVisit && (
              <Button
                size="sm"
                variant="onNavyOutline"
                leftIcon={<FolderOpen size={16} weight="bold" />}
                onClick={() => setView("visit")}
              >
                Resume
              </Button>
            )}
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

      {view === "projects" ? (
        <ProjectsScreen
          visits={visits}
          onCreateCustomer={handleCreateCustomer}
          onSelectVisit={(id) => {
            setActiveVisitId(id);
            setView("visit");
          }}
        />
      ) : (
        <ChecklistHomeScreen
          visit={activeVisit}
          onUpdateVisit={handleUpdateActiveVisit}
        />
      )}
    </div>
  );
}

export default App;
