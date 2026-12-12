import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import {
  ArrowRight, BellSimple, Camera, CaretDown, CaretLeft, CheckCircle, Clock, FileCode, House, ImageSquare, ListChecks,
  MapPin, PhoneCall, SlidersHorizontal, Sparkle, UploadSimple,
} from "@phosphor-icons/react";
import { Button, CalloutBanner, ChecklistRow, ReviewSheet } from "../design-system";
import {
  copilotApi, extractSuggestion, isHumanVerified, parseConflictChoices, photoUrl, photosOf, RequestError,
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
import { visitWindow } from "../visitWindow";

interface Props {
  initialProject: ProjectState;
  onBackToProjects: () => void;
  onProjectUpdate?: (next: ProjectState) => void;
}

type CustomerPull = Parameters<typeof copilotApi.pullLena>[1];

function sectionFromUrl(project: ProjectState): SectionId | null {
  const section = visitWindow.location.hash.split("/")[3];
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
  const [headerExpanded, setHeaderExpanded] = useState(false);
  const headerPanel = useId();
  const [lenaOpen, setLenaOpen] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);
  const [liveGuide, setLiveGuide] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [lod2Open, setLod2Open] = useState(false);
  const [addressDraft, setAddressDraft] = useState(initialProject.metadata.address);
  const [addressOptions, setAddressOptions] = useState<DemoAddress[] | null>(null);
  const [addressFeedback, setAddressFeedback] = useState<{ message: string; suggestion?: string; lookup: boolean } | null>(null);
  const [addressEditing, setAddressEditing] = useState(false);
  const [roofVisual, setRoofVisual] = useState<RoofField | "tile_type" | null>(null);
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
    visitWindow.addEventListener("popstate", visitRoute);
    visitWindow.addEventListener("hashchange", visitRoute);
    return () => {
      visitWindow.removeEventListener("popstate", visitRoute);
      visitWindow.removeEventListener("hashchange", visitRoute);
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
      visitWindow.history.pushState(null, "", `#/visit/${project.id}${section ? "/" + section : ""}`);
      setHeaderExpanded(false);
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
    setHeaderExpanded(true);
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

  async function perform<T extends ProjectState>(label: string, operation: () => Promise<T>, onError?: (reason: unknown) => void) {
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
      if (onError) onError(reason);
      else setError(reason instanceof Error ? reason.message : "Something went wrong. Try again.");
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
    if (busyRef.current || address.length < 3) return;
    setAddressFeedback(null);
    const updated = await perform(manual ? "Saving address…" : "Analyzing address…",
      () => copilotApi.setAddress(project.id, address, manual), (reason) => {
        if (!manual && reason instanceof RequestError && (reason.status === 422 || reason.status === 503)) {
          const suggestion = reason.addressSuggestion;
          setAddressFeedback({ message: reason.message, suggestion: suggestion !== address ? suggestion : undefined, lookup: true });
          return;
        }
        setAddressFeedback({ message: reason instanceof Error ? reason.message : "Could not save the address. Try again.", lookup: false });
      });
    if (updated) {
      setAddressDraft(updated.metadata.address);
      setAddressEditing(false);
      setAddressOptions(null);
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
      <div key={flag.key} className="space-y-1">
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
          <details className="rounded-control border border-line bg-paper px-2">
            <summary className="min-h-10 cursor-pointer py-2 text-xs font-medium">View flagged photo</summary>
            <PhotoWithBoxes file={file} evidence={flag.evidence} tone={retake ? "gold" : "red"} />
          </details>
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
    const details = (
      <>
        {item.added_by_lena && <p className="text-xs font-medium text-link">Up for confirmation · Added by Lena</p>}
        {item.type === "Image" && (
          <div className="divide-y divide-line">
            {Object.entries(item.parts).map(([part, label]) => {
              const excluded = project.excluded_parts.includes(part);
              const files = fileParts(item)[part] ?? [];
              return (
                <div key={part} className="flex min-h-11 flex-wrap items-center justify-between gap-x-1.5 py-0.5">
                  <span className="min-w-32 flex-1 text-xs">{label} <span className="text-muted">· {excluded ? "Not applicable" : files.length ? `${files.length} attached` : "No photo"}</span></span>
                  <div className="flex flex-wrap gap-1">
                    {!excluded && <Button size="sm" variant="ghost" className="!px-2 !text-xs" onClick={() => setAssignment({ item, part })}>Use visit photo</Button>}
                    {photoCanBeExcluded(item, label, project) && !files.length && (
                      <Button size="sm" variant="ghost" className="!px-2 !text-xs" onClick={() => void perform("Updating photo requirement…",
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
          <details className="rounded-control border border-line p-2">
            <summary className="cursor-pointer text-xs font-medium">View photo evidence</summary>
            <div className="mt-1 grid gap-2 sm:grid-cols-2">{photos.map((file) =>
              <PhotoWithBoxes key={file} file={file} evidence={item.evidence} tone={verified ? "green" : "gold"} />)}</div>
          </details>
        )}
        <div className="flex flex-wrap gap-0.5">
          {item.title === "Tile type" && <Button size="sm" variant="ghost" className="!px-2 !text-xs" onClick={() => setRoofVisual("tile_type")}>Visual tile options</Button>}
          {!verified && <Button size="sm" variant="ghost" className="!px-2 !text-xs" leftIcon={<Clock size={15} />} onClick={() => void defer(item.id)}>
            {deferred ? "Reopen item" : "Follow up later"}
          </Button>}
        </div>
      </>
    );
    return (
      <div key={item.id} id={`item-${item.id}`} className="scroll-mt-14">
        <ChecklistRow compact icon={item.type === "Image" ? <ImageSquare size={18} /> : <ListChecks size={18} />}
          label={item.title} value={valueText(item)} suggestion={suggestion} inputKind={kind}
          status={verified ? "human_confirmed" : status} version={item.version}
          statusLabel={item.added_by_lena ? "Lena · To review" : deferred && !verified ? "Follow-up needed" : undefined}
          options={item.options.length ? item.options : undefined} selectedValues={Array.isArray(item.value) ? item.value : undefined}
          editableValue={item.type !== "Image"} evidenceSummary={evidence || undefined}
          compactDetails={!verified || item.type === "Image" || item.title === "Tile type" ? details : undefined}
          dateMax={kind === "date" ? new Date().toISOString().slice(0, 10) : undefined}
          conflictChoices={parseConflictChoices(item)}
          onChangeValue={(value, version) => onValue(convert(value), version)}
          onChangeSelection={item.type === "Checkbox" ? onValue : undefined}
          onResolveConflict={(value) => onValue(convert(value))}
          onConfirm={confirmable ? () => reviewItem({ action: "confirm", item_id: item.id }) : undefined} />
      </div>
    );
  }

  function renderRoofField(field: RoofField) {
    const insight = project.roof_insights[field];
    const verified = insight.review_state === "confirmed_by_user" || insight.review_state === "corrected_by_user";
    return (
      <ChecklistRow key={field} compact inputKind="select" icon={<House size={18} />} label={roofFieldNames[field]}
        options={roofFieldOptions[field]} value={insight.value ?? undefined}
        status={verified ? "human_confirmed" : insight.review_state === "ai_estimate" ? "ai_preliminary" : "needs_review"}
        statusLabel={project.follow_ups.includes(field) && !verified ? "Follow-up needed" : undefined}
        confidence={insight.confidence || undefined} evidenceSummary={insight.reason}
        onChangeValue={(value) => reviewRoof(field, "override", value)}
        onConfirm={insight.review_state === "ai_estimate" ? () => void reviewRoof(field, "confirm") : undefined}
        compactDetails={<div className="flex flex-wrap gap-0.5">
          <Button size="sm" variant="ghost" className="!px-2 !text-xs" onClick={() => setRoofVisual(field)}>Visual options</Button>
          {!verified && <Button size="sm" variant="ghost" className="!px-2 !text-xs" onClick={() => void defer(field)}>
            {project.follow_ups.includes(field) ? "Reopen observation" : "Follow up later"}
          </Button>}
        </div>} />
    );
  }

  function renderRoofVisual() {
    if (!roofVisual) return null;
    if (roofVisual === "tile_type") {
      const tile = project.checklist.items.find((item) => item.title === "Tile type");
      if (!tile) return null;
      const save = async (value?: string) => {
        if (await reviewItem({ action: value ? "override" : "confirm", item_id: tile.id, value })) setRoofVisual(null);
      };
      return <Roof3DFieldCard cardId="tile_type" icon={<House size={18} />} label={tile.title}
        options={tile.options} value={typeof tile.value === "string" ? tile.value : undefined}
        status={toReviewStatus(tile)} confidence={tile.confidence || undefined} conflictChoices={parseConflictChoices(tile)}
        onSelect={(value) => void save(value)} onConfirm={() => void save()} onResolveConflict={(value) => void save(value)} />;
    }
    const field = roofVisual;
    const insight = project.roof_insights[field];
    const verified = insight.review_state === "confirmed_by_user" || insight.review_state === "corrected_by_user";
    const save = async (value?: string) => {
      if (await reviewRoof(field, value ? "override" : "confirm", value)) setRoofVisual(null);
    };
    return <Roof3DFieldCard cardId={field} icon={<House size={18} />} label={roofFieldNames[field]}
      options={roofFieldOptions[field]} value={insight.value ?? undefined}
      status={verified ? "human_confirmed" : insight.review_state === "ai_estimate" ? "ai_preliminary" : "needs_review"}
      confidence={insight.confidence || undefined} evidenceSummary={insight.reason}
      onSelect={(value) => void save(value)} onConfirm={() => { if (insight.review_state === "ai_estimate") void save(); }} />;
  }

  const coveredByGuide = new Set(guideOpen && headerExpanded && guideStep.kind === "review" ? guideStep.items?.map((item) => item.id) : []);
  const batches = current ? project.review_batches.map((batch) => {
    const items = current.items.filter((item) => batch.affected_item_ids.includes(item.id) && !completeItem(item) && !project.follow_ups.includes(item.id) && !coveredByGuide.has(item.id));
    const flags = current.flags.filter((flag) => batch.new_flags.some((entry) => entry.key === flag.key));
    const roof = current.id === "roof" && batch.review_roof ? roofFields.filter((field) => project.roof_insights[field].review_state === "ai_estimate"
      && !project.follow_ups.includes(field) && !(guideOpen && headerExpanded && guideStep.roof?.includes(field))) : [];
    return { batch, items, flags, roof };
  }).filter(({ items, flags, roof }) => items.length || flags.length || roof.length) : [];
  const queuedFlags = new Set(batches.flatMap(({ flags }) => flags.map((flag) => flag.key)));
  const priority = new Set(batches.flatMap(({ items }) => items.map((item) => item.id)));
  const roofObservations = current?.id === "roof" ? roofFields.filter((field) => project.roof_insights[field].review_state) : [];
  const submitAddress = (event: FormEvent) => { event.preventDefault(); void saveAddress(addressDraft.trim()); };
  const addressDisabled = Boolean(busy) || addressDraft.trim().length < 3;
  const suggestedAddress = addressFeedback?.suggestion;

  return (
    <>
      {headerExpanded && <div className="fixed inset-0 z-30 bg-ink/15" onClick={() => setHeaderExpanded(false)} aria-hidden="true" />}
      <header className="sticky top-0 z-40 border-b border-line bg-paper/95 backdrop-blur-md"
        onKeyDown={(event) => {
          if (event.key === "Escape" && headerExpanded) {
            event.preventDefault();
            setHeaderExpanded(false);
            document.getElementById(`${headerPanel}-toggle`)?.focus();
          }
        }}>
        <div className="relative mx-auto flex min-h-12 max-w-[var(--app-width)] items-center gap-0.5 px-2 sm:gap-1 sm:px-[var(--app-gutter)]">
          <Button size="sm" variant="ghost" aria-label={current ? "Home" : "Projects"} title={current ? "Home" : "Projects"}
            className="size-11 shrink-0 !px-0" onClick={current ? () => goTo(null) : onBackToProjects}>
            <CaretLeft size={18} />
          </Button>
          <h1 className="min-w-0 flex-1">
            <button type="button" id={`${headerPanel}-toggle`} aria-expanded={headerExpanded} aria-controls={headerPanel}
              aria-label={`${current ? `${currentIndex + 1}. ${current.title}` : project.metadata.name}, visit controls`}
              onClick={() => setHeaderExpanded(!headerExpanded)}
              className="reonic-interactive flex min-h-11 w-full min-w-0 items-center gap-1.5 rounded-control px-1 text-left hover:bg-well sm:px-2">
              <span className="min-w-0 truncate text-sm font-semibold">
                {current ? `${currentIndex + 1}. ${current.id === "address" ? "Address Details" : current.title}` : project.metadata.name}
              </span>
              <CaretDown size={13} className={`shrink-0 text-muted ${headerExpanded ? "rotate-180" : ""}`} />
              {current && <span className={`shrink-0 rounded-full px-1.5 py-0.5 text-[11px] max-[365px]:hidden font-medium tabular-nums ${current.complete ? "bg-green-soft text-green-deep" : "bg-well text-muted"}`}
                aria-label={`${current.done} of ${current.total} complete`}>{current.done}/{current.total}</span>}
            </button>
          </h1>
          {project.lena_pending.length > 0 && !current && (
            <Button size="sm" variant="ghost" aria-label="Review Lena answers" title="Review Lena answers" className="size-11 shrink-0 !px-0"
              onClick={() => goTo(sections.find((section) => section.lena)?.id ?? null)}>
              <span className="relative text-link"><BellSimple size={19} /><span className="absolute -top-0.5 -right-0.5 size-2 rounded-full bg-action" /></span>
            </Button>
          )}
          <Button size="sm" variant={guideOpen || !current ? "secondary" : "ghost"}
            className={current ? "size-11 shrink-0 !px-0" : "shrink-0 !px-2.5 !text-xs"}
            leftIcon={<Sparkle size={18} />} aria-label={current ? "Ask Lena" : "Guide my visit"} title="AI Assistant"
            onClick={() => guideOpen ? setHeaderExpanded(!headerExpanded) : startGuide()}>{!current && "Lena"}</Button>
          {current && <>
            <Button size="sm" aria-label="Take photo" title="Take photo" className="size-11 shrink-0 !px-0"
              disabled={Boolean(busy)} onClick={() => { setHeaderExpanded(false); setCapture({}); }}>
              <Camera size={19} />
            </Button>
            <Button size="sm" variant="ghost" aria-label="Next Step" title="Next Step" className="size-11 shrink-0 !px-0"
              onClick={() => goTo(next?.id ?? null)}><ArrowRight size={19} /></Button>
          </>}
          <div id={headerPanel} hidden={!headerExpanded}
            className="absolute inset-x-2 top-[calc(100%+0.25rem)] max-h-[min(70dvh,34rem)] overflow-y-auto overscroll-contain rounded-panel border border-line bg-paper p-2.5 shadow-float sm:inset-x-auto sm:right-[var(--app-gutter)] sm:w-[min(38rem,95vw)]">
            <div className="px-1">
              <p className="text-sm font-semibold wrap-anywhere">{current ? `${project.metadata.name} · ${current.title}` : visitTypeNames[project.metadata.visit_type]}</p>
              <p className="text-xs text-muted wrap-anywhere">{current ? sectionPrompts[current.id] : project.metadata.address || "Address pending"}</p>
              <p className="mt-0.5 text-xs text-muted">{current
                ? `${current.done} of ${current.total} complete${current.deferred ? ` · ${current.deferred} for follow-up` : ""}`
                : `${sections.filter((section) => section.complete).length} of ${sections.length} sections complete`}
                {project.submitted_at && ` · ${project.finished ? "Submitted and complete" : "Submitted with open items"}`}</p>
            </div>
            {guideOpen && <GuideSheet project={project} step={guideStep} liveAvailable={liveGuide}
              canOpenCamera={!capture && !redirect && !lenaOpen && !exportOpen && !settings && !assignment && !roofVisual} busy={Boolean(busy)}
              onClose={() => setGuideOpen(false)} onCamera={() => { setHeaderExpanded(false); setCapture({ retakeOf: guideStep.retakeOf }); }}
              onCommand={runGuideCommand} />}
            <div className="mt-1 flex flex-wrap gap-1 text-xs">
              {current?.id === "customer" && <Button size="sm" variant="ghost" leftIcon={<UploadSimple size={15} />}
                onClick={() => { setHeaderExpanded(false); transcriptInput.current?.click(); }}>Upload transcript</Button>}
              <Button size="sm" variant="ghost" leftIcon={<PhoneCall size={15} />}
                onClick={() => { setHeaderExpanded(false); setLenaOpen(true); }}>Follow up with the customer</Button>
              <Button size="sm" variant="ghost" leftIcon={<SlidersHorizontal size={15} />}
                onClick={() => { setHeaderExpanded(false); setSettingsDraft(project.metadata); setSettings(true); }}>Visit settings</Button>
              <Button size="sm" variant="ghost" leftIcon={<FileCode size={15} />}
                onClick={() => { setHeaderExpanded(false); setExportOpen(true); }}>Export JSON</Button>
              <Button size="sm" variant="ghost" disabled={Boolean(busy)} onClick={() => { setHeaderExpanded(false); void submit(); }}>
                {project.submitted_at ? "Submit updated visit" : "Submit visit"}
              </Button>
            </div>
          </div>
        </div>
      </header>
      {(error || busy) && (
        <div className="mx-auto grid max-w-[var(--app-width)] gap-1 px-[var(--app-gutter)] pt-1.5">
          {busy && <p role="status" className="rounded-control border border-blue-line bg-blue-soft px-2.5 py-1 text-xs text-link">{busy}</p>}
          {error && <p role="alert" className="rounded-control border border-red-line bg-red-soft px-2.5 py-1 text-xs text-red-deep wrap-anywhere">{error}</p>}
        </div>
      )}

      {current ? (
        <main className="mx-auto max-w-[58rem] space-y-2 px-[var(--app-gutter)] pt-2 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          {batches.map(({ batch, items, flags, roof }) => {
            const confirmable = items.filter((item) => item.status === "filled" && valueText(item) && !isHumanVerified(item));
            const canConfirm = confirmable.length + roof.length > 0;
            return (
              <section key={batch.batch_id} aria-label="Review new findings" className="space-y-1">
                {(items.length > 0 || roof.length > 0) && (
                  <div className="relative min-h-11 rounded-control border border-blue-line bg-blue-soft">
                    <details>
                      <summary className="flex min-h-11 cursor-pointer list-none items-center gap-1.5 px-2.5 py-1 text-xs font-semibold text-link [&::-webkit-details-marker]:hidden">
                        <BellSimple size={15} className="shrink-0" />
                        <span className="min-w-0 flex-1 wrap-anywhere">
                          {batch.source === "lena" ? "Lena’s answers to review" : batch.source === "address" ? "Address lookup findings" : "Review new findings"} · {items.length + roof.length}
                        </span>
                        <CaretDown size={13} className="shrink-0" />
                      </summary>
                      <div className="grid gap-0.5 border-t border-blue-line px-2 py-1">
                        {items.map((item) => <a key={item.id} href={`#item-${item.id}`} onClick={(event) => {
                          event.preventDefault(); document.getElementById(`item-${item.id}`)?.scrollIntoView();
                        }} className="flex min-h-10 flex-wrap items-center justify-between gap-x-2 rounded-lg bg-paper px-2 py-1 text-xs hover:underline">
                          <span>{item.title}</span><span className="font-semibold">{valueText(item) || (item.status === "conflict" ? "Sources disagree" : "Needs a check")}</span>
                        </a>)}
                        {roof.map((field) => <p key={field} className="rounded-lg bg-paper px-2 py-1.5 text-xs">{roofFieldNames[field]} · {project.roof_insights[field].value}</p>)}
                        {canConfirm && <div className="flex flex-wrap gap-0.5">
                          <Button size="sm" variant="success" leftIcon={<CheckCircle size={16} />} className="!px-2 !text-xs"
                            disabled={Boolean(busy)} onClick={() => void confirmFindings(confirmable, roof)}>Confirm shown answers</Button>
                          <Button size="sm" variant="ghost" disabled={Boolean(busy)} className="!px-2 !text-xs"
                            onClick={() => void perform("Keeping estimates for review…", async () => {
                              let updated = latest.current;
                              for (const key of [...confirmable.map((item) => item.id), ...roof]) {
                                updated = await copilotApi.followUp(project.id, key, true);
                                apply(updated);
                              }
                              return updated;
                            })}>Review later</Button>
                        </div>}
                      </div>
                    </details>
                  </div>
                )}
                {flags.map(renderFlag)}
              </section>
            );
          })}
          {recent?.photos.length && !redirect && !batches.length && recent.affected_item_ids.length === 0 && recent.new_flags.length === 0
            ? <p role="status" className="rounded-control border border-line bg-paper p-3 text-sm text-muted">Photo saved. Choose it from a checklist photo field if it supports an answer.</p> : null}
          {current.flags.filter((flag) => !queuedFlags.has(flag.key)).map(renderFlag)}

          {current.id === "address" && (
            <section className="rounded-control border border-line bg-paper px-2.5 py-1" aria-label="Property address">
              {project.metadata.address && !addressEditing ? (
                <div className="flex min-h-11 items-center gap-2">
                  <MapPin size={17} className="shrink-0 text-link" />
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium wrap-anywhere">{project.metadata.address}</p>
                    {project.site_dossier?.mode === "manual" && <p className="text-xs text-muted">Saved without a map match.</p>}
                  </div>
                  <Button size="sm" variant="ghost" className="!px-2 !text-xs" onClick={() => setAddressEditing(true)}>Edit address</Button>
                </div>
              ) : (
                <form className="grid gap-1.5 py-1" onSubmit={submitAddress}>
                  <label htmlFor="visit-address" className="sr-only">Property address</label>
                  <div className="flex flex-wrap gap-1">
                    <input id="visit-address" autoComplete="street-address" value={addressDraft} readOnly={Boolean(busy)}
                      aria-describedby={addressFeedback ? "visit-address-feedback" : undefined}
                      onChange={(event) => { setAddressDraft(event.target.value); setAddressFeedback(null); }}
                      placeholder="Street, number, postcode, city" className="min-h-11 min-w-32 flex-1 rounded-control border border-line bg-well px-2 text-sm" />
                    <Button type="submit" size="sm" disabled={addressDisabled}>Pin & analyze</Button>
                  </div>
                  {addressFeedback && (
                    <div className="grid justify-items-start gap-1">
                      <p id="visit-address-feedback" role={addressFeedback.lookup ? "status" : "alert"}
                        className={addressFeedback.lookup ? "text-sm text-muted" : "text-sm text-red-deep"}>{addressFeedback.message}</p>
                      {suggestedAddress && (
                        <Button type="button" size="sm" variant="secondary" disabled={Boolean(busy)}
                          onClick={() => void saveAddress(suggestedAddress)}>
                          Use suggested address: {suggestedAddress}
                        </Button>
                      )}
                    </div>
                  )}
                  <div className="flex flex-wrap gap-1">
                    {project.metadata.mode === "offline" && <Button size="sm" variant="ghost" className="!px-2 !text-xs" onClick={() => {
                      if (addressOptions) setAddressOptions(null);
                      else void copilotApi.demoAddresses().then(setAddressOptions).catch(() => setError("Could not load demo addresses."));
                    }}>Demo addresses</Button>}
                    <Button type="button" size="sm" variant="outline" className="!px-2 !text-xs" disabled={addressDisabled}
                      onClick={() => void saveAddress(addressDraft.trim(), true)}>Save without map lookup</Button>
                    {project.metadata.address ? <Button size="sm" variant="ghost" className="!px-2 !text-xs" disabled={Boolean(busy)} onClick={() => {
                      setAddressDraft(project.metadata.address); setAddressEditing(false); setAddressOptions(null); setAddressFeedback(null);
                    }}>Cancel</Button>
                      : <Button size="sm" variant="ghost" className="!px-2 !text-xs" onClick={() => void defer("address")}>
                        {project.follow_ups.includes("address") ? "Reopen address" : "Follow up later"}
                      </Button>}
                  </div>
                </form>
              )}
              {addressOptions && <div className="flex flex-wrap gap-1 pb-1">{addressOptions.filter((option) => option.fixture).map((option) => (
                <Button key={option.address} size="sm" variant="secondary" className="!text-xs"
                  onClick={() => { setAddressDraft(option.address); setAddressOptions(null); setAddressFeedback(null); }}>{option.address}</Button>
              ))}</div>}
              {project.site_dossier && project.site_dossier.mode !== "manual" && !addressEditing && (
                <details className="border-t border-line">
                  <summary className="min-h-11 cursor-pointer py-3 text-xs font-semibold text-link">Property measurements and 3D model</summary>
                  <SiteRoof3DCard projectId={project.id} dossier={project.site_dossier} hideIframe onExpand={() => setLod2Open(true)} />
                </details>
              )}
            </section>
          )}
          <input ref={transcriptInput} type="file" accept=".json,application/json" hidden onChange={(event) => {
            const file = event.target.files?.[0]; event.target.value = "";
            if (file) void capturePhoto({ files: [file] });
          }} />
          <section aria-label={`${current.title} checklist`} className="space-y-1.5">
            {roofObservations.filter((field) => project.roof_insights[field].review_state === "ai_estimate" || project.roof_insights[field].review_state === "needs_human").map(renderRoofField)}
            {[...current.items].sort((a, b) => Number(completeItem(a)) - Number(completeItem(b))
              || Number(priority.has(b.id)) - Number(priority.has(a.id))).map(renderRow)}
            {roofObservations.filter((field) => project.roof_insights[field].review_state === "confirmed_by_user" || project.roof_insights[field].review_state === "corrected_by_user").map(renderRoofField)}
          </section>
        </main>
      ) : (
        <VisitHub sections={sections} onOpenSection={goTo} />
      )}

      <CaptureScreen open={Boolean(capture)} retakeOf={capture?.retakeOf} onClose={() => setCapture(null)} onShot={(payload) => void capturePhoto(payload)} />

      <ReviewSheet compact open={Boolean(redirect)} title="This photo belongs in another section"
        onCompactToToast={() => setRedirect(null)}
        footer={redirect && <div className="flex flex-wrap justify-end gap-2">
          <Button size="sm" variant="outline" onClick={() => setRedirect(null)}>Stay here</Button>
          <Button size="sm" rightIcon={<ArrowRight size={17} />} onClick={() => goTo(redirect)}>Open {sections.find((section) => section.id === redirect)?.title}</Button>
        </div>}>
        <p className="text-sm text-subtle">This looks like a photo for {sections.find((section) => section.id === redirect)?.title}. It’s saved there for review.</p>
      </ReviewSheet>

      <ReviewSheet compact open={settings} title="Visit settings" onCompactToToast={() => setSettings(false)} footer={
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

      <ReviewSheet compact open={Boolean(roofVisual)} title="Visual roof options" onCompactToToast={() => setRoofVisual(null)}>
        {renderRoofVisual()}
      </ReviewSheet>

      <ReviewSheet compact open={Boolean(assignment)} title={assignment ? assignment.item.parts[assignment.part] : "Choose a photo"}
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
