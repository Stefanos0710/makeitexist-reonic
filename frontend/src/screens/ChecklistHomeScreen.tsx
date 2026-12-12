import React, { useMemo, useRef, useState } from "react";
import {
  House,
  MapPin,
  Sun,
  Lightning,
  Barcode,
  Thermometer,
  Microphone,
  UploadSimple,
  GearSix,
  CheckCircle,
  CubeFocus,
  FileCode,
  Camera,
  CalendarBlank,
  Compass,
  ImageSquare,
  ListChecks,
  Eye,
  EyeSlash,
  NotePencil,
  WarningCircle,
  PhoneCall,
} from "@phosphor-icons/react";
import {
  Button,
  CalloutBanner,
  ChecklistRow,
  ReviewSheet,
  SectionCard,
  ToastDock,
  type FieldInputKind,
  type ToastItem,
} from "../design-system";
import {
  copilotApi,
  RequestError,
  extractSuggestion,
  isHumanVerified,
  parseConflictChoices,
  photosOf,
  toReviewStatus,
  uniqueByTitle,
  valueText,
  type ApiFlag,
  type ApiItem,
  type BatchDelta,
  type ProjectState,
} from "../api/copilotApi";
import { CaptureScreen, type CaptureShotPayload } from "../components/CaptureScreen";
import { SettingsAddressSheet } from "../components/SettingsAddressSheet";
import { VoiceMiaSheet } from "../components/VoiceMiaSheet";
import { SendLenaSheet } from "../components/SendLenaSheet";
import { Lod2ViewerModal } from "../components/Lod2ViewerModal";
import { EngineerExportModal } from "../components/EngineerExportModal";
import { PhotoWithBoxes } from "../components/PhotoWithBoxes";
import { Roof3DFieldCard } from "../components/roof/Roof3DFieldCard";
import { SiteRoof3DCard } from "../components/SiteRoof3DCard";

type DomainSectionId = "building" | "site_geo" | "roof" | "electrical" | "voice_heating";

interface ToastJob {
  id: string;
  kind: ToastItem["kind"];
  title: string;
  subtitle: string;
  eyebrow: string;
  affectedItemIds: string[];
  includesRoofSubInsights?: boolean;
  delta?: BatchDelta;
  finishBlocking?: ProjectState["finish_readiness"]["blocking_sections"];
}

interface UploadFeedback {
  accepted: number;
  rejected: { file: string; reason: string; retryable?: boolean }[];
  notice?: string;
  retry: CaptureShotPayload[];
}

function flagHeading(flag: ApiFlag): { title: string; summary?: string } {
  switch (flag.code) {
    case "retake_photo":
      return { title: "Photo needs a retake" };
    case "outdated_cabinet":
      return { title: "Outdated meter cabinet" };
    case "main_fuse_too_small":
      return { title: "Main fuse may be too small", summary: "Check with the grid operator." };
    case "listed_building":
      return { title: "Listed building", summary: "Check permit requirements before mounting." };
    case "no_hot_water_tank":
      return { title: "No hot water tank detected" };
    case "hot_water_unknown":
      return { title: "Hot water system needs checking" };
    case "grid_operator_check":
      return { title: "Verify the grid operator" };
  }
  if (flag.text.startsWith("Possible asbestos roof")) {
    return { title: "Possible asbestos roof", summary: "Stop standard PV mounting and inspect." };
  }
  const roofCondition = /^Roof condition rated (Poor|Mediocre)\b/i.exec(flag.text);
  if (roofCondition) {
    return { title: `Roof condition: ${roofCondition[1]}`, summary: "Inspect before mounting." };
  }
  if (flag.text.startsWith("Heavy moss growth")) return { title: "Heavy moss growth" };
  if (flag.text.startsWith("Significant roof shading")) return { title: "Roof shading or obstacles" };
  if (flag.text.startsWith("Historic half-timbered building")) return { title: "Check heritage status" };
  return { title: "Inspection alert", summary: flag.text };
}

const CORE_TITLES = new Set([
  // Building & Customer
  "Property type",
  "Ownership",
  "Is the building listed (heritage protection)?",
  "Can scaffolding be put up?",
  "More information about the building",
  // Site & Solar (Maps)
  "Roof pitch",
  "Existing PV system (incl. balcony solar)",
  "How far is the heat pump's location from neighbouring buildings?",
  // Roof & 3D
  "Tile type",
  "Photo of a roof tile",
  "Photos of the roof surfaces",
  // Electrical
  "Meter cabinet replacement",
  "Meter cabinet number",
  "Meter number",
  "Meter location",
  "Meter change needed?",
  "Photo of meter 1.8.0 (readable meter number and reading)",
  "Photos of the meter cabinet",
  // Heating, Voice & Wishes
  "How is hot water supplied?",
  "Is there a solar thermal system?",
  "Desired system size in kWp",
  "Does the customer want smart energy management?",
  "When should the project be carried out?",
  "Competing offer received?",
  "Other customer wishes",
]);

function classifySection(it: ApiItem): DomainSectionId {
  const t = it.title.toLowerCase();
  const s = `${it.block} ${it.segment}`.toLowerCase();
  if (t.includes("tile") || t.includes("roof surface")) return "roof";
  if (
    t.includes("roof pitch") ||
    t.includes("existing pv") ||
    t.includes("details of the existing") ||
    t.includes("neighbouring") ||
    t.includes("outdoor area")
  ) {
    return "site_geo";
  }
  if (s.includes("building") || t.includes("property type") || t.includes("ownership")) {
    return "building";
  }
  if (
    s.includes("meter") ||
    t.includes("meter") ||
    t.includes("service connection") ||
    t.includes("control box") ||
    t.includes("14a")
  ) {
    return "electrical";
  }
  return "voice_heating";
}

function itemIcon(it: ApiItem) {
  const t = it.title.toLowerCase();
  if (it.type === "Image") return <ImageSquare size={18} weight="regular" />;
  if (t.includes("meter") && t.includes("number")) return <Barcode size={18} weight="regular" />;
  if (t.includes("meter") || t.includes("control") || t.includes("14a"))
    return <Lightning size={18} weight="regular" />;
  if (t.includes("when") || t.includes("date of birth"))
    return <CalendarBlank size={18} weight="regular" />;
  if (t.includes("pitch") || t.includes("neighbour") || t.includes("pv"))
    return <Compass size={18} weight="regular" />;
  if (t.includes("hot water") || t.includes("heat") || t.includes("solar thermal"))
    return <Thermometer size={18} weight="regular" />;
  return <ListChecks size={18} weight="regular" />;
}

function inputKindFor(it: ApiItem): FieldInputKind {
  if (it.type === "Image") return "image";
  const t = it.title.toLowerCase();
  if (t.includes("when should") || t.includes("date of birth")) return "date";
  if (it.type === "Radio" || it.type === "Checkbox") return "select";
  return "text";
}

function evidenceSummary(it: ApiItem): string | undefined {
  const parts: string[] = [];
  if (it.note && (it.evidence.length > 0 || !it.note.startsWith("No evidence found"))) parts.push(it.note);
  const quotes = it.evidence
    .filter((e) => e.quote && e.type !== "rule")
    .map((e) => `${e.file ? `${e.file}: ` : ""}${e.quote}`);
  if (quotes.length) parts.push(quotes.slice(0, 2).join(" · "));
  return parts.join(" — ") || undefined;
}

interface ChecklistHomeScreenProps {
  initialProject: ProjectState;
  onProjectUpdate?: (next: ProjectState) => void;
}

export const ChecklistHomeScreen: React.FC<ChecklistHomeScreenProps> = ({
  initialProject,
  onProjectUpdate,
}) => {
  const batchUploadRef = useRef<HTMLInputElement | null>(null);
  const [project, setProject] = useState<ProjectState>(initialProject);
  const [showAllItems, setShowAllItems] = useState(false);
  const [openSections, setOpenSections] = useState<DomainSectionId[]>([]);
  const sectionDisclosure = (section: DomainSectionId) => ({
    collapsible: true,
    open: openSections.includes(section),
    onOpenChange: (open: boolean) => setOpenSections((current) =>
      open ? [...current, section] : current.filter((value) => value !== section)),
  });
  const [error, setError] = useState<string | null>(null);

  // Non-blocking sheets & modals
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [voiceOpen, setVoiceOpen] = useState(false);
  const [lenaOpen, setLenaOpen] = useState(false);
  const [lod2Open, setLod2Open] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [capture, setCapture] = useState<{
    open: boolean;
    retakeOf?: string;
    target?: { itemId: string; partId: string; label: string };
  }>({
    open: false,
  });

  const [finishRequested, setFinishRequested] = useState(false);
  const [finishing, setFinishing] = useState(false);
  const [bulkConfirming, setBulkConfirming] = useState(false);
  const [discardPhoto, setDiscardPhoto] = useState<string | null>(null);
  const [rawJobs, setRawJobs] = useState<ToastJob[]>([]);
  const [expandedToastId, setExpandedToastId] = useState<string | null>(null);
  const [uploadFeedback, setUploadFeedback] = useState<UploadFeedback | null>(null);

  const byId = useMemo(
    () => Object.fromEntries(project.checklist.items.map((i) => [i.id, i])),
    [project.checklist.items]
  );

  const applyProjectUpdate = (next: ProjectState) => {
    setProject((current) => current.revision > next.revision ? current : next);
    onProjectUpdate?.(next);
  };

  const clearPendingJob = (id: string) => {
    setRawJobs((jobs) => jobs.filter((job) => job.id !== id));
  };

  const runCaptureShot = async (
    payload: CaptureShotPayload,
    context: Omit<typeof capture, "open"> = capture,
    resume?: UploadFeedback,
  ) => {
    const shot = { ...payload, replaces: payload.replaces ?? context.retakeOf,
                   target: payload.target ?? context.target };
    setCapture({ open: false });
    setError(null);
    const tmpId = `capture-${crypto.randomUUID()}`;
    const rejected = resume?.rejected.filter((file) => !file.retryable) ?? [];
    const retry: CaptureShotPayload[] = [];
    let accepted = resume?.accepted ?? 0;
    let notice = resume?.notice;
    const requests = resume?.retry.flatMap((request) =>
      (request.files?.length ?? 0) > 1 && !request.voice_note && !request.replaces
        ? request.files!.map((file) => ({ ...request, files: [file] }))
        : [request]
    ) ?? [];
    if (!resume) {
      // Keep requests small enough to retry one group without sending the whole visit again.
      // A single photo may be larger than the group budget and travels on its own.
      if ((shot.files?.length ?? 0) > 1 && !shot.replaces && !shot.voice_note) {
        let group: File[] = [];
        let size = 0;
        let hasTranscript = false;
        for (const file of shot.files ?? []) {
          const isTranscript = /\.json$/i.test(file.name);
          if (isTranscript && hasTranscript) {
            rejected.push({ file: file.name, reason: "Choose one transcript per upload" });
            continue;
          }
          hasTranscript ||= isTranscript;
          if (group.length && (group.length >= 10 || size + file.size > 2 * 1024 * 1024)) {
            requests.push({ ...shot, files: group });
            group = [];
            size = 0;
          }
          group.push(file);
          size += file.size;
        }
        if (group.length) requests.push({ ...shot, files: group });
      } else {
        requests.push(shot);
      }
    }
    const total = requests.reduce((n, request) => n + (request.files?.length ?? request.demo?.length ?? 0), 0);
    const simulated = project.metadata.mode === "offline";
    const job: ToastJob = {
      id: tmpId, kind: "analyzing", eyebrow: "Capture & upload",
      title: shot.replaces ? "Analyzing retake…" : `Analyzing ${total} file${total === 1 ? "" : "s"}…`,
      subtitle: simulated ? "Offline simulation · You can keep working" : "You can keep working on the visit",
      affectedItemIds: [],
    };
    setRawJobs((prev) => [job, ...prev]);
    // Keep fast fixture results behind a short, visible analysis step in offline visits.
    const simulation = simulated ? new Promise<void>((resolve) => setTimeout(resolve, 1600)) : undefined;
    try {
      for (const request of requests) {
        try {
          const result = await copilotApi.ingest(project.id, request);
          await simulation;
          applyProjectUpdate(result);
          accepted += result.upload.accepted.length;
          rejected.push(...result.upload.rejected);
          notice = result.transcript_notice ?? notice;
          if (request.target && result.upload.accepted.length) {
            const item = result.checklist.items.find((row) => row.id === request.target?.itemId);
            const files = item && photosOf(item);
            if (!files?.length) notice = "This slot still needs a usable photo. Check the retake instructions.";
          }
        } catch (err) {
          const names = request.files?.map((file) => file.name) ?? request.demo ?? [];
          const reason = err instanceof RequestError
            ? err.status === 413 ? "This request was too large" : err.message
            : "Could not send this file to the app";
          const retryable = !(err instanceof RequestError) || err.status === 413 || err.status >= 500;
          rejected.push(...(names.length ? names : ["Capture"]).map((file) => ({ file, reason, retryable })));
          if (retryable) retry.push(request);
        }
      }
      if (rejected.length || notice || total > 1) setUploadFeedback({ accepted, rejected, notice, retry });
    } finally {
      clearPendingJob(tmpId);
    }
  };

  const runAddressPin = async (address: string) => {
    setError(null);
    const tmpId = `analyzing-addr-${Date.now()}`;
    setRawJobs((prev) => [
      {
        id: tmpId,
        kind: "analyzing",
        eyebrow: "Google Maps + LoD2",
        title: "Analyzing address…",
        subtitle: "Looking up roof and heritage data",
        affectedItemIds: [],
      },
      ...prev,
    ]);
    try {
      const res = await copilotApi.setAddress(project.id, address);
      applyProjectUpdate(res);
    } catch (err) {
      if (err instanceof RequestError && err.status < 500) throw err;
      throw new Error("Address lookup is temporarily unavailable. Try again.");
    } finally {
      clearPendingJob(tmpId);
    }
  };

  const runVoicePayload = async (payload: {
    voice_note?: string;
    transcript_preset?: string;
    transcript_json?: string;
    audio?: File;
  }) => {
    const tmpId = `analyzing-voice-${Date.now()}`;
    setRawJobs((prev) => [
      {
        id: tmpId,
        kind: "analyzing",
        eyebrow: "Voice Agent",
        title: payload.audio ? "Transcribing audio…" : "Extracting transcript facts…",
        subtitle: "Verifying exact quotes & cross-checking photos",
        affectedItemIds: [],
      },
      ...prev,
    ]);
    try {
      const res = await copilotApi.ingestVoice(project.id, payload);
      applyProjectUpdate(res);
      clearPendingJob(tmpId);
    } catch (err) {
      setRawJobs((prev) => prev.filter((j) => j.id !== tmpId));
      setError(err instanceof Error ? err.message : "Voice extraction failed");
    }
  };

  const runLenaPull = async (payload: {
    conversation_id?: string;
    answers?: { item_id?: string; question: string; answer: string }[];
  }) => {
    const tmpId = `analyzing-lena-${Date.now()}`;
    setRawJobs((prev) => [
      {
        id: tmpId,
        kind: "analyzing",
        eyebrow: "Lena · Follow-Up Agent",
        title: "Pulling Lena call answers…",
        subtitle: "Transcribing & cross-checking against your checklist",
        affectedItemIds: [],
      },
      ...prev,
    ]);
    try {
      for (let attempt = 0; attempt < 15; attempt++) {
        const res = await copilotApi.pullLena(project.id, payload);
        if ("pending" in res && res.pending) {
          await new Promise((r) => setTimeout(r, 1200));
          continue;
        }
        const finalRes = res as ProjectState & { batch_delta: BatchDelta };
        applyProjectUpdate(finalRes);
        clearPendingJob(tmpId);
        return;
      }
      setRawJobs((prev) => prev.filter((j) => j.id !== tmpId));
      setError("Lena transcript took too long to finalize — please try Send Lena again.");
    } catch (err) {
      setRawJobs((prev) => prev.filter((j) => j.id !== tmpId));
      setError(err instanceof Error ? err.message : "Could not pull Lena call results");
    }
  };

  const runMiaAnswer = async (question: string, answer: string) => {
    const tmpId = `analyzing-mia-${Date.now()}`;
    setRawJobs((prev) => [
      {
        id: tmpId,
        kind: "analyzing",
        eyebrow: "Mia · Before You Leave",
        title: "Updating checklist from Mia…",
        subtitle: "Merging spoken answer into checklist",
        affectedItemIds: [],
      },
      ...prev,
    ]);
    try {
      const res = await copilotApi.answerMia(project.id, { question, answer });
      applyProjectUpdate(res);
      clearPendingJob(tmpId);
    } catch (err) {
      setRawJobs((prev) => prev.filter((j) => j.id !== tmpId));
      setError(err instanceof Error ? err.message : "Mia update failed");
    }
  };

  // --- REVIEW ACTIONS ---

  const showReviewError = async (err: unknown) => {
    if (err instanceof RequestError && err.status === 409) {
      try {
        applyProjectUpdate(await copilotApi.getProject(project.id));
      } catch {
        // The current visit stays visible when the refresh is unavailable.
      }
    }
    setError(err instanceof Error ? err.message : "Review update failed");
  };

  const reviewItem = async (body: Record<string, unknown>, version?: string) => {
    try {
      const expected = version ?? (typeof body.item_id === "string" ? byId[body.item_id]?.version : undefined);
      applyProjectUpdate(await copilotApi.reviewItem(project.id, { ...body, expected_version: expected }));
      setError(null);
      return true;
    } catch (err) {
      await showReviewError(err);
      return false;
    }
  };

  const reviewRoofSub = async (
    field: "mossiness" | "roof_condition",
    action: "confirm" | "override" | "dismiss",
    value?: string
  ) => {
    try {
      applyProjectUpdate(await copilotApi.reviewRoofSub(project.id, {
        field, action, value, expected: project.roof_insights[field],
      }));
      return true;
    } catch (err) {
      await showReviewError(err);
      return false;
    }
  };

  const handleFinish = async () => {
    setFinishing(true);
    try {
      const next = await copilotApi.finishProject(project.id);
      applyProjectUpdate(next);
      setError(null);
      setFinishRequested(!next.finished);
      setExpandedToastId(next.finished ? null : "finish");
      if (next.finished) setExportOpen(true);
    } catch (err) {
      await showReviewError(err);
    } finally {
      setFinishing(false);
    }
  };

  const finishBlocking = project.finish_readiness.blocking_sections;
  const blockingSegments = new Set(
    finishRequested ? finishBlocking.flatMap((b) =>
      b.item_ids.filter((id) => byId[id]).map((id) => classifySection(byId[id]))) : []
  );
  const finishJob: ToastJob = {
    id: "finish", kind: "warning", eyebrow: "Finish Gate",
    title: project.finish_readiness.ready ? "Ready to finish" :
      `Finish blocked · ${finishBlocking.length} ${finishBlocking.length === 1 ? "section" : "sections"}`,
    subtitle: "",
    affectedItemIds: [], finishBlocking,
  };

  const syncedJobs: ToastJob[] = [
    ...(finishRequested ? [finishJob] : []),
    ...rawJobs,
    ...project.review_batches.map((delta): ToastJob => {
      const ids = delta.affected_item_ids.filter((id) => byId[id]);
      const rows = uniqueByTitle(ids.map((id) => byId[id]));
      const conflictCount = rows.filter((item) => item.status === "conflict").length;
      const flag = delta.new_flags.find((f) => f.code !== "retake_photo");
      const retake = delta.rejected_photos[0];
      const count = rows.length + (delta.review_roof ? 1 : 0);
      return {
        id: delta.batch_id,
        kind: retake ? "warning" : conflictCount ? "conflict" : flag ? "alert" : "ready",
        title: retake ? "Photo needs a retake" : conflictCount
          ? `${conflictCount} ${conflictCount === 1 ? "conflict" : "conflicts"}`
          : flag ? flagHeading(flag).title : `${count} ${count === 1 ? "item" : "items"} to review`,
        subtitle: retake ? "Replace the rejected photo" : conflictCount
          ? "Choose the correct source"
          : flag ? "Review alert" : "",
        eyebrow: delta.source === "address" ? "Site & Maps" : delta.source === "voice" ? "Transcript & Notes" : "Photo Review",
        affectedItemIds: ids,
        includesRoofSubInsights: delta.review_roof,
        delta,
      };
    }),
  ];
  const expandedJob = syncedJobs.find((job) => job.id === expandedToastId) ?? null;
  const reviewEstimates = expandedJob?.affectedItemIds.map((id) => byId[id])
    .filter((item) => item?.status === "filled" && !isHumanVerified(item)) ?? [];
  const roofEstimates = expandedJob?.includesRoofSubInsights
    ? (["mossiness", "roof_condition"] as const)
      .filter((field) => project.roof_insights[field].review_state === "ai_estimate")
    : [];
  const hasEstimates = reviewEstimates.length > 0 || roofEstimates.length > 0;

  const dismissJob = async (id: string) => {
    if (id === "finish") setFinishRequested(false);
    const job = syncedJobs.find((job) => job.id === id);
    if (job?.delta) {
      try {
        applyProjectUpdate(await copilotApi.keepEstimates(project.id, id));
      } catch (err) {
        await showReviewError(err);
        return;
      }
    }
    setExpandedToastId((current) => current === id ? null : current);
  };

  const startSlotCapture = (item: ApiItem, partId?: string | null) => {
    const first = Object.keys(item.parts)[0];
    const part = partId ?? first;
    if (!part) return;
    setExpandedToastId(null);
    setCapture({
      open: true,
      target: { itemId: item.id, partId: part, label: item.parts[part] || item.title },
    });
  };

  // --- SECTION GROUPING (DEDUPED & DECLUTTERED) ---

  const dedupedItems = useMemo(
    () => uniqueByTitle(project.checklist.items),
    [project.checklist.items]
  );

  const conflictItems = useMemo(
    () => dedupedItems.filter((i) => i.status === "conflict"),
    [dedupedItems]
  );

  const sectionItems = useMemo(() => {
    const grouped: Record<DomainSectionId, ApiItem[]> = {
      building: [],
      site_geo: [],
      roof: [],
      electrical: [],
      voice_heating: [],
    };
    for (const it of dedupedItems) {
      if (!showAllItems && it.title === "Photo quality check") continue;
      // In Focused View, avoid listing empty photo upload slots as "missing photo" cards;
      // filled/flagged photo slots always show, and Camera FAB routes photos automatically.
      if (!showAllItems && it.type === "Image" && !it.required && !CORE_TITLES.has(it.title) &&
          photosOf(it).length === 0 && it.status === "missing") {
        continue;
      }
      const sec = classifySection(it);
      const isActiveOrImportant =
        showAllItems ||
        CORE_TITLES.has(it.title) ||
        it.status !== "missing" ||
        it.required;
      if (isActiveOrImportant) {
        grouped[sec].push(it);
      }
    }
    return grouped;
  }, [dedupedItems, showAllItems]);

  const sectionProgress = (sec: DomainSectionId) => {
    const arr = sectionItems[sec];
    const done = arr.filter((i) => i.status === "filled").length;
    return `${done}/${arr.length}`;
  };

  const counts = useMemo(() => {
    const all = dedupedItems;
    return {
      filled: all.filter((i) => i.status === "filled").length,
      confirmed: all.filter((i) => i.status === "filled" && isHumanVerified(i)).length,
      conflicts: all.filter((i) => i.status === "conflict").length,
      total: all.length,
    };
  }, [dedupedItems]);

  // --- SHARED ROW RENDERER (WITH ROTATING 3D ROOF SWATCHES!) ---

  const renderChecklistItem = (it: ApiItem, partId?: string | null) => {
    if (it.title === "Tile type") {
      return (
        <Roof3DFieldCard
          key={it.id}
          cardId="tile_type"
          icon={<House size={18} weight="regular" />}
          label="Roof Tile Type"
          options={
            it.options.length
              ? it.options
              : ["Beaver tail", "Flat tile", "Pantile", "Frankfurt pan tile", "Other"]
          }
          value={typeof it.value === "string" ? it.value : undefined}
          status={toReviewStatus(it)}
          confidence={it.confidence > 0 ? it.confidence : undefined}
          evidenceSummary={evidenceSummary(it)}
          conflictChoices={parseConflictChoices(it)}
          onSelect={(opt) => reviewItem({ action: "override", item_id: it.id, value: opt })}
          onConfirm={() => reviewItem({ action: "confirm", item_id: it.id })}
          onDismiss={it.status === "filled" && !isHumanVerified(it)
            ? () => reviewItem({ action: "dismiss", item_id: it.id }) : undefined}
          onResolveConflict={(chosen) =>
            reviewItem({ action: "override", item_id: it.id, value: chosen })
          }
        />
      );
    }

    const status = toReviewStatus(it);
    const suggestion = extractSuggestion(it);
    // Never turn an unphotographed empty slot into a loud yellow Needs Review card unless a retake or suggestion exists
    const needsRetake = Boolean(it.note && /retake/i.test(it.note));
    const displayStatus =
      status === "needs_review" && !valueText(it) && !suggestion && !needsRetake
        ? "missing"
        : status;
    const kind = inputKindFor(it);
    const attachedPhotos = photosOf(it);
    const dateOfBirth = it.title === "Customer's date of birth";
    const photoParts = Object.entries(it.parts);
    const asValue = (v: string) =>
      it.type === "Checkbox" ? v.split(", ").filter(Boolean) : v;

    return (
      <div key={it.id} className="space-y-2">
        <ChecklistRow
          icon={itemIcon(it)}
          label={it.title}
          value={valueText(it)}
          suggestion={suggestion}
          inputKind={kind}
          options={
            kind === "date"
              ? dateOfBirth ? undefined : ["ASAP", "In 1–3 months", "In 3–6 months", "Later"]
              : it.options.length
              ? it.options
              : undefined
          }
          status={displayStatus}
          version={it.version}
          selectedValues={Array.isArray(it.value) ? it.value : undefined}
          placeholder={dateOfBirth ? "Choose date of birth…" : undefined}
          dateMax={dateOfBirth ? new Date(Date.now() - new Date().getTimezoneOffset() * 60_000).toISOString().slice(0, 10) : undefined}
          confidence={
            it.confidence >= 0.5 && (displayStatus === "ai_preliminary" || displayStatus === "needs_review")
              ? it.confidence
              : undefined
          }
          evidenceSummary={evidenceSummary(it)}
          editableValue={it.type !== "Image"}
          conflictChoices={parseConflictChoices(it)}
          onSnapPhoto={it.type === "Image" && (partId || photoParts.length === 1)
            ? () => startSlotCapture(it, partId) : undefined}
          onConfirm={
            it.status === "filled" && Boolean(valueText(it))
              ? () => reviewItem({ action: "confirm", item_id: it.id })
              : undefined
          }
          onDismiss={it.status === "filled" && !isHumanVerified(it)
            ? () => reviewItem({ action: "dismiss", item_id: it.id }) : undefined}
          onChangeValue={(v, version) =>
            reviewItem({ action: "override", item_id: it.id, value: asValue(v) }, version)
          }
          onChangeSelection={it.type === "Checkbox"
            ? (values, version) => reviewItem({ action: "override", item_id: it.id, value: values }, version)
            : undefined}
          onResolveConflict={(v) =>
            reviewItem({ action: "override", item_id: it.id, value: asValue(v) })
          }
        />

        {it.type === "Image" && photoParts.length > 1 && !partId && (
          <div className="flex flex-wrap gap-2">
            {photoParts.map(([id, label]) => (
              <Button key={id} size="sm" variant="secondary" leftIcon={<Camera size={16} weight="regular" />}
                onClick={() => startSlotCapture(it, id)}>
                {label}
              </Button>
            ))}
          </div>
        )}
        {attachedPhotos.length > 0 && (
          <div className="grid grid-cols-1 gap-2 rounded-xl border border-blue-soft bg-white p-2 sm:grid-cols-2">
            {attachedPhotos.slice(0, 4).map((f) => (
              <PhotoWithBoxes
                key={f}
                file={f}
                evidence={it.evidence}
                tone={isHumanVerified(it) ? "green" : "gold"}
              />
            ))}
          </div>
        )}
      </div>
    );
  };

  const renderRoofSubCards = () => {
    const ri = project.roof_insights;
    const mossState = ri?.mossiness?.review_state;
    const condState = ri?.roof_condition?.review_state;

    const mapSubStatus = (st?: string | null) =>
      st === "confirmed_by_user" || st === "corrected_by_user"
        ? "human_confirmed"
        : st === "needs_human"
        ? "needs_review"
        : st === "ai_estimate"
        ? "ai_preliminary"
        : "missing";

    return (
      <>
        <Roof3DFieldCard
          cardId="mossiness"
          icon={<CubeFocus size={18} weight="regular" />}
          label="Mossiness Level"
          options={["Clean", "Light moss", "Heavy moss"]}
          value={ri?.mossiness?.value ?? undefined}
          status={mapSubStatus(mossState)}
          confidence={ri?.mossiness?.confidence ? ri.mossiness.confidence : undefined}
          evidenceSummary={ri?.mossiness?.reason || undefined}
          onSelect={(opt) => reviewRoofSub("mossiness", "override", opt)}
          onConfirm={() => reviewRoofSub("mossiness", "confirm")}
          onDismiss={() => reviewRoofSub("mossiness", "dismiss")}
        />
        <Roof3DFieldCard
          cardId="roof_condition"
          icon={<House size={18} weight="regular" />}
          label="Roof Condition"
          options={["Excellent", "Good", "Mediocre", "Poor"]}
          value={ri?.roof_condition?.value ?? undefined}
          status={mapSubStatus(condState)}
          confidence={ri?.roof_condition?.confidence ? ri.roof_condition.confidence : undefined}
          evidenceSummary={ri?.roof_condition?.reason || undefined}
          onSelect={(opt) => reviewRoofSub("roof_condition", "override", opt)}
          onConfirm={() => reviewRoofSub("roof_condition", "confirm")}
          onDismiss={() => reviewRoofSub("roof_condition", "dismiss")}
        />
      </>
    );
  };

  const renderFlags = (flags: ApiFlag[]) =>
    flags.map((flag) => {
      const { title, summary } = flagHeading(flag);
      const boxFiles = Array.from(
        new Set(flag.evidence.filter((e) => e.file && e.box).map((e) => e.file!))
      ).slice(0, 2);
      return (
        <div key={flag.key} className="space-y-2">
          <CalloutBanner
            tone={flag.level === "high" ? "danger" : "gold"}
            title={title}
            summary={summary}
            tags={[
              flag.code ? flag.code.replace(/_/g, " ").toUpperCase() : "ALERT",
              ...(flag.item_titles.slice(0, 2) || []),
            ]}
            details={[summary === flag.text ? undefined : flag.text, flag.explanation]
              .filter(Boolean).join("\n\n")}
            actionLabel={
              flag.append_note
                ? "Add note & acknowledge"
                : !flag.acknowledged
                ? "Acknowledge"
                : undefined
            }
            actionDoneLabel="Acknowledged"
            onAction={async () => {
              if (flag.append_note) {
                await reviewItem({
                  action: "append_note",
                  note_item_id: flag.append_note.item_id,
                  note_text: flag.append_note.text,
                  flag_key: flag.key,
                });
              } else if (!flag.acknowledged) {
                await reviewItem({ action: "acknowledge_flag", flag_key: flag.key });
              }
            }}
            dismissLabel="Acknowledge without note"
            onDismiss={
              !flag.acknowledged && flag.append_note
                ? () => reviewItem({ action: "acknowledge_flag", flag_key: flag.key })
                : undefined
            }
          />
          {boxFiles.map((file) => (
            <PhotoWithBoxes key={file} file={file} evidence={flag.evidence} tone="red" />
          ))}
        </div>
      );
    });

  const renderAlert = (flag: ApiFlag) => {
    if (flag.code !== "retake_photo") return renderFlags([flag]);
    const files = [...new Set(flag.evidence.flatMap((e) => e.file ? [e.file] : []))];
    return (
      <div key={flag.key} className="space-y-2">
        <CalloutBanner
          tone="gold"
          title="Photo needs a retake"
          summary={flag.text}
          details={flag.explanation ?? undefined}
        />
        {files.map((file) => (
          <div key={file} className="space-y-2">
            <PhotoWithBoxes file={file} evidence={flag.evidence} tone="gold" />
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="secondary" onClick={() => {
                setExpandedToastId(null);
                setCapture({ open: true, retakeOf: file });
              }}>Retake photo</Button>
              <Button size="sm" variant="outline" onClick={async () => {
                if (discardPhoto !== file) {
                  setDiscardPhoto(file);
                  return;
                }
                try {
                  applyProjectUpdate(await copilotApi.discardRejectedPhoto(project.id, file));
                  setDiscardPhoto(null);
                } catch (err) {
                  await showReviewError(err);
                }
              }}>{discardPhoto === file ? "Confirm removal from visit" : "Remove rejected photo"}</Button>
            </div>
          </div>
        ))}
      </div>
    );
  };

  const highFlagsBySection = useMemo(() => {
    const out: Record<DomainSectionId, ApiFlag[]> = {
      building: [],
      site_geo: [],
      roof: [],
      electrical: [],
      voice_heating: [],
    };
    for (const f of project.checklist.flags) {
      if (f.code === "retake_photo" || f.level !== "high" || f.acknowledged) continue;
      const firstItem = f.item_ids.map((id) => byId[id]).find(Boolean);
      const sec = firstItem
        ? classifySection(firstItem)
        : /asbestos|roof/i.test(f.text + (f.code ?? ""))
        ? "roof"
        : /cabinet|meter|fuse|wallbox|outdated/i.test(f.text + (f.code ?? ""))
        ? "electrical"
        : /monument|heritage|grid/i.test(f.text + (f.code ?? ""))
        ? "site_geo"
        : "voice_heating";
      out[sec].push(f);
    }
    return out;
  }, [project.checklist.flags, byId]);

  const dockToasts: ToastItem[] = syncedJobs.map((j) => ({
    id: j.id,
    kind: j.kind,
    title: j.title,
    subtitle: j.subtitle,
    canDismiss: j.kind === "ready" && j.affectedItemIds.every((id) => byId[id]?.status === "filled"),
  }));

  return (
    <main className="mx-auto grid max-w-[var(--app-width)] items-start gap-5 px-[var(--app-gutter)] pt-5 pb-[calc(7rem+env(safe-area-inset-bottom))] sm:pt-8 lg:grid-cols-[minmax(0,21rem)_minmax(0,1fr)] lg:gap-x-8">
      {error && (
        <div className="flex items-center justify-between gap-2 rounded-2xl border border-red-line bg-red-soft lg:col-span-2 px-3.5 py-2.5 text-xs font-semibold text-red-deep">
          <span className="min-w-0 wrap-anywhere">{error}</span>
          <Button size="sm" variant="ghost" onClick={() => setError(null)}>Dismiss</Button>
        </div>
      )}

      {uploadFeedback && (
        <div role="status" className="space-y-2 rounded-2xl border border-line bg-white p-3 text-sm text-ink lg:col-span-2">
          <div className="flex items-start justify-between gap-2">
            <p className="font-semibold">{uploadFeedback.accepted} accepted · {uploadFeedback.rejected.length} rejected</p>
            <Button size="sm" variant="ghost" onClick={() => setUploadFeedback(null)}>Dismiss</Button>
          </div>
          {uploadFeedback.notice && <p>{uploadFeedback.notice}</p>}
          {uploadFeedback.rejected.length > 0 && (
            <ul className="max-h-40 list-disc space-y-1 overflow-y-auto pl-5 text-xs wrap-anywhere">
              {uploadFeedback.rejected.map(({ file, reason }, index) => (
                <li key={`${file}-${index}`}><strong>{file}</strong> · {reason}</li>
              ))}
            </ul>
          )}
          {uploadFeedback.retry.length > 0 && (
            <Button size="sm" variant="outline" onClick={() => {
              setUploadFeedback(null);
              void runCaptureShot({}, {}, uploadFeedback);
            }}>Retry failed files</Button>
          )}
        </div>
      )}

      <aside aria-label="Visit overview" className="min-w-0 lg:sticky lg:top-23">
        <SectionCard
          title="Visit overview"
          subtitle={project.metadata.address || undefined}
          icon={project.finished ? <CheckCircle size={22} /> : <House size={22} />}
          iconTone={project.finished ? "confirmed" : "neutral"}
          headerRight={
            <Button
              size="sm"
              variant="ghost"
              aria-label="Customer metadata & address settings"
              className="size-11 shrink-0 !px-0"
              onClick={() => setSettingsOpen(true)}
            >
              <GearSix size={20} />
            </Button>
          }
        >
          <dl className="grid grid-cols-3 gap-1 overflow-hidden rounded-control text-center">
            <div className="flex flex-col-reverse bg-blue-soft px-1 py-2.5 text-link">
              <dt className="mt-0.5 text-xs">Filled</dt>
              <dd className="text-lg leading-tight font-semibold tabular-nums">{counts.filled}/{counts.total}</dd>
            </div>
            <div className="flex flex-col-reverse bg-green-soft px-1 py-2.5 text-green-deep">
              <dt className="mt-0.5 text-xs">Verified</dt>
              <dd className="text-lg leading-tight font-semibold tabular-nums">{counts.confirmed}</dd>
            </div>
            <div className={`flex flex-col-reverse px-1 py-2.5 ${counts.conflicts ? "bg-red-soft text-red-deep" : "bg-well text-subtle"}`}>
              <dt className="mt-0.5 text-xs">Conflicts</dt>
              <dd className="text-lg leading-tight font-semibold tabular-nums">{counts.conflicts}</dd>
            </div>
          </dl>

          <input
            ref={batchUploadRef}
            type="file"
            accept=".jpg,.jpeg,.png,.json"
            multiple
            hidden
            onChange={(e) => {
              const files = Array.from(e.target.files ?? []);
              e.target.value = "";
              if (files.length) void runCaptureShot({ files }, {});
            }}
          />

          <div className="mt-4 grid grid-cols-2 gap-2">
            <Button size="sm" variant="outline" leftIcon={<MapPin size={18} />} onClick={() => setSettingsOpen(true)}>
              {project.metadata.address ? "Edit address" : "Pin address"}
            </Button>
            <Button size="sm" variant="outline" leftIcon={<Microphone size={18} />} onClick={() => setVoiceOpen(true)}>
              Voice Note
            </Button>
            <Button size="sm" variant="outline" leftIcon={<PhoneCall size={18} />} onClick={() => setLenaOpen(true)}>
              Send Lena
            </Button>
            <Button size="sm" variant="outline" leftIcon={<UploadSimple size={18} />} onClick={() => batchUploadRef.current?.click()}>
              Upload
            </Button>
            {project.finished ? (
              <Button className="col-span-2" leftIcon={<FileCode size={18} />} onClick={() => setExportOpen(true)}>
                Engineer JSON
              </Button>
            ) : (
              <Button className="col-span-2" leftIcon={<CheckCircle size={18} />} onClick={handleFinish} disabled={finishing}>
                {finishing ? "Checking…" : "Finish"}
              </Button>
            )}
          </div>
        </SectionCard>
      </aside>

      <section aria-labelledby="checklist-title" className="min-w-0 space-y-3">
        <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
          <h2 id="checklist-title" className="text-2xl font-semibold tracking-tight sm:text-[2rem]">Checklist</h2>
          <Button
            size="sm"
            variant={showAllItems ? "secondary" : "ghost"}
            aria-pressed={showAllItems}
            onClick={() => {
              setShowAllItems(!showAllItems);
              if (!showAllItems) setOpenSections(["building", "site_geo", "roof", "electrical", "voice_heating"]);
            }}
            leftIcon={showAllItems ? <EyeSlash size={16} /> : <Eye size={16} />}
          >
            {showAllItems ? "Focused View" : `All ${dedupedItems.length} Fields`}
          </Button>
        </div>

        {/* ROOT 3D PROPERTY & ROOF MODEL HERO (immediately visible after address lookup) */}
        {project.site_dossier && (
          <SectionCard
            title={project.site_dossier.mode === "mock" && !project.site_dossier.has_3d_viewer ? "Roof measurements" : "3D Roof Model & Measurements"}
            subtitle={project.site_dossier.formatted || project.site_dossier.address}
            icon={<CubeFocus size={22} weight="regular" />}
            iconTone="gold"
            collapsible
            defaultOpen
          >
            <SiteRoof3DCard
              projectId={project.id}
              dossier={project.site_dossier}
              onExpand={() => setLod2Open(true)}
            />
          </SectionCard>
        )}

        {/* CONSOLIDATED MULTI-SOURCE CONFLICTS (obvious 1-tap VS resolution) */}
        {conflictItems.length > 0 && (
          <SectionCard
            title={`Resolve ${conflictItems.length} Disagreement${conflictItems.length === 1 ? "" : "s"}`}
            subtitle="Choose the correct answer for each field."
            icon={<WarningCircle size={22} weight="regular" />}
            iconTone="danger"
            attentionBadge
          >
            <div className="space-y-2.5">
              {conflictItems.map((item) => renderChecklistItem(item))}
            </div>
          </SectionCard>
        )}

        {/* SECTION 01: BUILDING & CUSTOMER */}
        <SectionCard
          title="Building & Customer"
          icon={<House size={22} weight="regular" />}
          iconTone="neutral"
          progressText={sectionProgress("building")}
          attentionBadge={blockingSegments.has("building")}
          {...sectionDisclosure("building")}
        >
          <div className="space-y-2.5">
            {renderFlags(highFlagsBySection.building)}
            {sectionItems.building.map((item) => renderChecklistItem(item))}
          </div>
        </SectionCard>

        {/* SECTION 02: SITE, SOLAR & MAPS + LOD2 3D */}
        <SectionCard
          title="Site & Solar Potential"
          subtitle={project.metadata.address || "Pin an address for roof and heritage data."}
          icon={<Sun size={22} weight="regular" />}
          iconTone="gold"
          progressText={sectionProgress("site_geo")}
          attentionBadge={blockingSegments.has("site_geo")}
          {...sectionDisclosure("site_geo")}
        >
          <div className="space-y-3">
            {renderFlags(highFlagsBySection.site_geo)}
            {sectionItems.site_geo.map((item) => renderChecklistItem(item))}
          </div>
        </SectionCard>

        {/* SECTION 03: ROOF & ROTATING 3D SWATCHES */}
        <SectionCard
          title="Roof Tiles & Condition"
          icon={<CubeFocus size={22} weight="regular" />}
          iconTone="blue"
          progressText={sectionProgress("roof")}
          attentionBadge={blockingSegments.has("roof")}
          {...sectionDisclosure("roof")}
        >
          <div className="space-y-3">
            {renderFlags(highFlagsBySection.roof)}
            {sectionItems.roof.filter((i) => i.title === "Tile type").map((item) => renderChecklistItem(item))}
            {renderRoofSubCards()}
            {sectionItems.roof.filter((i) => i.title !== "Tile type").map((item) => renderChecklistItem(item))}
          </div>
        </SectionCard>

        {/* SECTION 04: ELECTRICAL & METER CABINET */}
        <SectionCard
          title="Electrical & Meter Cabinet"
          icon={<Lightning size={22} weight="regular" />}
          iconTone="gold"
          progressText={sectionProgress("electrical")}
          attentionBadge={blockingSegments.has("electrical")}
          {...sectionDisclosure("electrical")}
        >
          <div className="space-y-2.5">
            {renderFlags(highFlagsBySection.electrical)}
            {sectionItems.electrical.map((item) => renderChecklistItem(item))}
          </div>
        </SectionCard>

        {/* SECTION 05: HEATING, VOICE & MIA */}
        <SectionCard
          title="Heating, Hot Water & Wishes"
          subtitle={
            project.voice_notes.length || project.transcript_label
              ? `${project.voice_notes.length} notes${project.transcript_label ? ` · ${project.transcript_label}` : ""}`
              : undefined
          }
          icon={<Microphone size={22} weight="regular" />}
          iconTone="neutral"
          progressText={sectionProgress("voice_heating")}
          attentionBadge={blockingSegments.has("voice_heating")}
          {...sectionDisclosure("voice_heating")}
        >
          <div className="space-y-2.5">
            {renderFlags(highFlagsBySection.voice_heating)}
            {sectionItems.voice_heating.map((item) => renderChecklistItem(item))}

            {project.voice_notes.length > 0 && (
              <div className="rounded-2xl border border-line bg-canvas p-3">
                <p className="mb-1 flex items-center gap-1.5 text-xs font-semibold text-ink uppercase">
                  <NotePencil size={15} weight="regular" />
                  Voice & Mia Notes ({project.voice_notes.length})
                </p>
                <ul className="list-disc space-y-1 pl-4 text-xs font-semibold wrap-anywhere text-subtle">
                  {project.voice_notes.slice(-4).map((n, i) => (
                    <li key={i}>{n}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        </SectionCard>

      </section>

      {/* GOLDEN RULE EXPANDABLE STEP-BY-STEP TOAST STACK + CAMERA FAB */}
      <ToastDock
        toasts={dockToasts}
        onExpandToast={(t) => {
          const target = syncedJobs.find((j) => j.id === t.id);
          if (target && target.kind !== "analyzing") {
            setExpandedToastId(t.id);
          }
        }}
        onDismissToast={(id) => void dismissJob(id)}
        onCameraClick={() => {
          setExpandedToastId(null);
          setCapture({ open: true });
        }}
      />

      <ReviewSheet
        open={Boolean(expandedJob)}
        eyebrow={expandedJob?.eyebrow}
        title={expandedJob?.title ?? ""}
        onCompactToToast={() => setExpandedToastId(null)}
        onQuickCamera={() => {
          setExpandedToastId(null);
          setCapture({ open: true });
        }}
        footer={expandedJob && (
          <div className="flex flex-wrap items-stretch gap-1.5 [&>button]:min-w-0 [&>button]:grow">
            {expandedJob.finishBlocking ? (
              <>
                <Button size="sm" variant="outline" onClick={() => setExpandedToastId(null)}>Back to Checklist</Button>
                {project.finish_readiness.ready && (
                  <Button size="sm" variant="success" disabled={finishing} onClick={handleFinish}>
                    {finishing ? "Checking…" : "Finish Project"}
                  </Button>
                )}
              </>
            ) : hasEstimates ? (
              <>
                <Button size="sm" variant="outline" disabled={bulkConfirming} onClick={() => void dismissJob(expandedJob.id)}>
                  Keep estimates
                </Button>
                <Button size="sm" variant="success" disabled={bulkConfirming} onClick={async () => {
                  setBulkConfirming(true);
                  setError(null);
                  try {
                    if (reviewEstimates.length) {
                      applyProjectUpdate(await copilotApi.confirmItems(project.id, reviewEstimates));
                    }
                    for (const field of roofEstimates) {
                      if (!(await reviewRoofSub(field, "confirm"))) return;
                    }
                  } catch (err) {
                    await showReviewError(err);
                  } finally {
                    setBulkConfirming(false);
                  }
                }}>
                  {bulkConfirming ? "Saving…" : "Confirm estimates"}
                </Button>
              </>
            ) : (
              <Button size="sm" variant="outline" onClick={() => setExpandedToastId(null)}>Back to Checklist</Button>
            )}
          </div>
        )}
      >
        {error && <p className="text-sm font-bold text-red" role="alert">{error}</p>}
        {expandedJob?.finishBlocking && (
          project.finish_readiness.ready ? (
            <p className="text-sm font-bold">Required answers and alerts are complete.</p>
          ) : finishBlocking.map((section) => (
            <section key={section.segment} className="space-y-2">
              <h3 className="text-sm font-semibold text-ink">{section.segment}</h3>
              {section.blockers.map((blocker) => {
                const flag = project.checklist.flags.find((f) => f.key === blocker.flag_key);
                const item = byId[blocker.item_id];
                const key = blocker.flag_key ?? `${blocker.item_id}-${blocker.part_id ?? ""}`;
                return (
                  <div key={key} className="space-y-2">
                    {flag ? renderAlert(flag) : (
                      <>
                        <p className="text-xs font-bold text-red">{blocker.reason}</p>
                        {item && renderChecklistItem(item, blocker.part_id)}
                      </>
                    )}
                  </div>
                );
              })}
            </section>
          ))
        )}

        {expandedJob?.delta?.new_flags.map((flag) => renderAlert(flag))}
        {expandedJob?.delta?.source === "address" && project.site_dossier && (
          <SiteRoof3DCard
            projectId={project.id}
            dossier={project.site_dossier}
            hideIframe
            onExpand={() => {
              setExpandedToastId(null);
              setLod2Open(true);
            }}
          />
        )}
        {expandedJob?.includesRoofSubInsights && renderRoofSubCards()}
        {expandedJob && uniqueByTitle(expandedJob.affectedItemIds
          .map((id) => byId[id]).filter(Boolean)).map((item) => renderChecklistItem(item))}
      </ReviewSheet>

      {/* CAPTURE SCREEN, SETTINGS/ADDRESS, VOICE/MIA, LOD2 VIEWER, EXPORT */}
      <CaptureScreen
        open={capture.open}
        retakeOf={capture.retakeOf}
        targetLabel={capture.target?.label}
        onClose={() => setCapture({ open: false })}
        onShot={runCaptureShot}
      />

      <SettingsAddressSheet
        open={settingsOpen}
        customerName={project.metadata.name}
        phone={project.metadata.phone}
        address={project.metadata.address}
        live={project.metadata.mode === "live"}
        onClose={() => setSettingsOpen(false)}
        onSaveMetadata={async ({ name, phone }) => {
          const next = await copilotApi.updateMetadata(project.id, { name, phone });
          applyProjectUpdate(next);
        }}
        onPinAddress={runAddressPin}
      />

      <VoiceMiaSheet
        open={voiceOpen}
        projectId={project.id}
        existingNotes={project.voice_notes}
        transcriptLabel={project.transcript_label}
        onClose={() => setVoiceOpen(false)}
        onSubmitVoice={runVoicePayload}
        onSubmitMiaAnswer={runMiaAnswer}
      />

      <SendLenaSheet
        open={lenaOpen}
        projectId={project.id}
        onClose={() => setLenaOpen(false)}
        onSubmitPull={runLenaPull}
      />

      <Lod2ViewerModal
        open={lod2Open}
        projectId={project.id}
        dossier={project.site_dossier}
        onClose={() => setLod2Open(false)}
      />

      <EngineerExportModal
        open={exportOpen}
        project={project}
        onClose={() => setExportOpen(false)}
      />
    </main>
  );
};
