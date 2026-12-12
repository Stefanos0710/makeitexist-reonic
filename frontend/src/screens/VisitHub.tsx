import { CaretRight, CheckCircle, Fire, Lightning, ListChecks, MapPin, Sun, Thermometer } from "@phosphor-icons/react";
import type { ProjectState, SectionId } from "../api/copilotApi";
import { ChecklistProgress } from "../components/ChecklistProgress";
import type { VisitSection } from "../visitWorkflow";
import { sectionSummaries } from "../visitPresentation";

const visuals = {
  address: { icon: MapPin, color: "bg-blue-soft text-link" },
  customer: { icon: ListChecks, color: "bg-violet-100 text-violet-800" },
  roof: { icon: Sun, color: "bg-amber-soft text-amber" },
  electrical: { icon: Lightning, color: "bg-red-soft text-red" },
  heating: { icon: Fire, color: "bg-orange-100 text-orange-800" },
  placement: { icon: Thermometer, color: "bg-teal-100 text-teal-800" },
};

interface VisitHubProps {
  project: ProjectState;
  sections: VisitSection[];
  onOpenSection: (id: SectionId) => void;
}

export function VisitHub({ project, sections, onOpenSection }: VisitHubProps) {
  const dossier = project.site_dossier;
  return (
    <main className="mx-auto flex min-h-fit w-full max-w-[42rem] flex-1 flex-col gap-2 px-[var(--app-gutter)] pt-2 pb-[calc(max(0.875rem,env(safe-area-inset-bottom))+4rem)]">
      <iframe key={dossier?.address ?? project.metadata.address} src={`/api/projects/${project.id}/view3d?preview=1`}
        title="Fixed 3D property preview" tabIndex={-1} className="pointer-events-none block h-0 min-h-60 max-h-[28rem] w-full flex-1 border-0" />
      <section aria-labelledby="guided-sections" className="shrink-0">
        <h2 id="guided-sections" className="mb-1.5 px-1 text-sm font-semibold tracking-tight sm:text-base">To-dos</h2>
        <ol className="overflow-hidden rounded-panel border border-line bg-paper">
          {sections.map((section, index) => {
            const { icon: Icon, color } = visuals[section.id];
            return (
              <li key={section.id} className="border-b border-line last:border-b-0">
                <button type="button" onClick={() => onOpenSection(section.id)}
                  className="reonic-interactive grid min-h-[clamp(3.25rem,8.6dvh,4rem)] w-full grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2.5 px-3 py-1.5 text-left hover:bg-canvas focus-visible:-outline-offset-2 sm:gap-3 sm:px-4">
                  <span className={`grid size-9 shrink-0 place-items-center rounded-[10px] ${color}`}><Icon size={18} /></span>
                  <span className="min-w-0">
                    <span className="block text-sm leading-tight font-semibold wrap-anywhere">{index + 1}. {section.title}</span>
                    {section.conflicts > 0 && <span className="mt-0.5 block text-xs font-medium text-red-deep">
                      {section.conflicts} {section.conflicts === 1 ? "conflict" : "conflicts"}
                    </span>}
                    {section.lena > 0 ? <span className="mt-0.5 block text-xs text-link">Lena · {section.lena} to review</span>
                      : section.deferred > 0 ? <span className="mt-0.5 block text-xs text-amber">{section.deferred} for follow-up</span>
                      : <span className="mt-0.5 block text-xs leading-snug text-muted">{sectionSummaries[section.id]}</span>}
                  </span>
                  <span className="flex items-center gap-1.5 text-muted">
                    <ChecklistProgress done={section.done} review={section.review} total={section.total} className="w-10 text-center" />
                    {section.complete ? <CheckCircle size={16} className="text-green" /> : <CaretRight size={15} />}
                  </span>
                </button>
              </li>
            );
          })}
        </ol>
      </section>
    </main>
  );
}
