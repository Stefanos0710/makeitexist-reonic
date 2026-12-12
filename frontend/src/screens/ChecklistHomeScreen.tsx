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

function hasConcreteAiPrediction(it?: ApiItem): boolean {
  if (!it || it.title === "Photo quality check") return false;
  if (it.status === "conflict") return true;
  if (it.status === "missing") return false;
  const hasVal = Array.isArray(it.value)
    ? it.value.length > 0
    : it.value !== null && String(it.value).trim() !== "";
  return hasVal ? !isHumanVerified(it) : false;
}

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

function toToastKind(kind: BatchDelta["toast_kind"]): ToastItem["kind"] {
  if (kind === "retake") return "warning";
  if (kind === "alert" || kind === "conflict") return "conflict";
  if (kind === "guide_360") return "angle_360";
  return "ready";
}

interface ChecklistHomeScreenProps {
  initialProject: ProjectState;
  onUpdateSummary?: () => void;
}

export const ChecklistHomeScreen: React.FC<ChecklistHomeScreenProps> = ({
  initialProject,
  onUpdateSummary,
}) => {
  const batchUploadRef = useRef<HTMLInputElement | null>(null);
  const [project, setProject] = useState<ProjectState>(initialProject);
  const [showAllItems, setShowAllItems] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Non-blocking sheets & modals
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [voiceOpen, setVoiceOpen] = useState(false);
  const [lenaOpen, setLenaOpen] = useState(false);
  const [lod2Open, setLod2Open] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [capture, setCapture] = useState<{ open: boolean; retakeOf?: string }>({
    open: false,
  });

  // Finish Gate UI feedback
  const [blockingSegments, setBlockingSegments] = useState<Set<string>>(new Set());

  // Expandable Step-by-Step Toast Stack (live-synced against project state!)
  const [rawJobs, setRawJobs] = useState<ToastJob[]>([]);
  const [expandedToastId, setExpandedToastId] = useState<string | null>(null);

  const byId = useMemo(
    () => Object.fromEntries(project.checklist.items.map((i) => [i.id, i])),
    [project]
  );

  const applyProjectUpdate = (next: ProjectState) => {
    setProject(next);
    if (next.finish_readiness.ready) {
      setBlockingSegments(new Set());
    }
    onUpdateSummary?.();
  };

  /**
   * Pushes a finished batch_delta into Toast Stack AND automatically supersedes any older
   * pending review toast whose items were updated or replaced by a newer batch/conflict.
   */
  const pushDeltaJob = (
    tempId: string,
    res: ProjectState & { batch_delta: BatchDelta },
    opts?: { replaces?: string }
  ) => {
    const d = res.batch_delta;
    const resById = Object.fromEntries(res.checklist.items.map((i) => [i.id, i]));
    const affected = d.affected_item_ids.filter((id) => hasConcreteAiPrediction(resById[id]));
    const touchesRoofTile = affected.some(
      (id) => resById[id]?.title === "Tile type" || res.roof_insights?.tile_item_id === id
    );
    const hasUnconfirmedRoofSub =
      Boolean(res.roof_insights?.mossiness?.value && res.roof_insights.mossiness.review_state !== "confirmed_by_user" && res.roof_insights.mossiness.review_state !== "corrected_by_user") ||
      Boolean(res.roof_insights?.roof_condition?.value && res.roof_insights.roof_condition.review_state !== "confirmed_by_user" && res.roof_insights.roof_condition.review_state !== "corrected_by_user");

    const highFlags = d.new_flags.filter((f) => f.level === "high");
    const nothingNew =
      !affected.length &&
      !highFlags.length &&
      !d.rejected_photos.length &&
      !d.new_conflicts.length &&
      d.toast_kind !== "guide_360" &&
      !(touchesRoofTile && hasUnconfirmedRoofSub);

    const claimed = new Set(affected);

    setRawJobs((prev) => {
      const cleaned = prev
        .filter((j) => j.id !== tempId)
        .filter((j) => !(opts?.replaces && j.delta?.rejected_photos.some((r) => r.file === opts.replaces)))
        .map((j) => {
          if (j.kind === "analyzing" || j.finishBlocking || !j.affectedItemIds.length) return j;
          const remaining = j.affectedItemIds.filter((id) => !claimed.has(id));
          if (remaining.length === 0 && !(j.delta?.new_flags.some((f) => f.level === "high"))) {
            return null;
          }
          return { ...j, affectedItemIds: remaining };
        })
        .filter((j): j is ToastJob => j !== null);

      if (nothingNew) return cleaned;

      const nextJob: ToastJob = {
        id: d.batch_id,
        kind: toToastKind(d.toast_kind),
        title: d.toast_title,
        subtitle: d.toast_subtitle,
        eyebrow:
          d.source === "address"
            ? "Google Maps + LoD2 Agent"
            : d.source === "voice"
            ? "Voice & Mia Agent"
            : "Vision Pipeline",
        affectedItemIds: affected,
        includesRoofSubInsights:
          touchesRoofTile || affected.some((id) => id === res.roof_insights?.tile_item_id),
        delta: d,
      };
      return [nextJob, ...cleaned];
    });
  };

  // --- ASYNC NON-BLOCKING PIPELINE TRIGGERS ---

  const runCaptureShot = async (payload: CaptureShotPayload) => {
    const replaces = payload.replaces ?? capture.retakeOf;
    setCapture({ open: false });
    const tmpId = `analyzing-cam-${Date.now()}`;
    setRawJobs((prev) => [
      {
        id: tmpId,
        kind: "analyzing",
        eyebrow: "Vision Pipeline",
        title: replaces ? "Analyzing retake…" : "Analyzing photo…",
        subtitle: "Sorting, OCR & cross-checking checklist",
        affectedItemIds: [],
      },
      ...prev.filter((j) => !(replaces && j.delta?.rejected_photos.some((r) => r.file === replaces))),
    ]);

    try {
      const res = await copilotApi.ingest(project.id, { ...payload, replaces });
      applyProjectUpdate(res);
      pushDeltaJob(tmpId, res, { replaces });
    } catch (err) {
      setRawJobs((prev) => prev.filter((j) => j.id !== tmpId));
      setError(err instanceof Error ? err.message : "Photo ingest failed");
    }
  };

  const runAddressPin = async (address: string) => {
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
      pushDeltaJob(tmpId, res);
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
      pushDeltaJob(tmpId, res);
    } catch (err) {
      setRawJobs((prev) => prev.filter((j) => j.id !== tmpId));
      setError(err instanceof Error ? err.message : "Voice extraction failed");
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
      pushDeltaJob(tmpId, res);
    } catch (err) {
      setRawJobs((prev) => prev.filter((j) => j.id !== tmpId));
      setError(err instanceof Error ? err.message : "Mia update failed");
    }
  };

  // --- REVIEW ACTIONS ---

  const reviewItem = async (body: Record<string, unknown>) => {
    try {
      const next = await copilotApi.reviewItem(project.id, body);
      applyProjectUpdate(next);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Review update failed");
    }
  };

  const reviewRoofSub = async (
    field: "mossiness" | "roof_condition",
    action: "confirm" | "override" | "dismiss",
    value?: string
  ) => {
    try {
      const next = await copilotApi.reviewRoofSub(project.id, { field, action, value });
      applyProjectUpdate(next);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Roof update failed");
    }
  };

  const handleFinish = async () => {
    try {
      const r = await copilotApi.finishProject(project.id);
      const updated = { ...project, finished: r.finished, finish_readiness: r };
      applyProjectUpdate(updated);
      if (r.finished) {
        setRawJobs((prev) => prev.filter((j) => !j.finishBlocking));
        setExportOpen(true);
        return;
      }
      const segs = new Set(
        r.blocking_sections.flatMap((b) =>
          b.item_ids.map((id) => (byId[id] ? classifySection(byId[id]) : ""))
        )
      );
      setBlockingSegments(segs);
      setRawJobs((prev) => [
        {
          id: `finish-${Date.now()}`,
          kind: "warning",
          eyebrow: "Finish Gate",
          title: `Finish blocked · ${r.blocking_sections.length} sections`,
          subtitle: "Tap to jump to missing required items",
          affectedItemIds: r.blocking_sections.flatMap((b) =>
            b.item_ids.filter((id) => Boolean(byId[id]))
          ),
          finishBlocking: r.blocking_sections,
        },
        ...prev.filter((j) => !j.finishBlocking),
      ]);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Finish check failed");
    }
  };

  // --- LIVE TWO-WAY SYNC BETWEEN ROOT CHECKLIST & TOAST STACK ---

  const syncedJobs = useMemo<ToastJob[]>(() => {
    const flagsByKey = new Map(project.checklist.flags.map((f) => [f.key, f]));
    const ri = project.roof_insights;

    return rawJobs
      .map((job) => {
        if (job.kind === "analyzing") return job;
        if (job.finishBlocking) {
          return project.finish_readiness.ready ? null : job;
        }
        if (job.delta?.rejected_photos.length) {
          // Stays until replacement photo clears it or user dismisses
          const stillRejected = job.delta.rejected_photos.some((r) =>
            project.photos.includes(r.file)
          );
          return stillRejected ? job : null;
        }
        if (job.delta?.toast_kind === "guide_360") {
          return (ri?.exterior_angles ?? 0) >= 4 ? null : job;
        }

        const unresolvedIds = job.affectedItemIds.filter((id) => hasConcreteAiPrediction(byId[id]));

        const activeFlags = (job.delta?.new_flags ?? []).filter((f) => {
          const liveFlag = flagsByKey.get(f.key);
          return liveFlag && liveFlag.level === "high" && !liveFlag.acknowledged;
        });

        const unconfirmedMoss =
          Boolean(job.includesRoofSubInsights && ri?.mossiness?.value) &&
          ri.mossiness.review_state !== "confirmed_by_user" &&
          ri.mossiness.review_state !== "corrected_by_user";
        const unconfirmedCond =
          Boolean(job.includesRoofSubInsights && ri?.roof_condition?.value) &&
          ri.roof_condition.review_state !== "confirmed_by_user" &&
          ri.roof_condition.review_state !== "corrected_by_user";

        if (
          unresolvedIds.length === 0 &&
          activeFlags.length === 0 &&
          !unconfirmedMoss &&
          !unconfirmedCond
        ) {
          return null; // Resolved directly in Root Checklist -> vanish cleanly!
        }

        const conflicts = unresolvedIds.filter((id) => byId[id]?.status === "conflict");
        const nextKind: ToastItem["kind"] =
          conflicts.length > 0 || activeFlags.length > 0 ? "conflict" : job.kind;

        const uniqueUnresolved = uniqueByTitle(
          unresolvedIds.map((id) => byId[id]).filter((it): it is ApiItem => Boolean(it))
        );
        const remainingCount =
          uniqueUnresolved.length + (unconfirmedMoss ? 1 : 0) + (unconfirmedCond ? 1 : 0);

        const nextTitle =
          conflicts.length > 0
            ? `${conflicts.length} conflict${conflicts.length === 1 ? "" : "s"}`
            : activeFlags.length > 0
            ? activeFlags[0].text
            : job.delta?.source === "address"
            ? `Address lookup · ${remainingCount} filled`
            : job.delta?.source === "voice"
            ? `Voice & Transcript · ${remainingCount} filled`
            : `${remainingCount} item${remainingCount === 1 ? "" : "s"} filled`;

        const nextSubtitle = conflicts.length
          ? `${conflicts.length} conflict · Tap to pick`
          : activeFlags.length
          ? `${activeFlags[0].text}`
          : `${remainingCount} item${remainingCount === 1 ? "" : "s"} left · Tap to review`;

        return {
          ...job,
          kind: nextKind,
          title: nextTitle,
          affectedItemIds: unresolvedIds,
          subtitle: nextSubtitle,
        };
      })
      .filter((j): j is ToastJob => j !== null);
  }, [rawJobs, byId, project]);

  const expandedJob = syncedJobs.find((j) => j.id === expandedToastId) ?? null;

  const dismissJob = (id: string) => {
    setRawJobs((prev) => prev.filter((j) => j.id !== id));
    setExpandedToastId((curr) => (curr === id ? null : curr));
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
      if (!showAllItems && it.type === "Image" && photosOf(it).length === 0 && it.status === "missing") {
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

  const renderChecklistItem = (it: ApiItem) => {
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
          onDismiss={() => reviewItem({ action: "dismiss", item_id: it.id })}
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
              ? ["ASAP", "In 1–3 months", "In 3–6 months", "Later"]
              : it.options.length
              ? it.options
              : undefined
          }
          status={displayStatus}
          confidence={
            it.confidence >= 0.5 && (displayStatus === "ai_preliminary" || displayStatus === "needs_review")
              ? it.confidence
              : undefined
          }
          evidenceSummary={evidenceSummary(it)}
          editableValue={it.type !== "Image"}
          conflictChoices={parseConflictChoices(it)}
          onSnapPhoto={it.type === "Image" ? () => setCapture({ open: true }) : undefined}
          onConfirm={
            it.value != null && it.value !== ""
              ? () => reviewItem({ action: "confirm", item_id: it.id })
              : undefined
          }
          onDismiss={() => reviewItem({ action: "dismiss", item_id: it.id })}
          onChangeValue={(v) =>
            reviewItem({ action: "override", item_id: it.id, value: asValue(v) })
          }
          onResolveConflict={(v) =>
            reviewItem({ action: "override", item_id: it.id, value: asValue(v) })
          }
        />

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
                ? `Add to ${flag.append_note.item_title}`
                : !flag.acknowledged
                ? "Acknowledge"
                : undefined
            }
            actionDoneLabel="Added & Resolved"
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
            onDismiss={
              !flag.acknowledged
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
  }));

  return (
    <div className="mx-auto max-w-2xl space-y-4 px-4 pt-4 pb-36 sm:px-6">
      {error && (
        <div className="flex items-center justify-between gap-2 rounded-2xl border-2 border-[#DC2626] bg-[#FEE8E8] px-3.5 py-2.5 text-xs font-extrabold text-[#991B1B]">
          <span>{error}</span>
          <button type="button" onClick={() => setError(null)} className="cursor-pointer underline">
            Dismiss
          </button>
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
          accept="image/jpeg,image/png,image/*"
          multiple
          hidden
          onChange={(e) => {
            const files = Array.from(e.target.files ?? []);
            e.target.value = "";
            if (files.length) runCaptureShot({ files });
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
            variant="onNavyOutline"
            leftIcon={<UploadSimple size={16} weight="bold" />}
            onClick={() => batchUploadRef.current?.click()}
          >
            Upload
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
            >
              Finish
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
            {conflictItems.map(renderChecklistItem)}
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
          {sectionItems.building.map(renderChecklistItem)}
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
          {sectionItems.site_geo.map(renderChecklistItem)}
        </div>
      </SectionCard>

      {/* SECTION 03: ROOF & ROTATING 3D SWATCHES */}
      <SectionCard
        eyebrow="Section 03 · Roof & 3D AI"
        title="Roof Tiles & Condition"
        subtitle={
          project.roof_insights?.exterior_angles
            ? `360° Exterior: ${project.roof_insights.exterior_angles}/4 angles`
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
          {sectionItems.roof.filter((i) => i.title === "Tile type").map(renderChecklistItem)}
          {renderRoofSubCards()}
          {sectionItems.roof.filter((i) => i.title !== "Tile type").map(renderChecklistItem)}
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
          {sectionItems.electrical.map(renderChecklistItem)}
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
          {sectionItems.voice_heating.map(renderChecklistItem)}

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
        onDismissToast={dismissJob}
        onCameraClick={() => {
          setExpandedToastId(null);
          setCapture({ open: true });
        }}
      />

      {/* EXPANDABLE REVIEW SHEET FROM TOAST QUEUE */}
      <ReviewSheet
        open={Boolean(expandedJob)}
        eyebrow={expandedJob?.eyebrow}
        title={expandedJob?.title ?? ""}
        onCompactToToast={() => setExpandedToastId(null)}
        onQuickCamera={() => {
          setExpandedToastId(null);
          setCapture({ open: true });
        }}
        footer={
          expandedJob && (() => {
            const hasConfirmableAi =
              expandedJob.affectedItemIds.some((id) => {
                const it = byId[id];
                return Boolean(it && it.status === "filled" && !isHumanVerified(it));
              }) ||
              Boolean(
                expandedJob.includesRoofSubInsights &&
                  ((project.roof_insights?.mossiness?.value &&
                    project.roof_insights.mossiness.review_state !== "confirmed_by_user" &&
                    project.roof_insights.mossiness.review_state !== "corrected_by_user") ||
                    (project.roof_insights?.roof_condition?.value &&
                      project.roof_insights.roof_condition.review_state !== "confirmed_by_user" &&
                      project.roof_insights.roof_condition.review_state !== "corrected_by_user"))
              );
            const hasHighAlerts = (expandedJob.delta?.new_flags ?? []).some(
              (f) => f.level === "high" && !f.acknowledged
            );

            return (
              <div className="flex items-center justify-between gap-2">
                <Button variant="outline" size="md" onClick={() => dismissJob(expandedJob.id)}>
                  {expandedJob.finishBlocking
                    ? "Back to Checklist"
                    : hasConfirmableAi
                    ? "Keep AI"
                    : "Close"}
                </Button>

                {expandedJob.delta?.rejected_photos.length ? (
                  <Button
                    variant="gold"
                    size="md"
                    leftIcon={<Camera size={18} weight="bold" />}
                    onClick={() => {
                      const file = expandedJob.delta!.rejected_photos[0].file;
                      setExpandedToastId(null);
                      setCapture({ open: true, retakeOf: file });
                    }}
                  >
                    Retake Photo
                  </Button>
                ) : expandedJob.delta?.toast_kind === "guide_360" ? (
                  <Button
                    variant="gold"
                    size="md"
                    leftIcon={<Camera size={18} weight="bold" />}
                    onClick={() => {
                      setExpandedToastId(null);
                      setCapture({ open: true });
                    }}
                  >
                    Snap Next Angle
                  </Button>
                ) : expandedJob.finishBlocking ? (
                  <Button
                    variant="gold"
                    size="md"
                    leftIcon={<PhoneCall size={18} weight="bold" />}
                    onClick={() => {
                      dismissJob(expandedJob.id);
                      setLenaOpen(true);
                    }}
                  >
                    Send Lena to Tidy Up
                  </Button>
                ) : hasConfirmableAi || hasHighAlerts ? (
                  <Button
                    variant="success"
                    size="md"
                    leftIcon={<CheckCircle size={18} weight="bold" />}
                    onClick={async () => {
                      for (const id of expandedJob.affectedItemIds) {
                        const it = byId[id];
                        if (it && it.status === "filled" && !isHumanVerified(it)) {
                          await reviewItem({ action: "confirm", item_id: id });
                        }
                      }
                      if (expandedJob.includesRoofSubInsights) {
                        if (project.roof_insights?.mossiness?.value) {
                          await reviewRoofSub("mossiness", "confirm");
                        }
                        if (project.roof_insights?.roof_condition?.value) {
                          await reviewRoofSub("roof_condition", "confirm");
                        }
                      }
                      for (const f of expandedJob.delta?.new_flags ?? []) {
                        if (f.level === "high" && !f.acknowledged) {
                          await reviewItem({ action: "acknowledge_flag", flag_key: f.key });
                        }
                      }
                      dismissJob(expandedJob.id);
                    }}
                  >
                    {hasConfirmableAi ? "Confirm All" : "Acknowledge & Close"}
                  </Button>
                ) : null}
              </div>
            );
          })()
        }
      >
        {/* Blurry / Unusable Retake Cards */}
        {expandedJob?.delta?.rejected_photos.map((rej) => {
          const flag = project.checklist.flags.find((f) => f.key === rej.flag_key);
          return (
            <div key={rej.file} className="space-y-2.5">
              <CalloutBanner
                tone="gold"
                title={rej.reason}
                tags={rej.quality_issues.length ? rej.quality_issues : ["Blurry"]}
                details={flag?.explanation ?? "Retake sharp, well-lit photo."}
              />
              <PhotoWithBoxes file={rej.file} evidence={flag?.evidence ?? []} tone="gold" />
            </div>
          );
        })}

        {/* 360° Exterior Guide */}
        {expandedJob?.delta?.toast_kind === "guide_360" && (
          <div className="space-y-3">
            <CalloutBanner
              tone="gold"
              title={`360° House View (${project.roof_insights?.exterior_angles ?? 1}/4 sides)`}
              tags={["3D Roof Model", "All Sides Needed"]}
              details="Snap Front, Left, Back, and Right house angles so the 3D reconstruction captures dormers and shading."
            />
            <div className="grid grid-cols-4 gap-2">
              {["Front", "Left", "Back", "Right"].map((side, idx) => {
                const done = idx < (project.roof_insights?.exterior_angles ?? 0);
                return (
                  <div
                    key={side}
                    className={`rounded-2xl border-2 p-2.5 text-center ${
                      done
                        ? "border-[#16A34A] bg-[#E7F9EE] text-[#117A37]"
                        : "border-dashed border-[#C7D4F5] bg-white text-[#586A9C]"
                    }`}
                  >
                    <p className="text-xs font-extrabold">{side}</p>
                    <p className="mt-0.5 text-[11px] font-bold">{done ? "Done ✓" : "Snap"}</p>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Critical High Flags & Bounding Boxes */}
        {expandedJob?.delta?.new_flags
          .filter((f) => {
            if (f.code === "retake_photo" || f.level !== "high") return false;
            const liveFlag = project.checklist.flags.find((x) => x.key === f.key) ?? f;
            return !liveFlag.acknowledged;
          })
          .map((f) => {
            const liveFlag = project.checklist.flags.find((x) => x.key === f.key) ?? f;
            return renderFlags([liveFlag]);
          })}

        {/* Compact 3D Roof Parameters Summary inside Address ReviewSheet (live interactive 3D sits in Section 02) */}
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

        {/* Rotating 3D Roof Swatches inside Review Sheet if Roof was updated */}
        {expandedJob?.includesRoofSubInsights && renderRoofSubCards()}

        {/* Affected Checklist Items (deduplicated across PV/HP twins; QA & unfilled items omitted unless Finish Gate) */}
        {expandedJob &&
          uniqueByTitle(
            expandedJob.affectedItemIds
              .map((id) => byId[id])
              .filter((it): it is ApiItem =>
                expandedJob.finishBlocking ? Boolean(it) && it.title !== "Photo quality check" : hasConcreteAiPrediction(it)
              )
          ).map(renderChecklistItem)}
      </ReviewSheet>

      {/* CAPTURE SCREEN, SETTINGS/ADDRESS, VOICE/MIA, LOD2 VIEWER, EXPORT */}
      <CaptureScreen
        open={capture.open}
        retakeOf={capture.retakeOf}
        onClose={() => setCapture({ open: false })}
        onShot={runCaptureShot}
      />

      <SettingsAddressSheet
        open={settingsOpen}
        customerName={project.metadata.name}
        phone={project.metadata.phone}
        address={project.metadata.address}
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
        onPulled={(res) => {
          applyProjectUpdate(res);
          pushDeltaJob(`lena-${Date.now()}`, res);
        }}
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
