import { CaretRight, CheckCircle, Fire, Lightning, ListChecks, MapPin, Sun, Thermometer } from "@phosphor-icons/react";
import type { SectionId } from "../api/copilotApi";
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

export function VisitHub({ sections, onOpenSection }: { sections: VisitSection[]; onOpenSection: (id: SectionId) => void }) {
  return (
    <main className="mx-auto max-w-[58rem] px-[var(--app-gutter)] pt-3 pb-32 sm:pt-5">
      <section aria-labelledby="guided-sections">
        <h2 id="guided-sections" className="sr-only">Visit sections</h2>
        <ol className="overflow-hidden rounded-panel border border-line bg-paper">
          {sections.map((section, index) => {
            const { icon: Icon, color } = visuals[section.id];
            const progress = section.total ? section.done / section.total : 1;
            return (
              <li key={section.id} className="border-b border-line last:border-b-0">
                <button type="button" onClick={() => onOpenSection(section.id)}
                  className="reonic-interactive grid min-h-16 w-full grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 px-3 py-2 text-left hover:bg-canvas focus-visible:-outline-offset-2 sm:min-h-[4.25rem] sm:px-4">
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
                    <span className="w-9 text-center">
                      <span className="block text-xs font-medium tabular-nums" aria-label={`${section.done} of ${section.total} complete`}>{section.done}/{section.total}</span>
                      <span className="mt-0.5 block h-0.5 overflow-hidden rounded-full bg-well" aria-hidden="true">
                        <span className={`block h-full rounded-full ${section.complete ? "bg-green" : "bg-action"}`} style={{ width: `${100 * progress}%` }} />
                      </span>
                    </span>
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
