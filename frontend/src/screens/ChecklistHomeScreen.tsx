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
  PersonSimpleWalk,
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
  EXTERIOR_SIDES,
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
  type ExteriorSide,
  type ProjectState,
} from "../api/copilotApi";
import { CaptureScreen, type CaptureShotPayload } from "../components/CaptureScreen";
import { SettingsAddressSheet } from "../components/SettingsAddressSheet";
import { VoiceMiaSheet } from "../components/VoiceMiaSheet";
import { SendLenaSheet } from "../components/SendLenaSheet";
import { GuideSheet, type GuideSlot } from "../components/voice/GuideSheet";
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
  exteriorGuide?: boolean;
}

interface UploadFeedback {
  accepted: number;
  rejected: { file: string; reason: string; retryable?: boolean }[];
  notice?: string;
  retry: CaptureShotPayload[];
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
  if (it.type === "Image") return <ImageSquare size={18} weight="bold" />;
  if (t.includes("meter") && t.includes("number")) return <Barcode size={18} weight="bold" />;
  if (t.includes("meter") || t.includes("control") || t.includes("14a"))
    return <Lightning size={18} weight="bold" />;
  if (t.includes("when") || t.includes("date of birth"))
    return <CalendarBlank size={18} weight="bold" />;
  if (t.includes("pitch") || t.includes("neighbour") || t.includes("pv"))
    return <Compass size={18} weight="bold" />;
  if (t.includes("hot water") || t.includes("heat") || t.includes("solar thermal"))
    return <Thermometer size={18} weight="bold" />;
  return <ListChecks size={18} weight="bold" />;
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
  if (it.note) parts.push(it.note);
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
  const [error, setError] = useState<string | null>(null);

  // Non-blocking sheets & modals
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [voiceOpen, setVoiceOpen] = useState(false);
  const [lenaOpen, setLenaOpen] = useState(false);
  // Lena as on-site guide: she opens the camera per photo slot and hears back the result of every guided photo
  const [guideOpen, setGuideOpen] = useState(false);
  const [guideLive, setGuideLive] = useState(false);
  const [guidePhoto, setGuidePhoto] = useState<{ itemId: string; n: number } | null>(null);
  const guidedCapture = useRef(false);
  const [lod2Open, setLod2Open] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [capture, setCapture] = useState<{
    open: boolean;
    retakeOf?: string;
    target?: { itemId: string; partId: string; label: string };
    side?: ExteriorSide;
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
                   target: payload.target ?? context.target, side: payload.side ?? context.side };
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
      if ((shot.files?.length ?? 0) > 1 && !shot.replaces && !shot.side && !shot.voice_note) {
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
    const job: ToastJob = {
      id: tmpId, kind: "analyzing", eyebrow: "Capture & upload",
      title: shot.replaces ? "Analyzing retake…" : `Processing ${total} file${total === 1 ? "" : "s"}…`,
      subtitle: "You can keep working on the visit", affectedItemIds: [],
    };
    setRawJobs((prev) => [job, ...prev]);
    try {
      for (const request of requests) {
        try {
          const result = await copilotApi.ingest(project.id, request);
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
        subtitle: `Fetching Solar API, LoD2 roof & heritage for ${address.split(",")[0]}`,
        affectedItemIds: [],
      },
      ...prev,
    ]);
    try {
      const res = await copilotApi.setAddress(project.id, address);
      applyProjectUpdate(res);
      clearPendingJob(tmpId);
    } catch (err) {
      setRawJobs((prev) => prev.filter((j) => j.id !== tmpId));
      setError(err instanceof Error ? err.message : "Address lookup failed");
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
  const capturedSides = project.capture_360.sides;
  const exteriorCount = Object.keys(capturedSides).length;
  const exteriorGuide: ToastJob = {
    id: "exterior", kind: "angle_360", eyebrow: "Exterior capture", title: `360° Exterior · ${exteriorCount}/4 sides`,
    subtitle: "Choose the next side", affectedItemIds: [], exteriorGuide: true,
  };
  const finishJob: ToastJob = {
    id: "finish", kind: "warning", eyebrow: "Finish Gate",
    title: project.finish_readiness.ready ? "Ready to finish" :
      `Finish blocked · ${finishBlocking.length} ${finishBlocking.length === 1 ? "section" : "sections"}`,
    subtitle: project.finish_readiness.ready ? "Open to finish the visit" : "Review requirements and alerts",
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
        kind: retake ? "warning" : conflictCount || flag ? "conflict" : "ready",
        title: retake ? "Photo needs a retake" : conflictCount
          ? `${conflictCount} ${conflictCount === 1 ? "conflict" : "conflicts"}`
          : flag?.text ?? `${count} ${count === 1 ? "item" : "items"} to review`,
        subtitle: retake?.reason ?? (flag ? "Review the alert and its evidence" : "Tap to review"),
        eyebrow: delta.source === "address" ? "Site & Maps" : delta.source === "voice" ? "Transcript & Notes" : "Photo Review",
        affectedItemIds: ids,
        includesRoofSubInsights: delta.review_roof,
        delta,
      };
    }),
    ...(exteriorCount > 0 && exteriorCount < 4 && !project.capture_360.skipped ? [exteriorGuide] : []),
  ];
  const expandedJob = expandedToastId === "exterior" ? exteriorGuide :
    syncedJobs.find((job) => job.id === expandedToastId) ?? null;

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

  const setExteriorGuide = async (action: "skip" | "resume") => {
    try {
      applyProjectUpdate(await copilotApi.exteriorGuide(project.id, action));
      setExpandedToastId(action === "skip" ? null : "exterior");
    } catch (err) {
      await showReviewError(err);
    }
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
          icon={<House size={18} weight="bold" />}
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
              <Button key={id} size="sm" variant="gold" leftIcon={<Camera size={16} weight="bold" />}
                onClick={() => startSlotCapture(it, id)}>
                {label}
              </Button>
            ))}
          </div>
        )}
        {attachedPhotos.length > 0 && (
          <div className="grid grid-cols-1 gap-2 rounded-xl border-2 border-[#E6ECFF] bg-white p-2 sm:grid-cols-2">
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
          icon={<CubeFocus size={18} weight="bold" />}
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
          icon={<House size={18} weight="bold" />}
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
      const boxFiles = Array.from(
        new Set(flag.evidence.filter((e) => e.file && e.box).map((e) => e.file!))
      ).slice(0, 2);
      return (
        <div key={flag.key} className="space-y-2">
          <CalloutBanner
            tone={flag.level === "high" ? "danger" : "gold"}
            title={flag.text}
            tags={[
              flag.code ? flag.code.replace(/_/g, " ").toUpperCase() : "ALERT",
              ...(flag.item_titles.slice(0, 2) || []),
            ]}
            details={flag.explanation ?? undefined}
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
        <CalloutBanner tone="gold" title={flag.text} tags={["Retake required"]} details={flag.explanation ?? undefined} />
        {files.map((file) => (
          <div key={file} className="space-y-2">
            <PhotoWithBoxes file={file} evidence={flag.evidence} tone="gold" />
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="gold" onClick={() => {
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
    <div className="mx-auto max-w-2xl space-y-4 px-4 pt-4 pb-36 sm:px-6">
      {error && (
        <div className="flex items-center justify-between gap-2 rounded-2xl border-2 border-[#DC2626] bg-[#FEE8E8] px-3.5 py-2.5 text-xs font-extrabold text-[#991B1B]">
          <span>{error}</span>
          <Button size="sm" variant="ghost" onClick={() => setError(null)}>Dismiss</Button>
        </div>
      )}

      {uploadFeedback && (
        <div role="status" className="space-y-2 rounded-2xl border-2 border-[var(--reonic-blue-border)] bg-white p-3 text-sm text-[var(--reonic-navy)]">
          <div className="flex items-start justify-between gap-2">
            <p className="font-extrabold">{uploadFeedback.accepted} accepted · {uploadFeedback.rejected.length} rejected</p>
            <Button size="sm" variant="ghost" onClick={() => setUploadFeedback(null)}>Dismiss</Button>
          </div>
          {uploadFeedback.notice && <p>{uploadFeedback.notice}</p>}
          {uploadFeedback.rejected.length > 0 && (
            <ul className="max-h-40 list-disc space-y-1 overflow-y-auto pl-5 text-xs">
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

      {/* Navy Project Action Hub */}
      <SectionCard
        surface="navy"
        eyebrow={project.metadata.address || "Tap Pin Address to run Maps + LoD2"}
        title={project.metadata.name}
        subtitle={`${counts.filled}/${counts.total} filled · ${counts.confirmed} verified · ${counts.conflicts} conflicts`}
        icon={
          project.finished ? (
            <CheckCircle size={24} weight="bold" />
          ) : (
            <House size={24} weight="bold" />
          )
        }
        iconTone={project.finished ? "confirmed" : "onNavy"}
        headerRight={
          <Button
            size="sm"
            variant="onNavyOutline"
            aria-label="Customer metadata & address settings"
            onClick={() => setSettingsOpen(true)}
          >
            <GearSix size={18} weight="bold" />
          </Button>
        }
      >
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

        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            variant="gold"
            leftIcon={<MapPin size={16} weight="bold" />}
            onClick={() => setSettingsOpen(true)}
          >
            {project.metadata.address ? "Address Pin" : "Pin Address"}
          </Button>

          <Button
            size="sm"
            variant="onNavyOutline"
            leftIcon={<Microphone size={16} weight="bold" />}
            onClick={() => setVoiceOpen(true)}
          >
            Voice Note
          </Button>

          <Button
            size="sm"
            variant="gold"
            leftIcon={<PhoneCall size={16} weight="bold" />}
            onClick={() => setLenaOpen(true)}
          >
            Send Lena
          </Button>

          <Button
            size="sm"
            variant={guideLive ? "success" : "gold"}
            leftIcon={<PersonSimpleWalk size={16} weight="bold" />}
            onClick={() => { setExpandedToastId(null); setGuideOpen(true); }}
          >
            {guideLive ? "Back to Lena (live)" : "Walk with Lena"}
          </Button>

          <Button
            size="sm"
            variant="onNavyOutline"
            leftIcon={<UploadSimple size={16} weight="bold" />}
            onClick={() => batchUploadRef.current?.click()}
          >
            Upload photos or transcript
          </Button>

          {project.finished ? (
            <Button
              size="sm"
              variant="success"
              leftIcon={<FileCode size={16} weight="bold" />}
              onClick={() => setExportOpen(true)}
            >
              Engineer JSON
            </Button>
          ) : (
            <Button
              size="sm"
              variant="success"
              leftIcon={<CheckCircle size={16} weight="bold" />}
              onClick={handleFinish}
              disabled={finishing}
            >
              {finishing ? "Checking…" : "Finish"}
            </Button>
          )}
        </div>
      </SectionCard>

      {/* ROOT 3D PROPERTY & ROOF MODEL HERO (immediately visible after address lookup) */}
      {project.site_dossier && (
        <SectionCard
          eyebrow="3D Property & Solar Twin"
          title="3D Roof Model & Measurements"
          subtitle={project.site_dossier.formatted || project.site_dossier.address}
          icon={<CubeFocus size={22} weight="bold" />}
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
          eyebrow="Conflicts Detected"
          title={`Resolve ${conflictItems.length} Disagreement${conflictItems.length === 1 ? "" : "s"}`}
          subtitle="Multiple sources disagree — tap one option per card to resolve"
          icon={<WarningCircle size={22} weight="bold" />}
          iconTone="danger"
          attentionBadge
        >
          <div className="space-y-2.5">
            {conflictItems.map((item) => renderChecklistItem(item))}
          </div>
        </SectionCard>
      )}

      {/* Declutter Filter Bar */}
      <div className="flex items-center justify-between gap-2 px-1">
        <span className="text-xs font-extrabold tracking-wide text-[#586A9C] uppercase">
          Checklist Sections
        </span>
        <button
          type="button"
          onClick={() => setShowAllItems((v) => !v)}
          className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border-2 border-[#C7D4F5] bg-white px-3 py-1 text-xs font-extrabold text-[#071B71] hover:bg-[#E6ECFF]"
        >
          {showAllItems ? <EyeSlash size={14} weight="bold" /> : <Eye size={14} weight="bold" />}
          <span>{showAllItems ? "Focused View" : `All ${dedupedItems.length} Fields`}</span>
        </button>
      </div>

      {/* SECTION 01: BUILDING & CUSTOMER */}
      <SectionCard
        eyebrow="Section 01"
        title="Building & Customer"
        icon={<House size={22} weight="bold" />}
        iconTone="navy"
        progressText={sectionProgress("building")}
        attentionBadge={blockingSegments.has("building")}
        collapsible
      >
        <div className="space-y-2.5">
          {renderFlags(highFlagsBySection.building)}
          {sectionItems.building.map((item) => renderChecklistItem(item))}
        </div>
      </SectionCard>

      {/* SECTION 02: SITE, SOLAR & MAPS + LOD2 3D */}
      <SectionCard
        eyebrow="Section 02 · Maps + LoD2 Agent"
        title="Site & Solar Potential"
        subtitle={project.metadata.address || "Pin address to load roof area, heritage & 3D solar model"}
        icon={<Sun size={22} weight="bold" />}
        iconTone="gold"
        progressText={sectionProgress("site_geo")}
        attentionBadge={blockingSegments.has("site_geo")}
        collapsible
      >
        <div className="space-y-3">
          {renderFlags(highFlagsBySection.site_geo)}
          {sectionItems.site_geo.map((item) => renderChecklistItem(item))}
        </div>
      </SectionCard>

      {/* SECTION 03: ROOF & ROTATING 3D SWATCHES */}
      <SectionCard
        eyebrow="Section 03 · Roof & 3D AI"
        title="Roof Tiles & Condition"
        subtitle={
          project.roof_insights?.exterior_angles
            ? `360° Exterior: ${exteriorCount}/4 sides`
            : "Snap roof photo or tap 3D swatch directly"
        }
        icon={<CubeFocus size={22} weight="bold" />}
        iconTone="royal"
        progressText={sectionProgress("roof")}
        attentionBadge={blockingSegments.has("roof")}
        collapsible
      >
        <div className="space-y-3">
          {renderFlags(highFlagsBySection.roof)}
          <Button size="sm" variant="outline" leftIcon={<Compass size={18} weight="bold" />}
            onClick={() => project.capture_360.skipped ? void setExteriorGuide("resume") : setExpandedToastId("exterior")}>
            {exteriorCount === 4 ? "View exterior photos" : exteriorCount > 0 ? "Resume exterior capture" : "Capture exterior sides"}
          </Button>
          {sectionItems.roof.filter((i) => i.title === "Tile type").map((item) => renderChecklistItem(item))}
          {renderRoofSubCards()}
          {sectionItems.roof.filter((i) => i.title !== "Tile type").map((item) => renderChecklistItem(item))}
        </div>
      </SectionCard>

      {/* SECTION 04: ELECTRICAL & METER CABINET */}
      <SectionCard
        eyebrow="Section 04 · Electrical Bot"
        title="Electrical & Meter Cabinet"
        icon={<Lightning size={22} weight="bold" />}
        iconTone="gold"
        progressText={sectionProgress("electrical")}
        attentionBadge={blockingSegments.has("electrical")}
        collapsible
      >
        <div className="space-y-2.5">
          {renderFlags(highFlagsBySection.electrical)}
          {sectionItems.electrical.map((item) => renderChecklistItem(item))}
        </div>
      </SectionCard>

      {/* SECTION 05: HEATING, VOICE & MIA */}
      <SectionCard
        eyebrow="Section 05 · Voice, Heating & Wishes"
        title="Heating, Hot Water & Wishes"
        subtitle={
          project.voice_notes.length || project.transcript_label
            ? `${project.voice_notes.length} notes${project.transcript_label ? ` · ${project.transcript_label}` : ""}`
            : undefined
        }
        icon={<Microphone size={22} weight="bold" />}
        iconTone="navy"
        progressText={sectionProgress("voice_heating")}
        attentionBadge={blockingSegments.has("voice_heating")}
        collapsible
      >
        <div className="space-y-2.5">
          {renderFlags(highFlagsBySection.voice_heating)}
          {sectionItems.voice_heating.map((item) => renderChecklistItem(item))}

          {project.voice_notes.length > 0 && (
            <div className="rounded-2xl border-2 border-[#C7D4F5] bg-[#F2F5FC] p-3">
              <p className="mb-1 flex items-center gap-1.5 text-xs font-extrabold text-[#071B71] uppercase">
                <NotePencil size={15} weight="bold" />
                Voice & Mia Notes ({project.voice_notes.length})
              </p>
              <ul className="space-y-1 text-xs font-semibold text-[#394B82]">
                {project.voice_notes.slice(-4).map((n, i) => (
                  <li key={i} className="truncate">• {n}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </SectionCard>

      {/* END-OF-VISIT WRAP-UP: SEND LENA TO TIDY UP OR FINISH */}
      <SectionCard
        surface="navy"
        eyebrow="Wrap Up Site Visit"
        title="Ready to Finish?"
        subtitle="Send Lena to follow up on missing or conflicted details, verify answers, then Finish."
        icon={<PhoneCall size={22} weight="bold" />}
      >
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <Button
            variant="gold"
            size="md"
            leftIcon={<PhoneCall size={18} weight="bold" />}
            onClick={() => setLenaOpen(true)}
          >
            Send Lena to Tidy Up
          </Button>
          {project.finished ? (
            <Button
              variant="success"
              size="md"
              leftIcon={<FileCode size={18} weight="bold" />}
              onClick={() => setExportOpen(true)}
            >
              View Engineer JSON
            </Button>
          ) : (
            <Button
              variant="success"
              size="md"
              leftIcon={<CheckCircle size={18} weight="bold" />}
              onClick={handleFinish}
              disabled={finishing}
            >
              Finish Project
            </Button>
          )}
        </div>
      </SectionCard>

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
          <div className="flex flex-wrap items-center justify-between gap-2">
            {expandedJob.finishBlocking ? (
              <>
                <Button variant="outline" onClick={() => setExpandedToastId(null)}>Back to Checklist</Button>
                {project.finish_readiness.ready && (
                  <Button variant="success" disabled={finishing} onClick={handleFinish}>
                    {finishing ? "Checking…" : "Finish Project"}
                  </Button>
                )}
              </>
            ) : expandedJob.exteriorGuide ? (
              <Button variant="outline" onClick={() => exteriorCount === 4
                ? setExpandedToastId(null) : void setExteriorGuide("skip")}>
                {exteriorCount === 4 ? "Done" : "Skip exterior capture"}
              </Button>
            ) : (
              <>
                <Button variant="outline" disabled={bulkConfirming} onClick={() => void dismissJob(expandedJob.id)}>
                  Keep estimates
                </Button>
                {(expandedJob.affectedItemIds.some((id) => byId[id]?.status === "filled") ||
                  expandedJob.includesRoofSubInsights) && (
                  <Button variant="success" disabled={bulkConfirming} onClick={async () => {
                    setBulkConfirming(true);
                    setError(null);
                    try {
                      const estimates = expandedJob.affectedItemIds.map((id) => byId[id])
                        .filter((item) => item?.status === "filled" && !isHumanVerified(item));
                      if (estimates.length) applyProjectUpdate(await copilotApi.confirmItems(project.id, estimates));
                      if (expandedJob.includesRoofSubInsights) {
                        for (const field of ["mossiness", "roof_condition"] as const) {
                          if (project.roof_insights[field].review_state === "ai_estimate" &&
                              !(await reviewRoofSub(field, "confirm"))) return;
                        }
                      }
                    } catch (err) {
                      await showReviewError(err);
                    } finally {
                      setBulkConfirming(false);
                    }
                  }}>
                    {bulkConfirming ? "Saving…" : "Confirm estimates"}
                  </Button>
                )}
              </>
            )}
          </div>
        )}
      >
        {error && <p className="text-sm font-bold text-[var(--status-danger)]" role="alert">{error}</p>}
        {expandedJob?.finishBlocking && (
          project.finish_readiness.ready ? (
            <p className="text-sm font-bold">Required answers and alerts are complete.</p>
          ) : finishBlocking.map((section) => (
            <section key={section.segment} className="space-y-2">
              <h3 className="text-sm font-extrabold text-[var(--reonic-navy)]">{section.segment}</h3>
              {section.blockers.map((blocker) => {
                const flag = project.checklist.flags.find((f) => f.key === blocker.flag_key);
                const item = byId[blocker.item_id];
                const key = blocker.flag_key ?? `${blocker.item_id}-${blocker.part_id ?? ""}`;
                return (
                  <div key={key} className="space-y-2">
                    {flag ? renderAlert(flag) : (
                      <>
                        <p className="text-xs font-bold text-[var(--status-danger)]">{blocker.reason}</p>
                        {item && renderChecklistItem(item, blocker.part_id)}
                      </>
                    )}
                  </div>
                );
              })}
            </section>
          ))
        )}

        {expandedJob?.exteriorGuide && (
          <div className="grid grid-cols-2 gap-3">
            {EXTERIOR_SIDES.map((side) => (
              <div key={side} className="space-y-2 rounded-xl border-2 border-[var(--reonic-blue-border)] bg-white p-3">
                <p className="text-sm font-extrabold capitalize">{side}</p>
                {capturedSides[side] ? (
                  <PhotoWithBoxes file={capturedSides[side]} evidence={[]} tone="green" />
                ) : (
                  <Button size="sm" variant="gold" onClick={() => {
                    setExpandedToastId(null);
                    setCapture({ open: true, side });
                  }}>Take {side} photo</Button>
                )}
              </div>
            ))}
          </div>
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
      <GuideSheet
        open={guideOpen && !capture.open}
        project={project}
        photoEvent={guidePhoto}
        onCompact={() => setGuideOpen(false)}
        onLiveChange={setGuideLive}
        onProjectUpdate={applyProjectUpdate}
        onOpenCamera={(slot: GuideSlot) => {
          guidedCapture.current = true;
          setCapture({ open: true, target: { itemId: slot.item_id, partId: slot.part_id, label: slot.title } });
        }}
        onDemoPhoto={(slot: GuideSlot, file: string) => {
          const target = { itemId: slot.item_id, partId: slot.part_id, label: slot.title };
          void runCaptureShot({ demo: [file], target }, { target }).then(() =>
            setGuidePhoto((p) => ({ itemId: slot.item_id, n: (p?.n ?? 0) + 1 })));
        }}
      />

      <CaptureScreen
        open={capture.open}
        retakeOf={capture.retakeOf}
        targetLabel={capture.target?.label ?? (capture.side ? `${capture.side} side of the house` : undefined)}
        singlePhoto={Boolean(capture.side || capture.retakeOf)}
        onClose={() => setCapture({ open: false })}
        onShot={(payload) => {
          const target = capture.target;
          const guided = guidedCapture.current && target;
          guidedCapture.current = false;
          void runCaptureShot(payload).then(() => {
            if (guided && target) {
              setGuidePhoto((p) => ({ itemId: target.itemId, n: (p?.n ?? 0) + 1 }));
              setGuideOpen(true);
            }
          });
        }}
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
    </div>
  );
};
