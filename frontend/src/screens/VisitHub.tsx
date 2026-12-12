import {
  ArrowRight, BellSimple, CaretRight, CheckCircle, FileCode, Fire, Lightning,
  ListChecks, MapPin, PhoneCall, SlidersHorizontal, Sparkle, Sun, Thermometer,
} from "@phosphor-icons/react";
import { Button, StatusBadge } from "../design-system";
import { visitTypeNames, type ProjectState, type SectionId } from "../api/copilotApi";
import { sectionPrompts, type VisitSection } from "../visitWorkflow";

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
  submitting: boolean;
  onOpenSection: (id: SectionId) => void;
  onGuide: () => void;
  onLena: () => void;
  onReviewLena: () => void;
  onSettings: () => void;
  onSubmit: () => void;
  onExport: () => void;
}

export function VisitHub({ project, sections, submitting, onOpenSection, onGuide, onLena, onReviewLena, onSettings, onSubmit, onExport }: VisitHubProps) {
  const complete = sections.filter((section) => section.complete).length;
  const next = sections.find((section) => section.pending.some((key) => !project.follow_ups.includes(key)))
    ?? sections.find((section) => !section.complete);

  return (
    <main className="mx-auto max-w-[var(--app-width)] px-[var(--app-gutter)] pt-7 pb-16 sm:pt-12">
      <div className="mb-7 flex flex-wrap items-end justify-between gap-3 sm:mb-9">
        <div>
          <p className="text-sm font-semibold text-link">{visitTypeNames[project.metadata.visit_type]}</p>
          <h1 className="mt-1 text-[clamp(2rem,4vw,3.8rem)] leading-[1.05] font-bold tracking-[-0.05em] wrap-anywhere">{project.metadata.name}</h1>
          <p className="mt-2 text-sm text-muted">{project.metadata.address || "Address pending"}</p>
        </div>
        <Button size="sm" variant="outline" leftIcon={<SlidersHorizontal size={17} />} onClick={onSettings}>Visit settings</Button>
      </div>
      {project.lena_pending.length > 0 && (
        <div className="mb-5 flex flex-wrap items-center justify-between gap-2 rounded-panel border border-blue-line bg-blue-soft p-3 sm:px-4" role="status">
          <span className="flex items-center gap-2 text-sm font-semibold text-link"><BellSimple size={19} weight="fill" /> {project.lena_pending.length} Lena {project.lena_pending.length === 1 ? "answer" : "answers"} up for confirmation</span>
          <Button size="sm" variant="secondary" onClick={onReviewLena} rightIcon={<ArrowRight size={17} />}>Review answers</Button>
        </div>
      )}
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1.65fr)_minmax(0,1fr)] lg:gap-x-8">
        <section aria-labelledby="guided-sections" className="order-2 lg:col-start-1 lg:row-start-1 lg:row-span-2">
          <div className="mb-2.5 flex flex-wrap items-baseline justify-between gap-2">
            <h2 id="guided-sections" className="text-xl font-semibold tracking-tight">Visit sections</h2>
            <span className="text-sm font-medium tabular-nums text-muted">{complete} of {sections.length} complete</span>
          </div>
          <ol className="overflow-hidden rounded-panel border border-line bg-paper">
            {sections.map((section, index) => {
              const { icon: Icon, color } = visuals[section.id];
              const progress = section.total ? section.done / section.total : 1;
              return (
                <li key={section.id} className="border-b border-line last:border-b-0">
                  <button type="button" onClick={() => onOpenSection(section.id)}
                    className="reonic-interactive grid min-h-[78px] w-full grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 px-3 py-3 text-left hover:bg-canvas focus-visible:-outline-offset-2 sm:gap-4 sm:px-4">
                    <span className={`grid size-11 shrink-0 place-items-center rounded-control ${color}`}><Icon size={23} /></span>
                    <span className="min-w-0">
                      <span className="block leading-tight font-semibold tracking-tight">{index + 1}. {section.title}</span>
                      <span className="mt-1 block text-xs text-muted">
                        {section.complete ? "Complete" : section.lena ? `${section.lena} Lena answers to review`
                          : section.deferred ? `${section.deferred} follow-up${section.deferred === 1 ? "" : "s"}` : sectionPrompts[section.id]}
                      </span>
                    </span>
                    <span className="flex items-center gap-2 text-muted">
                      {section.lena > 0 && <span className="size-2 rounded-full bg-action" aria-label="Lena review pending" />}
                      <span className="w-10 text-center">
                        <span className="block text-xs font-medium tabular-nums">{section.done}/{section.total}</span>
                        <span className="mt-1 block h-1 overflow-hidden rounded-full bg-well" aria-hidden="true">
                          <span className={`block h-full rounded-full ${section.complete ? "bg-green" : "bg-action"}`} style={{ width: `${100 * progress}%` }} />
                        </span>
                      </span>
                      {section.complete ? <CheckCircle size={17} className="text-green" /> : <CaretRight size={17} />}
                    </span>
                  </button>
                </li>
              );
            })}
          </ol>
        </section>
          <section aria-labelledby="lena-heading" className="order-1 rounded-panel border border-blue-line bg-blue-soft p-4 sm:p-5 lg:col-start-2 lg:row-start-1 lg:mt-9">
            <div className="mb-3 flex items-center gap-2.5">
              <span className="grid size-10 shrink-0 place-items-center rounded-control bg-paper text-link"><Sparkle size={23} weight="fill" /></span>
              <div>
                <h2 id="lena-heading" className="text-lg font-semibold tracking-tight">AI Assistant</h2>
                <p className="text-sm text-subtle">Lena guides you through the visit.</p>
              </div>
            </div>
            <div className="grid gap-2">
              <Button leftIcon={<Sparkle size={19} />} onClick={onGuide}>Guide my visit</Button>
              <Button variant="outline" leftIcon={<PhoneCall size={18} />} onClick={onLena}>Follow up with the customer</Button>
            </div>
          </section>
          <section aria-label="Visit handoff" className="order-3 rounded-panel border border-line bg-paper p-4 lg:col-start-2 lg:row-start-2">
            {project.submitted_at && <StatusBadge status={project.finished ? "human_confirmed" : "needs_review"}
              label={project.finished ? "Submitted and complete" : "Submitted with open items"} />}
            <div className="flex flex-wrap gap-2">
              {next && <Button size="sm" variant="outline" onClick={() => onOpenSection(next.id)} rightIcon={<ArrowRight size={17} />}>Continue visit</Button>}
              <Button size="sm" variant="outline" leftIcon={<FileCode size={18} />} onClick={onExport}>Export JSON</Button>
              <Button size="sm" variant="primary" disabled={submitting} onClick={onSubmit}>
                {submitting ? "Working…" : project.submitted_at ? "Submit updated visit" : "Submit visit"}
              </Button>
            </div>
          </section>
      </div>
    </main>
  );
}
