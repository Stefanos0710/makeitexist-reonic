import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  ArrowRight, BellSimple, Camera, CaretLeft, CheckCircle, Clock, House, ImageSquare, ListChecks,
  MapPin, Sparkle, UploadSimple,
} from "@phosphor-icons/react";
import { Button, CalloutBanner, CameraFab, ChecklistRow, ReviewSheet, StatusBadge } from "../design-system";
import {
  copilotApi, extractSuggestion, isHumanVerified, parseConflictChoices, photoUrl, photosOf,
  toReviewStatus, valueText, visitTypeNames, type ApiFlag, type ApiItem, type BatchDelta, type DemoAddress,
  type ProjectState, type SectionId, type VisitType,
} from "../api/copilotApi";
import { CaptureScreen, type CaptureShotPayload } from "../components/CaptureScreen";
import { EngineerExportModal } from "../components/EngineerExportModal";
import { Lod2ViewerModal } from "../components/Lod2ViewerModal";
import { PhotoWithBoxes } from "../components/PhotoWithBoxes";
import { SendLenaSheet } from "../components/SendLenaSheet";
import { SiteRoof3DCard } from "../components/SiteRoof3DCard";
import { Roof3DFieldCard } from "../components/roof/Roof3DFieldCard";
import { completeItem, fileParts, photoSection, roofFieldNames, roofFieldOptions, roofFields, sectionPrompts, visitSections, type RoofField } from "../visitWorkflow";
import { VisitHub } from "./VisitHub";
import { GuideSheet } from "../components/voice/GuideSheet";
import { nextGuideStep, understandReply } from "../components/voice/visitGuide";

interface Props {
  initialProject: ProjectState;
  onBackToProjects: () => void;
  onProjectUpdate?: (next: ProjectState) => void;
}

type CustomerPull = Parameters<typeof copilotApi.pullLena>[1];

function sectionFromUrl(project: ProjectState): SectionId | null {
  const section = location.hash.split("/")[3];
  return project.sections.find((entry) => entry.id === section)?.id ?? null;
}

function photoCanBeExcluded(item: ApiItem, title: string, project: ProjectState) {
  return title === "Roof surfaces not to cover" || (item.title === "Photos of the solar thermal system"
    && project.checklist.items.some((other) => other.title === "Is there a solar thermal system?" && other.value === "No" && isHumanVerified(other)));
}

export function ChecklistHomeScreen({ initialProject, onBackToProjects, onProjectUpdate }: Props) {
  const [project, setProject] = useState(initialProject);
  const latest = useRef(initialProject);
  const [sectionId, setSectionId] = useState(() => sectionFromUrl(initialProject));
  const [capture, setCapture] = useState<{ retakeOf?: string } | null>(null);
  const [recent, setRecent] = useState<BatchDelta | null>(null);
  const [redirect, setRedirect] = useState<SectionId | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [settings, setSettings] = useState(false);
  const [lenaOpen, setLenaOpen] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);
  const [liveGuide, setLiveGuide] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [lod2Open, setLod2Open] = useState(false);
  const [addressDraft, setAddressDraft] = useState(initialProject.metadata.address);
  const [addressOptions, setAddressOptions] = useState<DemoAddress[] | null>(null);
  const [manualAddress, setManualAddress] = useState(false);
  const [assignment, setAssignment] = useState<{ item: ApiItem; part: string } | null>(null);
  const [settingsDraft, setSettingsDraft] = useState(initialProject.metadata);
  const transcriptInput = useRef<HTMLInputElement>(null);
  const busyRef = useRef(false);

  const sections = visitSections(project);
  const current = sections.find((section) => section.id === sectionId);
  const currentIndex = sections.findIndex((section) => section.id === sectionId);
  const guideStep = nextGuideStep(project, current);
  const byId = Object.fromEntries(project.checklist.items.map((item) => [item.id, item]));
  const next = sections.slice(currentIndex + 1).find((section) => !section.complete)
    ?? sections.find((section) => section.id !== sectionId && !section.complete);

  useEffect(() => {
    void copilotApi.systemStatus().then((status) => setLiveGuide(status.guide_live)).catch(() => undefined);
    const visitRoute = () => setSectionId(sectionFromUrl(latest.current));
    window.addEventListener("popstate", visitRoute);
    window.addEventListener("hashchange", visitRoute);
    return () => {
      window.removeEventListener("popstate", visitRoute);
      window.removeEventListener("hashchange", visitRoute);
    };
  }, []);

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [sectionId]);

  function apply(nextProject: ProjectState) {
    if (nextProject.revision < latest.current.revision) return;
    latest.current = nextProject;
    setProject(nextProject);
    onProjectUpdate?.(nextProject);
  }

  function goTo(section: SectionId | null) {
    setSectionId(section);
    if (section !== sectionId) {
      history.pushState(null, "", `#/visit/${project.id}${section ? "/" + section : ""}`);
    }
    setRedirect(null);
    setError("");
  }

  function guideDestination(nextProject: ProjectState, after: SectionId | null) {
    const visit = visitSections(nextProject);
    const index = visit.findIndex((section) => section.id === after);
    const actionable = (section: typeof visit[number]) => section.pending.some((key) => !nextProject.follow_ups.includes(key));
    return visit.slice(index + 1).find(actionable)?.id ?? visit.find(actionable)?.id ?? null;
  }

  function startGuide() {
    setGuideOpen(true);
    if (!current) goTo(guideDestination(latest.current, null));
  }

  async function runGuideCommand(text: string) {
    const section = visitSections(latest.current).find((candidate) => candidate.id === sectionId);
    const step = nextGuideStep(latest.current, section);
    const reply = understandReply(text, step, section?.items);
    if (reply.kind === "next") {
      const destination = guideDestination(latest.current, sectionId);
      if (destination !== sectionId) goTo(destination);
      return true;
    }
    if (reply.kind === "camera" && step.kind === "photo") {
      setCapture({ retakeOf: step.retakeOf });
      return true;
    }
    if (reply.kind === "address") return Boolean(await saveAddress(reply.value));
    if (reply.kind === "defer" && step.kind !== "complete") {
      const keys = step.kind === "review" ? [...(step.items ?? []).map((item) => item.id), ...(step.roof ?? [])]
        : step.kind === "photo" && !step.retakeOf ? [step.items?.[0]?.id ?? step.key] : [step.key];
      return Boolean(await perform("Saving follow-up…", async () => {
        let updated = latest.current;
        for (const key of keys) {
          updated = await copilotApi.followUp(project.id, key, true);
          apply(updated);
        }
        return updated;
      }));
    }
    if (reply.kind === "confirm" && step.kind === "review") {
      return Boolean(await confirmFindings(step.items ?? [], step.roof ?? []));
    }
    if (reply.kind === "edits") {
      return Boolean(await perform("Saving your decisions…", async () => {
        let updated = latest.current;
        for (const { item, value } of reply.edits) {
          updated = await copilotApi.reviewItem(project.id, {
            action: value === undefined ? "confirm" : "override", item_id: item.id, value, expected_version: item.version,
          });
          apply(updated);
        }
        return updated;
      }));
    }
    if (reply.kind === "roof") {
      const choice = roofFieldOptions[reply.field].find((option) => option.toLowerCase() === reply.value.trim().toLowerCase());
      if (choice) return reviewRoof(reply.field, "override", choice);
    }
    return false;
  }

  async function perform<T extends ProjectState>(label: string, operation: () => Promise<T>) {
    if (busyRef.current) return null;
    busyRef.current = true;
    setBusy(label);
    setError("");
    try {
      const updated = await operation();
      apply(updated);
      if (guideOpen && sectionId && guideStep.kind !== "complete" && label !== "Analyzing photo…" && label !== "Checking retake…") {
        const updatedSection = visitSections(updated).find((section) => section.id === sectionId);
        if (nextGuideStep(updated, updatedSection).kind === "complete") {
          const destination = guideDestination(updated, sectionId);
          if (destination !== sectionId) goTo(destination);
        }
      }
      return updated;
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Something went wrong. Try again.");
      if (typeof reason === "object" && reason && "status" in reason && reason.status === 409) {
        try { apply(await copilotApi.getProject(project.id)); } catch { /* Leave the failed action visible. */ }
      }
      return null;
    } finally {
      busyRef.current = false;
      setBusy("");
    }
  }

  function confirmFindings(items: ApiItem[], roof: readonly RoofField[]) {
    return perform("Confirming findings…", async () => {
      let updated = latest.current;
      if (items.length) {
        updated = await copilotApi.confirmItems(project.id, items);
        apply(updated);
      }
      for (const field of roof) {
        updated = await copilotApi.reviewRoofSub(project.id, {
          field, action: "confirm", expected: updated.roof_insights[field],
        });
        apply(updated);
      }
      return updated;
    });
  }

  async function reviewItem(body: Record<string, unknown>, version?: string) {
    const item = typeof body.item_id === "string" ? byId[body.item_id] : undefined;
    return Boolean(await perform("Saving review…", () => copilotApi.reviewItem(project.id, {
      ...body, expected_version: version ?? item?.version,
    })));
  }

  async function reviewRoof(field: RoofField, action: "confirm" | "override", value?: string) {
    return Boolean(await perform("Saving review…", () => copilotApi.reviewRoofSub(project.id, {
      field, action, value, expected: project.roof_insights[field],
    })));
  }

  function defer(key: string) {
    return perform("Saving follow-up…", () => copilotApi.followUp(project.id, key, !latest.current.follow_ups.includes(key)));
  }

  async function saveAddress(address: string, manual = false) {
    const updated = await perform(manual ? "Saving address…" : "Analyzing address…",
      () => copilotApi.setAddress(project.id, address, manual));
    setManualAddress(!updated && !manual);
    if (updated) {
      setAddressDraft(updated.metadata.address);
      setRecent(updated.batch_delta);
    }
    return updated;
  }

  async function capturePhoto(payload: CaptureShotPayload) {
    const origin = sectionId;
    const retake = capture?.retakeOf;
    setCapture(null);
    setRecent(null);
    setRedirect(null);
    const updated = await perform(retake ? "Checking retake…" : "Analyzing photo…",
      () => copilotApi.ingest(project.id, { files: payload.files, demo: payload.demo, voice_note: payload.voice_note, replaces: retake }));
    if (!updated) return null;
    if (updated.upload.rejected.length) {
      setError(updated.upload.rejected.map((file) => `${file.file}: ${file.reason}`).join(" · "));
    } else if (updated.transcript_notice) {
      setError(updated.transcript_notice);
    }
    const batch = updated.batch_delta;
    setRecent(batch);
    if (batch?.source === "photo" || batch?.source === "photos_bulk") {
      const labels = updated.photo_labels.filter((label) => batch.photos.includes(label.file));
      const subject = new Set(labels.map((label) => photoSection(label.category, updated)));
      if (subject.size === 1) {
        const [destination] = subject;
        if (destination && destination !== origin) setRedirect(destination);
      }
    }
    return updated;
  }

  async function submitCustomerAnswers(payload: CustomerPull) {
    return Boolean(await perform("Saving Lena’s answers…", async () => {
      for (let attempt = 0; attempt < 18; attempt += 1) {
        const result = await copilotApi.pullLena(project.id, payload);
        if (!("pending" in result)) {
          setRecent(result.batch_delta);
          return result;
        }
        await new Promise((resolve) => setTimeout(resolve, 1500));
      }
      throw new Error("Lena’s call is still processing. Try retrieving the answers again.");
    }));
  }

  async function submit() {
    const updated = await perform("Submitting visit…", () => copilotApi.finishProject(project.id));
    if (updated) setExportOpen(true);
  }

  function renderFlag(flag: ApiFlag) {
    const retake = flag.code === "retake_photo";
    const file = flag.evidence.find((evidence) => evidence.file)?.file;
    return (
      <div key={flag.key} className="space-y-2">
        <CalloutBanner tone={retake || flag.level !== "high" ? "gold" : "danger"}
          title={retake ? "Photo needs a retake" : flag.text}
          summary={retake ? flag.text : undefined} details={flag.explanation ?? undefined}
          actionLabel={retake && file ? "Retake photo" : flag.append_note ? "Add note & acknowledge" : "Acknowledge"}
          onAction={() => {
            if (retake && file) setCapture({ retakeOf: file });
            else if (flag.append_note) void reviewItem({ action: "append_note", note_item_id: flag.append_note.item_id,
              note_text: flag.append_note.text, flag_key: flag.key });
            else void reviewItem({ action: "acknowledge_flag", flag_key: flag.key });
          }}
          dismissLabel={project.follow_ups.includes(flag.key) ? "Reopen" : "Follow up later"}
          onDismiss={() => { void defer(flag.key); }} />
        {file && (retake || flag.evidence.some((evidence) => evidence.box)) && (
          <PhotoWithBoxes file={file} evidence={flag.evidence} tone={retake ? "gold" : "red"} />
        )}
      </div>
    );
  }

  function renderRow(item: ApiItem) {
    const verified = completeItem(item);
    const deferred = project.follow_ups.includes(item.id);
    const suggestion = extractSuggestion(item);
    const kind = item.type === "Image" ? "image" : item.title === "Customer's date of birth" ? "date"
      : item.type === "Checkbox" || item.type === "Radio" ? "select" : "text";
    const status = toReviewStatus(item);
    const photos = photosOf(item);
    const evidence = [item.note && !item.note.startsWith("No evidence found") ? item.note : undefined,
      ...item.evidence.flatMap((entry) => entry.quote && entry.type !== "rule" ? [entry.quote] : []).slice(0, 2)]
      .filter(Boolean).join(" · ");
    const confirmable = item.status === "filled" && !isHumanVerified(item) && Boolean(valueText(item));
    const onValue = (value: string | string[], version?: string) =>
      reviewItem({ action: "override", item_id: item.id, value }, version);
    const convert = (value: string) => item.type === "Checkbox" ? value.split(", ").filter(Boolean) : value;
    return (
      <div key={item.id} id={`item-${item.id}`} className="scroll-mt-24 space-y-2">
        {item.added_by_lena && (
          <div className="flex items-center gap-1.5 rounded-control bg-blue-soft px-3 py-2 text-sm font-semibold text-link">
            <BellSimple size={16} weight="fill" /> Up for confirmation · Added by Lena
          </div>
        )}
        {item.title === "Tile type" ? (
          <Roof3DFieldCard cardId="tile_type" icon={<House size={18} />} label={item.title}
            options={item.options} value={typeof item.value === "string" ? item.value : undefined}
            status={status} confidence={item.confidence || undefined} evidenceSummary={evidence}
            conflictChoices={parseConflictChoices(item)} onSelect={onValue}
            onConfirm={() => { if (confirmable) void reviewItem({ action: "confirm", item_id: item.id }); }}
            onResolveConflict={onValue} />
        ) : (
          <ChecklistRow icon={item.type === "Image" ? <ImageSquare size={18} /> : <ListChecks size={18} />}
            label={item.title} value={valueText(item)} suggestion={suggestion} inputKind={kind}
            status={verified ? "human_confirmed" : status} version={item.version}
            options={item.options.length ? item.options : undefined} selectedValues={Array.isArray(item.value) ? item.value : undefined}
            editableValue={item.type !== "Image"} evidenceSummary={evidence || undefined}
            dateMax={kind === "date" ? new Date().toISOString().slice(0, 10) : undefined}
            conflictChoices={parseConflictChoices(item)}
            onChangeValue={(value, version) => onValue(convert(value), version)}
            onChangeSelection={item.type === "Checkbox" ? onValue : undefined}
            onResolveConflict={(value) => onValue(convert(value))}
            onConfirm={confirmable ? () => reviewItem({ action: "confirm", item_id: item.id }) : undefined} />
        )}
        {item.type === "Image" && (
          <div className="grid gap-1.5">
            {Object.entries(item.parts).map(([part, label]) => {
              const excluded = project.excluded_parts.includes(part);
              const files = fileParts(item)[part] ?? [];
              return (
                <div key={part} className="flex flex-wrap items-center justify-between gap-1.5 rounded-control border border-line bg-paper px-3 py-1.5">
                  <span className="text-sm">{label} <span className="ml-1 text-xs text-muted">{excluded ? "Not applicable" : files.length ? `${files.length} attached` : "No photo"}</span></span>
                  <div className="flex flex-wrap gap-1">
                    {!excluded && <Button size="sm" variant="ghost" onClick={() => setAssignment({ item, part })}>Use visit photo</Button>}
                    {photoCanBeExcluded(item, label, project) && !files.length && (
                      <Button size="sm" variant="ghost" onClick={() => void perform("Updating photo requirement…",
                        () => copilotApi.assignPhoto(project.id, item.id, part, undefined, !excluded))}>
                        {excluded ? "Restore requirement" : "Not applicable"}
                      </Button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
        {photos.length > 0 && (
          <details className="rounded-control border border-line bg-paper p-2.5">
            <summary className="cursor-pointer text-sm font-medium">View photo evidence</summary>
            <div className="mt-2 grid gap-2 sm:grid-cols-2">{photos.map((file) =>
              <PhotoWithBoxes key={file} file={file} evidence={item.evidence} tone={verified ? "green" : "gold"} />)}</div>
          </details>
        )}
        {!verified && (
          <div className="flex flex-wrap items-center gap-2">
            {deferred && <StatusBadge status="needs_review" label="Follow-up needed" compact />}
            <Button size="sm" variant="ghost" leftIcon={<Clock size={15} />} onClick={() => void defer(item.id)}>
              {deferred ? "Reopen item" : "Follow up later"}
            </Button>
          </div>
        )}
      </div>
    );
  }

  function renderRoofField(field: RoofField) {
    const insight = project.roof_insights[field];
    const verified = insight.review_state === "confirmed_by_user" || insight.review_state === "corrected_by_user";
    return (
      <div key={field} className="space-y-2">
        <Roof3DFieldCard cardId={field} icon={<House size={18} />} label={roofFieldNames[field]}
          options={roofFieldOptions[field]} value={insight.value ?? undefined}
          status={verified ? "human_confirmed" : insight.review_state === "ai_estimate" ? "ai_preliminary" : "needs_review"}
          confidence={insight.confidence || undefined} evidenceSummary={insight.reason}
          onSelect={(value) => reviewRoof(field, "override", value)}
          onConfirm={() => { if (insight.review_state === "ai_estimate") void reviewRoof(field, "confirm"); }} />
        {!verified && <Button size="sm" variant="ghost" onClick={() => void defer(field)}>
          {project.follow_ups.includes(field) ? "Reopen observation" : "Follow up later"}
        </Button>}
      </div>
    );
  }

  const coveredByGuide = new Set(guideOpen && guideStep.kind === "review" ? guideStep.items?.map((item) => item.id) : []);
  const batches = current ? project.review_batches.map((batch) => {
    const items = current.items.filter((item) => batch.affected_item_ids.includes(item.id) && !completeItem(item) && !project.follow_ups.includes(item.id) && !coveredByGuide.has(item.id));
    const flags = current.flags.filter((flag) => batch.new_flags.some((entry) => entry.key === flag.key));
    const roof = current.id === "roof" && batch.review_roof ? roofFields.filter((field) => project.roof_insights[field].review_state === "ai_estimate"
      && !project.follow_ups.includes(field) && !(guideOpen && guideStep.roof?.includes(field))) : [];
    return { batch, items, flags, roof };
  }).filter(({ items, flags, roof }) => items.length || flags.length || roof.length) : [];
  const queuedFlags = new Set(batches.flatMap(({ flags }) => flags.map((flag) => flag.key)));
  const priority = new Set(batches.flatMap(({ items }) => items.map((item) => item.id)));
  const roofObservations = current?.id === "roof" ? roofFields.filter((field) => project.roof_insights[field].review_state) : [];
  const addressExample = (event: FormEvent) => { event.preventDefault(); void saveAddress(addressDraft.trim()); };

  return (
    <>
      <header className="sticky top-0 z-30 border-b border-line bg-paper/95 backdrop-blur-md">
        <div className="mx-auto grid min-h-16 max-w-[var(--app-width)] grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2 px-[var(--app-gutter)]">
          <Button size="sm" variant="ghost" leftIcon={<CaretLeft size={17} />} onClick={current ? () => goTo(null) : onBackToProjects}>
            {current ? "Home" : "Projects"}
          </Button>
          <div className="min-w-0 text-center">
            <p className="text-xs text-muted wrap-anywhere">{current ? project.metadata.name : "Site Visit Copilot"}</p>
            {current && <h1 className="text-sm leading-tight font-semibold wrap-anywhere sm:text-base">{currentIndex + 1}. {current.id === "address" ? "Address Details" : current.title}</h1>}
          </div>
          {current ? <Button size="sm" variant={current.complete ? "primary" : "outline"} rightIcon={<ArrowRight size={17} />}
            onClick={() => goTo(next?.id ?? null)}>Next Step</Button> : <span className="w-16" />}
        </div>
      </header>

      {(error || busy) && (
        <div className="mx-auto grid max-w-[var(--app-width)] gap-2 px-[var(--app-gutter)] pt-3">
          {busy && <p role="status" className="rounded-control border border-blue-line bg-blue-soft p-3 text-sm text-link">{busy}</p>}
          {error && <p role="alert" className="rounded-control border border-red-line bg-red-soft p-3 text-sm text-red-deep wrap-anywhere">{error}</p>}
        </div>
      )}

      {guideOpen && <GuideSheet project={project} step={guideStep} liveAvailable={liveGuide}
        canOpenCamera={!capture && !redirect && !lenaOpen && !exportOpen && !settings && !assignment} busy={Boolean(busy)}
        onClose={() => setGuideOpen(false)} onCamera={() => setCapture({ retakeOf: guideStep.retakeOf })}
        onCommand={runGuideCommand} />}

      {current ? (
        <main className="mx-auto max-w-[58rem] space-y-4 px-[var(--app-gutter)] pt-5 pb-28">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <StatusBadge status={current.complete ? "human_confirmed" : "needs_review"} label={current.complete ? "Section complete" : `${current.done} of ${current.total} complete`} />
                {current.deferred > 0 && <span className="text-xs font-medium text-amber">{current.deferred} marked for follow-up</span>}
              </div>
              <p className="mt-2 text-sm text-muted">{sectionPrompts[current.id]}</p>
            </div>
            {!guideOpen && <Button size="sm" variant="secondary" leftIcon={<Sparkle size={17} />} onClick={startGuide}>Ask Lena</Button>}
          </div>

          {batches.map(({ batch, items, flags, roof }) => {
            const confirmable = items.filter((item) => item.status === "filled" && valueText(item) && !isHumanVerified(item));
            return (
              <section key={batch.batch_id} aria-label="Review new findings" className="space-y-2 rounded-panel border border-blue-line bg-blue-soft p-3 sm:p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="flex items-center gap-2 text-sm font-semibold text-link"><BellSimple size={18} />
                    {batch.source === "lena" ? "Lena’s answers are ready to review" : batch.source === "address" ? "Address lookup findings" : "Review new findings"}
                  </h2>
                  {(confirmable.length > 0 || roof.length > 0) && <Button size="sm" variant="secondary" leftIcon={<CheckCircle size={17} />}
                    disabled={Boolean(busy)} onClick={() => void confirmFindings(confirmable, roof)}>Confirm shown answers</Button>}
                  {(confirmable.length > 0 || roof.length > 0) && <Button size="sm" variant="ghost" disabled={Boolean(busy)}
                    onClick={() => void perform("Keeping estimates for review…", async () => {
                      let updated = latest.current;
                      for (const key of [...confirmable.map((item) => item.id), ...roof]) {
                        updated = await copilotApi.followUp(project.id, key, true);
                        apply(updated);
                      }
                      return updated;
                    })}>Review later</Button>}
                </div>
                <div className="grid gap-1">
                  {items.map((item) => <a key={item.id} href={`#item-${item.id}`} onClick={(event) => {
                    event.preventDefault(); document.getElementById(`item-${item.id}`)?.scrollIntoView();
                  }} className="flex flex-wrap justify-between gap-1 rounded-control bg-paper px-3 py-2 text-sm hover:underline">
                    <span>{item.title}</span><span className="font-semibold">{valueText(item) || (item.status === "conflict" ? "Sources disagree" : "Needs a check")}</span>
                  </a>)}
                  {roof.map((field) => <p key={field} className="rounded-control bg-paper px-3 py-2 text-sm">{roofFieldNames[field]} · {project.roof_insights[field].value}</p>)}
                </div>
                {flags.map(renderFlag)}
              </section>
            );
          })}
          {recent?.photos.length && !redirect && !batches.length && recent.affected_item_ids.length === 0 && recent.new_flags.length === 0
            ? <p role="status" className="rounded-control border border-line bg-paper p-3 text-sm text-muted">Photo saved. Choose it from a checklist photo field if it supports an answer.</p> : null}
          {current.flags.filter((flag) => !queuedFlags.has(flag.key)).map(renderFlag)}

          {current.id === "address" && (
            <section className="grid gap-3 rounded-panel border border-line bg-paper p-4" aria-label="Property address">
              <form className="grid gap-2" onSubmit={addressExample}>
                <label htmlFor="visit-address" className="text-sm font-semibold">Property address</label>
                <input id="visit-address" autoComplete="street-address" value={addressDraft}
                  onChange={(event) => { setAddressDraft(event.target.value); setManualAddress(false); }}
                  placeholder="Street, number, postcode, city" className="min-h-12 rounded-control border border-line bg-well px-3" />
                <div className="flex flex-wrap gap-2">
                  <Button type="submit" size="sm" leftIcon={<MapPin size={17} />} disabled={Boolean(busy) || addressDraft.trim().length < 3}>Pin & analyze</Button>
                  {project.metadata.mode === "offline" && <Button size="sm" variant="outline" onClick={() => {
                    if (addressOptions) setAddressOptions(null);
                    else void copilotApi.demoAddresses().then(setAddressOptions).catch(() => setError("Could not load demo addresses."));
                  }}>Demo addresses</Button>}
                  {manualAddress && <Button size="sm" variant="outline" onClick={() => void saveAddress(addressDraft.trim(), true)}>Use address as entered</Button>}
                  {!project.metadata.address && <Button size="sm" variant="ghost" onClick={() => void defer("address")}>
                    {project.follow_ups.includes("address") ? "Reopen address" : "Follow up later"}
                  </Button>}
                </div>
              </form>
              {addressOptions && <div className="flex flex-wrap gap-2">{addressOptions.filter((option) => option.fixture).map((option) => (
                <Button key={option.address} size="sm" variant="secondary" onClick={() => { setAddressDraft(option.address); setAddressOptions(null); }}>{option.address}</Button>
              ))}</div>}
              {project.metadata.address && <StatusBadge status="human_confirmed" label={project.site_dossier?.mode === "manual" ? "Address entered manually" : "Address saved"} />}
              {project.site_dossier && project.site_dossier.mode !== "manual" && (
                <SiteRoof3DCard projectId={project.id} dossier={project.site_dossier} hideIframe onExpand={() => setLod2Open(true)} />
              )}
            </section>
          )}
          {current.id === "customer" && (
            <div>
              <input ref={transcriptInput} type="file" accept=".json,application/json" hidden onChange={(event) => {
                const file = event.target.files?.[0]; event.target.value = "";
                if (file) void capturePhoto({ files: [file] });
              }} />
              <Button size="sm" variant="outline" leftIcon={<UploadSimple size={17} />} onClick={() => transcriptInput.current?.click()}>Upload transcript</Button>
            </div>
          )}
          <section aria-label={`${current.title} checklist`} className="space-y-3">
            {roofObservations.filter((field) => project.roof_insights[field].review_state === "ai_estimate" || project.roof_insights[field].review_state === "needs_human").map(renderRoofField)}
            {[...current.items].sort((a, b) => Number(completeItem(a)) - Number(completeItem(b))
              || Number(priority.has(b.id)) - Number(priority.has(a.id))).map(renderRow)}
            {roofObservations.filter((field) => project.roof_insights[field].review_state === "confirmed_by_user" || project.roof_insights[field].review_state === "corrected_by_user").map(renderRoofField)}
          </section>
        </main>
      ) : (
        <VisitHub project={project} sections={sections} submitting={Boolean(busy)} onOpenSection={goTo}
          onGuide={startGuide} onLena={() => setLenaOpen(true)}
          onReviewLena={() => goTo(sections.find((section) => section.lena)?.id ?? null)}
          onSettings={() => { setSettingsDraft(project.metadata); setSettings(true); }}
          onSubmit={() => void submit()} onExport={() => setExportOpen(true)} />
      )}

      {current && <CameraFab className="!fixed right-[var(--app-gutter)] bottom-[max(1.25rem,env(safe-area-inset-bottom))] z-40"
        disabled={Boolean(busy)} onClick={() => setCapture({})} />}
      <CaptureScreen open={Boolean(capture)} retakeOf={capture?.retakeOf} onClose={() => setCapture(null)} onShot={(payload) => void capturePhoto(payload)} />

      <ReviewSheet open={Boolean(redirect)} title="This photo belongs in another section"
        onCompactToToast={() => setRedirect(null)}
        footer={redirect && <div className="flex flex-wrap justify-end gap-2">
          <Button size="sm" variant="outline" onClick={() => setRedirect(null)}>Stay here</Button>
          <Button size="sm" rightIcon={<ArrowRight size={17} />} onClick={() => goTo(redirect)}>Open {sections.find((section) => section.id === redirect)?.title}</Button>
        </div>}>
        <p className="text-sm text-subtle">This looks like a photo for {sections.find((section) => section.id === redirect)?.title}. It’s saved there for review.</p>
      </ReviewSheet>

      <ReviewSheet open={settings} title="Visit settings" onCompactToToast={() => setSettings(false)} footer={
        <Button size="sm" disabled={Boolean(busy) || !settingsDraft.name.trim()} onClick={async () => {
          const updated = await perform("Saving visit settings…", () => copilotApi.updateMetadata(project.id, {
            name: settingsDraft.name.trim(), phone: settingsDraft.phone, visit_type: settingsDraft.visit_type,
          }));
          if (updated) setSettings(false);
        }}>Save settings</Button>}>
        <label className="grid gap-1 text-sm font-medium">Customer name
          <input className="min-h-11 rounded-control border border-line bg-well px-3" value={settingsDraft.name}
            onChange={(event) => setSettingsDraft({ ...settingsDraft, name: event.target.value })} />
        </label>
        <label className="grid gap-1 text-sm font-medium">Customer phone
          <input type="tel" className="min-h-11 rounded-control border border-line bg-well px-3" value={settingsDraft.phone}
            onChange={(event) => setSettingsDraft({ ...settingsDraft, phone: event.target.value })} />
        </label>
        <label className="grid gap-1 text-sm font-medium">Visit type
          <select className="min-h-11 rounded-control border border-line bg-well px-3" value={settingsDraft.visit_type}
            onChange={(event) => setSettingsDraft({ ...settingsDraft, visit_type: event.target.value as VisitType })}>
            {Object.entries(visitTypeNames).map(([value, name]) => <option value={value} key={value}>{name}</option>)}
          </select>
        </label>
        {error && <p role="alert" className="text-sm text-red">{error}</p>}
      </ReviewSheet>

      <ReviewSheet open={Boolean(assignment)} title={assignment ? assignment.item.parts[assignment.part] : "Choose a photo"}
        onCompactToToast={() => setAssignment(null)}>
        {error && <p role="alert" className="text-sm text-red">{error}</p>}
        {project.photos.length === 0
          ? <div className="grid gap-2"><p className="text-sm text-muted">Take a photo to add it to this visit.</p><Button size="sm" leftIcon={<Camera size={17} />}
              onClick={() => { setAssignment(null); setCapture({}); }}>Open camera</Button></div>
          : <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              {project.photos.map((file) => <Button key={file} variant="outline" disabled={Boolean(busy)} className="!block overflow-hidden !p-2"
                onClick={async () => {
                  if (!assignment) return;
                  if (await perform("Attaching photo…", () => copilotApi.assignPhoto(project.id, assignment.item.id, assignment.part, file))) setAssignment(null);
                }}>
                <img className="aspect-square w-full rounded-control object-cover" src={photoUrl(file)} alt={file} />
                <span className="mt-1 block truncate text-xs">{project.photo_labels.find((label) => label.file === file)?.category.split("_").join(" ") ?? "Visit photo"}</span>
              </Button>)}
            </div>}
      </ReviewSheet>

      <SendLenaSheet open={lenaOpen} projectId={project.id} onClose={() => setLenaOpen(false)} onSubmitPull={submitCustomerAnswers} />
      <Lod2ViewerModal open={lod2Open} projectId={project.id} dossier={project.site_dossier} onClose={() => setLod2Open(false)} />
      <EngineerExportModal open={exportOpen} project={project} onClose={() => setExportOpen(false)} />
    </>
  );
}
