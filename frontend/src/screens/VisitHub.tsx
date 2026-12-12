import { CaretRight, CheckCircle, Fire, Lightning, ListChecks, MapPin, Sun, Thermometer } from "@phosphor-icons/react";
import type { SectionId } from "../api/copilotApi";
import type { VisitSection } from "../visitWorkflow";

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
    <main className="mx-auto max-w-[58rem] px-[var(--app-gutter)] py-2 sm:py-4">
      <section aria-labelledby="guided-sections">
        <h2 id="guided-sections" className="sr-only">Visit sections</h2>
        <ol className="overflow-hidden rounded-panel border border-line bg-paper">
          {sections.map((section, index) => {
            const { icon: Icon, color } = visuals[section.id];
            const progress = section.total ? section.done / section.total : 1;
            return (
              <li key={section.id} className="border-b border-line last:border-b-0">
                <button type="button" onClick={() => onOpenSection(section.id)}
                  className="reonic-interactive grid min-h-[3.25rem] w-full grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2.5 px-2.5 py-1 text-left hover:bg-canvas focus-visible:-outline-offset-2 sm:min-h-14 sm:px-3">
                  <span className={`grid size-8 shrink-0 place-items-center rounded-lg ${color}`}><Icon size={18} /></span>
                  <span className="min-w-0">
                    <span className="block text-sm leading-tight font-semibold wrap-anywhere">{index + 1}. {section.title}</span>
                    {section.lena > 0 ? <span className="block text-xs text-link">Lena · {section.lena} to review</span>
                      : section.deferred > 0 ? <span className="block text-xs text-amber">{section.deferred} for follow-up</span> : null}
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
