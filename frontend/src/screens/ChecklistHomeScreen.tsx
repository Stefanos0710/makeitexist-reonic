import React, { useEffect, useMemo, useState } from "react";
import {
  House,
  Buildings,
  Warehouse,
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
  NotePencil,
  FileCode,
  Camera,
  CalendarBlank,
  Compass,
  Coins,
  ShieldWarning,
} from "@phosphor-icons/react";
import {
  Button,
  CalloutBanner,
  ChecklistRow,
  OptionTile,
  ReviewSheet,
  SectionCard,
  StatusBadge,
  ToastDock,
  type ToastItem,
} from "../design-system";
import {
  CameraScreen,
  type RealRoofCapturePayload,
} from "../components/CameraScreen";
import { SettingsAddressSheet } from "../components/SettingsAddressSheet";
import { EngineerExportModal } from "../components/EngineerExportModal";
import { Roof3DFieldCard } from "../components/roof/Roof3DFieldCard";
import type { CardId } from "../components/roof/roofTypes";
import { analyzeRoofLive } from "../api/roofApi";
import { analyzeTranscript, pullAgentCall, sendTextNote, uploadVoiceNote, VoiceApiError, VOICE_VISIT_DEFAULT } from "../api/voiceApi";
import { VoiceAgentCard } from "../components/voice/VoiceAgentCard";
import { VoiceCallSheet } from "../components/voice/VoiceCallSheet";
import { HouseViewCard } from "../components/voice/HouseViewCard";
import type {
  CalloutFlag,
  CameraScenarioId,
  ChecklistItemData,
  ProjectVisit,
  SectionId,
  ToastJob,
} from "../types/visit";

interface ChecklistHomeScreenProps {
  visit: ProjectVisit;
  onUpdateVisit: (updater: (prev: ProjectVisit) => ProjectVisit) => void;
}

function itemIcon(id: string) {
  switch (id) {
    case "roof_area":
    case "roof_orientation":
      return <Compass size={18} weight="bold" />;
    case "solar_irradiation":
      return <Sun size={18} weight="bold" />;
    case "regional_subsidies":
      return <Coins size={18} weight="bold" />;
    case "meter_id":
      return <Barcode size={18} weight="bold" />;
    case "cabinet_compatibility":
    case "main_fuse":
      return <Lightning size={18} weight="bold" />;
    case "hot_water_system":
      return <Thermometer size={18} weight="bold" />;
    case "project_timeline":
      return <CalendarBlank size={18} weight="bold" />;
    default:
      return <House size={18} weight="bold" />;
  }
}

export const ChecklistHomeScreen: React.FC<ChecklistHomeScreenProps> = ({
  visit,
  onUpdateVisit,
}) => {
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [finishGateTriggered, setFinishGateTriggered] = useState(false);

  // Golden-Rule Toast Stack (raw jobs; live-synced against visit.items below!)
  const [toastStack, setToastStack] = useState<ToastJob[]>([]);
  const [expandedToastId, setExpandedToastId] = useState<string | null>(null);

  const patchItems = (updates: Record<string, Partial<ChecklistItemData>>) => {
    onUpdateVisit((prev) => ({
      ...prev,
      updatedAt: "Just now",
      items: prev.items.map((item) =>
        updates[item.id] ? { ...item, ...updates[item.id] } : item
      ),
    }));
  };

  // Voice agent rows: patch the matching Reonic field, or add it to Section 05 if the demo visit doesn't have it yet.
  // Human answers are never overwritten (team rule): a confirmed row is skipped. Null/empty fields from the API
  // never erase what the row already has (e.g. the frontend's own options / input kind).
  const upsertItems = (rows: ChecklistItemData[]) => {
    onUpdateVisit((prev) => {
      const clean = (r: ChecklistItemData) =>
        Object.fromEntries(Object.entries(r).filter(([, v]) => v !== null && v !== undefined)) as Partial<ChecklistItemData>;
      const byId = new Map(rows.map((r) => [r.id, clean(r)]));
      const items = prev.items.map((item) => {
        const row = byId.get(item.id);
        if (!row || item.status === "human_confirmed") return item;
        return { ...item, ...row, sectionId: item.sectionId, options: row.options ?? item.options,
                 inputKind: item.options && !row.options ? item.inputKind : row.inputKind ?? item.inputKind };
      });
      const known = new Set(prev.items.map((i) => i.id));
      const added = rows.filter((r) => !known.has(r.id));
      return { ...prev, updatedAt: "Just now", items: [...items, ...added] };
    });
  };

  // Which demo transcript belongs to this visit (Reonic's three sample visits; default the first).
  const voiceVisit = VOICE_VISIT_DEFAULT;
  const [callBusy, setCallBusy] = useState(false);
  const AGENT = "Lena";
  const [callOpen, setCallOpen] = useState(false);
  const [callLive, setCallLive] = useState(false);
  const [callNote, setCallNote] = useState<string | null>(null);   // inline status under the voice card (not a toast)
  const [noteBusy, setNoteBusy] = useState(false);

  // Voice note: Scribe transcribes it, the voice agent reads it, answers land as one review toast ("Voice note").
  const addVoiceNote = (audio: Blob) => addNote("Voice note", () => uploadVoiceNote(audio, voiceVisit));
  const addTypedNote = (text: string) => addNote("Typed note", () => sendTextNote(text, voiceVisit));
  // spoken or typed: one review toast with the answers grounded in the note
  const addNote = async (kind: "Voice note" | "Typed note", send: () => Promise<{ text: string; items: ChecklistItemData[] }>) => {
    const jobId = `note-${Date.now()}`;
    setNoteBusy(true);
    setCallNote(null);
    pushOrReplaceJob({ id: jobId, kind: "analyzing", eyebrow: kind,
                       title: kind === "Voice note" ? "Reading your voice note…" : "Reading your note…",
                       subtitle: "Matching answers to checklist fields", affectedItemIds: [] });
    try {
      const res = await send();
      upsertItems(res.items);
      setCallNote(res.text
        ? `${kind}: “${res.text}”${res.items.length ? "" : " — no checklist answer in it"}`
        : "The voice note was empty — try again a bit louder.");
      if (res.items.length) reviewJobFor(jobId, res.items, `${kind} · your own words`);
      else setToastStack((prev) => prev.filter((j) => j.id !== jobId));
    } catch (e) {
      setToastStack((prev) => prev.filter((j) => j.id !== jobId));
      const status = e instanceof VoiceApiError ? e.status : 0;
      setCallNote(status === 0 || status >= 500 ? "Couldn't read the voice note — is the voice API running on port 8001?" : (e as Error).message);
    } finally {
      setNoteBusy(false);
    }
  };

  const reviewJobFor = (jobId: string, rows: ChecklistItemData[], eyebrow: string) => {
    const conflicts = rows.filter((r) => r.status === "conflict");
    const toReview = rows.filter((r) => r.status !== "missing");
    if (toReview.length === 0) {
      setToastStack((prev) => prev.filter((j) => j.id !== jobId));
      return;
    }
    supersedeAndResolveJob(jobId, {
      kind: conflicts.length ? "conflict" : "ready",
      eyebrow,
      title: conflicts.length
        ? `Conflict: ${conflicts.length} · ${toReview.length - conflicts.length} answers to check`
        : `${toReview.length} answers to check`,
      subtitle: conflicts.length ? `${conflicts.length} conflict${conflicts.length > 1 ? "s" : ""} · Tap to pick` : "Tap to review",
      affectedItemIds: toReview.map((r) => r.id),
    });
  };

  const pullCall = async (conversationId?: string) => {
    const jobId = `mia-${Date.now()}`;
    setCallBusy(true);
    pushOrReplaceJob({ id: jobId, kind: "analyzing", eyebrow: `${AGENT} · voice agent`, title: `Adding ${AGENT}'s answers…`,
                       subtitle: "Matching every answer to its checklist field", affectedItemIds: [] });
    try {
      const res = await pullAgentCall(voiceVisit, conversationId);
      upsertItems(res.items);
      if (res.items.length) {
        reviewJobFor(jobId, res.items, `${AGENT}'s call · caller's own words`);
      } else {
        // nothing new to review: drop the progress toast; the open questions stay visible in Section 05
        setToastStack((prev) => prev.filter((j) => j.id !== jobId));
        setCallNote(res.unanswered.length
          ? `${AGENT}'s call added no new answers · ${res.unanswered.length} question(s) still open`
          : `${AGENT}'s call added no new answers`);
      }
    } catch (e) {
      setToastStack((prev) => prev.filter((j) => j.id !== jobId));
      const status = e instanceof VoiceApiError ? e.status : 0;
      setCallNote(status === 404 ? `No call found yet — talk to ${AGENT} first.`
        : status === 503 ? "The voice agent isn't configured (ElevenLabs key / agent id)."
        : status === 0 || status >= 500 ? `Couldn't reach the voice API — is it running on port 8001? ${e instanceof Error ? e.message : ""}`
        : (e as Error).message);
    } finally {
      setCallBusy(false);
    }
  };

  // Back from the separate voice page (legacy) ("Add to checklist" -> ?mia=<conversation id>): pull it in once.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const cid = params.get("mia");
    if (cid) {
      params.delete("mia");
      window.history.replaceState(null, "", window.location.pathname + (params.toString() ? `?${params}` : ""));
      void pullCall(cid);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const pushOrReplaceJob = (job: ToastJob) => {
    setToastStack((prev) => [job, ...prev.filter((j) => j.id !== job.id)]);
  };

  /**
   * Resolves an analyzing toast into a real review/conflict/warning job while
   * AUTOMATICALLY superseding older toasts that referenced any of the same items
   * (e.g. a new Transcript Conflict replaces an earlier "Needs verification" photo toast!).
   */
  const supersedeAndResolveJob = (
    jobId: string,
    nextFields: Partial<ToastJob>,
    opts?: { clearBlurry?: boolean }
  ) => {
    const claimedIds = new Set(nextFields.affectedItemIds ?? []);
    setToastStack((prev) => {
      const updated = prev
        .map((j) => {
          if (j.id === jobId) {
            return { ...j, ...nextFields };
          }
          if (opts?.clearBlurry && j.isBlurryRetake) {
            return null;
          }
          if (claimedIds.size > 0 && j.affectedItemIds.length > 0 && j.kind !== "analyzing") {
            const remaining = j.affectedItemIds.filter((id) => !claimedIds.has(id));
            if (remaining.length === 0 && !j.callout) {
              return null; // Fully superseded by the newer toast!
            }
            return { ...j, affectedItemIds: remaining };
          }
          return j;
        })
        .filter((j): j is ToastJob => j !== null);

      // Keep conflicts & active analyzing toasts prioritized at the top of the stack
      const resolved = updated.find((j) => j.id === jobId);
      const rest = updated.filter((j) => j.id !== jobId);
      return resolved ? [resolved, ...rest] : updated;
    });
  };

  const dismissJob = (jobId: string) => {
    setToastStack((prev) => prev.filter((j) => j.id !== jobId));
    setExpandedToastId((curr) => (curr === jobId ? null : curr));
  };

  // LIVE TWO-WAY SYNC: Derive the active toast queue directly from current visit.items.
  // Resolving or confirming items in the Root Checklist immediately shrinks or removes the toast!
  const syncedToastStack = useMemo<ToastJob[]>(() => {
    const itemMap = new Map(visit.items.map((i) => [i.id, i]));
    return toastStack
      .map((job) => {
        if (job.kind === "analyzing" || job.isBlurryRetake) return job;
        if (job.is360Prompt) {
          return visit.exteriorAngles >= 4 ? null : job;
        }
        if (job.affectedItemIds.length === 0) return job;

        const unresolvedIds = job.affectedItemIds.filter((id) => {
          const item = itemMap.get(id);
          return item && item.status !== "human_confirmed" && item.status !== "missing";
        });

        const hasActiveCallout = Boolean(job.callout && !job.callout.noteAdded);
        if (unresolvedIds.length === 0 && !hasActiveCallout) {
          return null; // All items resolved in Root Checklist or ReviewSheet -> auto-vanish!
        }

        const conflicts = unresolvedIds.filter((id) => itemMap.get(id)?.status === "conflict");
        const outdated = unresolvedIds.filter((id) => itemMap.get(id)?.status === "outdated");
        const nextKind =
          conflicts.length > 0 || outdated.length > 0 ? "conflict" : job.kind;

        const nextSubtitle =
          conflicts.length > 0
            ? `${conflicts.length} conflict${conflicts.length > 1 ? "s" : ""} · Tap to pick`
            : unresolvedIds.length > 0
            ? `${unresolvedIds.length} item${unresolvedIds.length > 1 ? "s" : ""} left · Tap to review`
            : job.subtitle;

        return {
          ...job,
          kind: nextKind,
          affectedItemIds: unresolvedIds,
          subtitle: nextSubtitle,
        };
      })
      .filter((j): j is ToastJob => j !== null);
  }, [toastStack, visit.items, visit.exteriorAngles]);

  const expandedJob = syncedToastStack.find((t) => t.id === expandedToastId) ?? null;

  const appendElectricalNote = (note: string, flagId?: string) => {
    onUpdateVisit((prev) => ({
      ...prev,
      electricalNotes: prev.electricalNotes.includes(note)
        ? prev.electricalNotes
        : [...prev.electricalNotes, note],
      flags: flagId
        ? prev.flags.map((f) => (f.id === flagId ? { ...f, noteAdded: true } : f))
        : prev.flags,
    }));
  };

  // --- REAL LIVE ROOF AI PIPELINE (POST /api/roof-tile/analyze) ---

  const handleCaptureRealRoof = async (payload: RealRoofCapturePayload) => {
    setCameraOpen(false);
    const jobId = `roof-live-${Date.now()}`;

    pushOrReplaceJob({
      id: jobId,
      kind: "analyzing",
      eyebrow: "Live Roof Tile AI",
      title: `Analyzing ${payload.label}…`,
      subtitle: "Running OpenAI Vision + Text roof pipeline",
      affectedItemIds: [],
    });

    try {
      const res = await analyzeRoofLive({
        file: payload.file,
        presetId: payload.presetId,
        transcript: payload.transcript,
      });

      // Stage 1 gatekeeper blocked (non-roof or too blurry to classify)
      if (res.gatekeeper_blocked) {
        supersedeAndResolveJob(jobId, {
          kind: "warning",
          eyebrow: "Roof Gatekeeper · Quality Check",
          title: "! Roof photo unreadable",
          subtitle: res.gatekeeper_message || "Retake closer roof photo",
          affectedItemIds: [],
          isBlurryRetake: true,
        });
        return;
      }

      const cardToItemId: Record<CardId, string> = {
        tile_type: "roof_tile_type",
        mossiness: "roof_mossiness",
        roof_condition: "roof_condition",
      };

      const itemPatch: Record<string, Partial<ChecklistItemData>> = {};
      const affectedIds: string[] = [];
      let hasConflict = false;

      for (const card of res.cards) {
        const targetId = cardToItemId[card.card_id];
        if (!targetId) continue;
        affectedIds.push(targetId);

        if (card.status === "conflict" && card.conflict) {
          hasConflict = true;
          itemPatch[targetId] = {
            value: "Conflict — pick correct option",
            status: "conflict",
            confidence: card.confidence,
            evidenceSummary: card.reasoning,
            conflictChoices: [
              {
                sourceLabel: "Photo AI",
                sourceType: "photo",
                value: card.conflict.photo_value,
              },
              {
                sourceLabel: "Note / Transcript",
                sourceType: "transcript",
                value: card.conflict.transcript_value,
              },
            ],
          };
        } else {
          const picked = card.preselected_value ?? card.ai_suggested_value ?? undefined;
          itemPatch[targetId] = {
            value: picked,
            status:
              card.status === "filled" && card.can_one_tap_confirm
                ? "ai_preliminary"
                : "needs_review",
            confidence: card.confidence,
            evidenceSummary: card.reasoning,
            conflictChoices: undefined,
          };
        }
      }

      patchItems(itemPatch);

      // Map real asbestos alert + planner flags into CalloutBanner
      const mappedFlags: CalloutFlag[] = [];
      const visionModel = res.pipeline_trace?.model_vision || "Vision AI";

      if (res.asbestos_alert?.triggered) {
        mappedFlags.push({
          id: "roof-flag-asbestos",
          sectionId: "roof",
          tone: "danger",
          title: res.asbestos_alert.title || "Possible Asbestos Roof Detected",
          tags: [
            "ASBESTOS RISK",
            `${Math.round(res.asbestos_alert.confidence * 100)}%`,
            visionModel,
          ],
          details: res.asbestos_alert.message,
        });
      }

      for (const f of res.flags ?? []) {
        if (f.category === "asbestos" && res.asbestos_alert?.triggered) continue;
        if (f.level === "low") continue;
        mappedFlags.push({
          id: `roof-flag-${f.id}`,
          sectionId: "roof",
          tone: f.level === "high" ? "danger" : "gold",
          title: f.title,
          tags: [f.category.replace(/_/g, " ").toUpperCase(), visionModel],
          details: f.text,
        });
      }

      const topCallout = mappedFlags[0];
      if (mappedFlags.length > 0) {
        onUpdateVisit((prev) => ({
          ...prev,
          flags: [
            ...mappedFlags,
            ...prev.flags.filter((existing) => existing.sectionId !== "roof"),
          ],
        }));
      }

      const tileCard = res.cards.find((c) => c.card_id === "tile_type");
      const tilePick = tileCard?.preselected_value ?? tileCard?.ai_suggested_value;

      supersedeAndResolveJob(jobId, {
        kind: hasConflict || topCallout?.tone === "danger" ? "conflict" : "ready",
        eyebrow: `Live Roof AI · ${visionModel}`,
        title: hasConflict
          ? "Roof Conflict · Photo vs. Note"
          : tilePick
          ? `Roof: ${tilePick}`
          : "Roof Analysis Ready",
        subtitle: hasConflict
          ? "1 conflict · Tap to pick"
          : `${affectedIds.length} 3D roof items · Tap to confirm`,
        affectedItemIds: affectedIds,
        callout: topCallout,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Roof backend unreachable";
      supersedeAndResolveJob(jobId, {
        kind: "warning",
        eyebrow: "Roof AI Error",
        title: "Roof AI unavailable",
        subtitle: msg,
        affectedItemIds: [],
        callout: {
          id: `roof-err-${Date.now()}`,
          sectionId: "roof",
          tone: "gold",
          title: "Live Roof AI could not run",
          summary: msg,
          tags: ["Check OPENAI_API_KEY", "Backend :8000"],
          details:
            "Make sure roof_tiles_classifications/backend is running on port 8000 with a valid OPENAI_API_KEY in roof_tiles_classifications/backend/.env.",
        },
      });
    }
  };

  // --- SIMULATED ASYNC BACKGROUND PIPELINES (Teammates' Domains) ---

  const triggerAddressAnalysis = (address: string) => {
    onUpdateVisit((prev) => ({ ...prev, address, updatedAt: "Just now" }));
    const jobId = `addr-${Date.now()}`;
    pushOrReplaceJob({
      id: jobId,
      kind: "analyzing",
      eyebrow: "Google Maps Agent",
      title: "Analyzing address details…",
      subtitle: `Pulling roof footprint, solar yield & subsidies for ${address.split(",")[0]}`,
      affectedItemIds: [],
    });

    window.setTimeout(() => {
      patchItems({
        roof_area: {
          value: "118 m² (two south-west planes)",
          status: "ai_preliminary",
          confidence: 0.89,
          evidenceSummary: `Google Maps Solar API roof segmentation for ${address}.`,
        },
        roof_orientation: {
          value: "South-West (215°) · 34° pitch",
          status: "ai_preliminary",
          confidence: 0.92,
          evidenceSummary: "Derived from satellite ridge vector & DSM elevation slope.",
        },
        solar_irradiation: {
          value: "1,140 kWh / m² / yr",
          status: "ai_preliminary",
          confidence: 0.96,
          evidenceSummary: "PVGIS & regional Munich solar cadastre lookup.",
        },
        regional_subsidies: {
          value: "KfW 270 + Munich PV Bonus (€300/kWp)",
          status: "ai_preliminary",
          confidence: 0.84,
          evidenceSummary: "Matched municipal subsidy registry for postal code.",
        },
      });

      supersedeAndResolveJob(jobId, {
        kind: "ready",
        title: "4 Site & Solar items auto-filled",
        subtitle: "4 items left · Tap to review",
        affectedItemIds: [
          "roof_area",
          "roof_orientation",
          "solar_irradiation",
          "regional_subsidies",
        ],
      });
    }, 1100);
  };

  const handleCaptureScenario = (scenario: CameraScenarioId) => {
    setCameraOpen(false);
    const jobId = `cam-${scenario}-${Date.now()}`;

    pushOrReplaceJob({
      id: jobId,
      kind: "analyzing",
      eyebrow: "Vision Pipeline",
      title: "Analyzing photo…",
      subtitle: "Routing image to specialized Reonic vision agent",
      affectedItemIds: [],
    });

    window.setTimeout(() => {
      if (scenario === "roof_closeup") {
        patchItems({
          roof_tile_type: {
            value: "Frankfurt pan tile",
            status: "ai_preliminary",
            confidence: 0.93,
            evidenceSummary: "Detected symmetrical concrete ridge & flat trough in roof_closeup.jpg.",
          },
          roof_mossiness: {
            value: "Light moss",
            status: "ai_preliminary",
            confidence: 0.86,
            evidenceSummary: "Light organic moss along horizontal tile overlap seams.",
          },
          roof_condition: {
            value: "Good",
            status: "ai_preliminary",
            confidence: 0.89,
            evidenceSummary: "Intact mature clay/concrete surface; no missing or broken tiles.",
          },
        });
        supersedeAndResolveJob(jobId, {
          kind: "ready",
          eyebrow: "Roof Agent · Close-Up Photo",
          title: "Roof Tiles & Condition",
          subtitle: "3 items left · Tap to review",
          affectedItemIds: ["roof_tile_type", "roof_mossiness", "roof_condition"],
        });
      } else if (scenario === "exterior_360") {
        const nextAngles = Math.min(4, visit.exteriorAngles + 1);
        onUpdateVisit((prev) => ({ ...prev, exteriorAngles: nextAngles }));
        supersedeAndResolveJob(jobId, {
          kind: "angle_360",
          eyebrow: "3D Exterior Reconstruction",
          title: `360° House View · ${nextAngles}/4 sides`,
          subtitle:
            nextAngles < 4
              ? `Add ${4 - nextAngles} more sides for 3D model`
              : "All 4 sides captured!",
          affectedItemIds: [],
          is360Prompt: true,
          anglesCaptured: nextAngles,
        });
      } else if (scenario === "meter_blurry") {
        supersedeAndResolveJob(jobId, {
          kind: "warning",
          eyebrow: "Photo Quality Check",
          title: "! Blurry photo — retake",
          subtitle: "Meter labels unreadable",
          affectedItemIds: [],
          isBlurryRetake: true,
        });
      } else if (scenario === "meter_ocr") {
        patchItems({
          meter_id: {
            value: "1EMH00 9482 1104",
            status: "ai_preliminary",
            confidence: 0.81,
            evidenceSummary: "OCR extracted from meter nameplate in basement_meter.jpg.",
          },
          main_fuse: {
            value: "3× 35A NH00 (Legacy)",
            status: "ai_preliminary",
            confidence: 0.76,
            evidenceSummary: "Read from lower fuse carrier label.",
          },
        });
        supersedeAndResolveJob(
          jobId,
          {
            kind: "ready",
            eyebrow: "Electrical OCR · Meter Photo",
            title: "Meter ID & Main Fuse",
            subtitle: "2 items left · Tap to verify OCR",
            affectedItemIds: ["meter_id", "main_fuse"],
          },
          { clearBlurry: true }
        );
      } else if (scenario === "hot_water_photo") {
        patchItems({
          hot_water_system: {
            value: "300L Storage Tank",
            status: "needs_review",
            confidence: 0.66,
            evidenceSummary: "Detected insulated 300L hot water cylinder in IMG_4039.jpg (below 70% gate — verify).",
            conflictChoices: undefined,
          },
        });
        supersedeAndResolveJob(jobId, {
          kind: "warning",
          eyebrow: "Basement Photo · Needs Verification",
          title: "Hot Water · Needs verification",
          subtitle: "300L Storage Tank (66%) · Tap to verify",
          affectedItemIds: ["hot_water_system"],
        });
      } else if (scenario === "electrical_outdated") {
        const flag: CalloutFlag = {
          id: "flag-outdated-cabinet",
          sectionId: "electrical",
          tone: "danger",
          title: "Outdated Cabinet · Incompatible",
          tags: ["No SLS Switch", "Legacy Fuses", "Cabinet Upgrade"],
          details:
            "Under VDE-AR-N 4100, connecting PV + battery requires an updated meter cabinet with a 35A SLS breaker, Type 1+2 surge arrester (ÜSS), and APZ field (~€2,800–€4,200).",
          actionLabel: "Add to electrical notes",
          noteTargetSection: "electrical",
          noteText:
            "Outdated meter cabinet detected (no SLS / no ÜSS) — full cabinet replacement required for PV + battery.",
        };
        onUpdateVisit((prev) => ({
          ...prev,
          flags: [flag, ...prev.flags.filter((f) => f.id !== flag.id)],
        }));
        patchItems({
          cabinet_compatibility: {
            value: "Incompatible — Cabinet replacement needed",
            status: "outdated",
            confidence: 0.94,
            evidenceSummary: "Rule engine (VDE-AR-N 4100) flagged missing SLS breaker & surge protection.",
          },
        });
        supersedeAndResolveJob(jobId, {
          kind: "conflict",
          eyebrow: "Electrical Compatibility Check",
          title: "Outdated cabinet flagged",
          subtitle: "Incompatible with PV · Tap for details",
          affectedItemIds: ["cabinet_compatibility"],
          callout: flag,
        });
      }
    }, 950);
  };

  const triggerHomeBatchUpload = async () => {
    const jobId = `batch-${Date.now()}`;
    pushOrReplaceJob({
      id: jobId,
      kind: "analyzing",
      eyebrow: "Batch Router · Transcript",
      title: "Reading the conversation…",
      subtitle: "Voice agent · every answer with its exact quote",
      affectedItemIds: [],
    });
    try {
      const res = await analyzeTranscript(voiceVisit);
      upsertItems(res.items);
      reviewJobFor(jobId, res.items, "Transcript · voice agent");
      return;
    } catch {
      // voice API not running -> fall back to the scripted demo below
    }
    triggerScriptedBatchUpload(jobId);
  };

  const triggerScriptedBatchUpload = (jobId: string) => {
    pushOrReplaceJob({
      id: jobId,
      kind: "analyzing",
      eyebrow: "Batch Router · Transcript + 20 Photos",
      title: "Routing transcript & 20 photos…",
      subtitle: "Running Roof, Electrical, Voice & Cross-Check agents",
      affectedItemIds: [],
    });

    window.setTimeout(() => {
      patchItems({
        ownership: {
          value: "Owner-occupied",
          status: "ai_preliminary",
          confidence: 0.92,
          evidenceSummary: "Transcript 00:42: 'We own the house outright.'",
        },
        project_timeline: {
          value: "Q3 2026 (before autumn)",
          status: "ai_preliminary",
          confidence: 0.88,
          evidenceSummary: "Transcript 04:15: 'Ideally installed before October.'",
        },
        hot_water_system: {
          value: "Conflict — pick correct option",
          status: "conflict",
          evidenceSummary:
            "Transcript (02:14) says 'small electric flow heater', while basement photo IMG_4039.jpg shows a 300L hot water storage tank.",
          conflictChoices: [
            { sourceLabel: "Transcript", sourceType: "transcript", value: "Small flow heater" },
            { sourceLabel: "Photo AI", sourceType: "photo", value: "300L Storage Tank" },
          ],
        },
      });
      supersedeAndResolveJob(jobId, {
        kind: "conflict",
        eyebrow: "Batch Complete · Unified Conflict",
        title: "Conflict: Hot Water + 2 Voice Items",
        subtitle: "1 conflict · Tap to pick",
        affectedItemIds: ["hot_water_system", "ownership", "project_timeline"],
      });
    }, 1150);
  };

  // --- SECTION PROGRESS & FINISH GATE ---

  const itemsBySection = useMemo(() => {
    const map: Record<SectionId, ChecklistItemData[]> = {
      building: [],
      site_geo: [],
      roof: [],
      electrical: [],
      voice_heating: [],
    };
    visit.items.forEach((i) => map[i.sectionId].push(i));
    return map;
  }, [visit.items]);

  const sectionHasBlockingGap = (sectionId: SectionId) =>
    itemsBySection[sectionId].some(
      (i) => (i.required && i.status === "missing") || i.status === "conflict"
    );

  const allRequiredComplete = !visit.items.some(
    (i) => (i.required && i.status === "missing") || i.status === "conflict"
  );

  const filledCount = visit.items.filter((i) => i.status !== "missing").length;
  const confirmedCount = visit.items.filter((i) => i.status === "human_confirmed").length;

  const handleFinishClick = () => {
    if (!allRequiredComplete) {
      setFinishGateTriggered(true);
      return;
    }
    setFinishGateTriggered(false);
    onUpdateVisit((prev) => ({ ...prev, finished: true }));
    setExportOpen(true);
  };

  const sectionProgress = (sectionId: SectionId) => {
    const arr = itemsBySection[sectionId];
    const done = arr.filter((i) => i.status !== "missing" && i.status !== "conflict").length;
    return `${done}/${arr.length}`;
  };

  const syncedDockToasts: ToastItem[] = syncedToastStack.map((j) => ({
    id: j.id,
    kind: j.kind,
    title: j.title,
    subtitle: j.subtitle,
  }));

  const ROOF_ITEM_TO_3D_CARD: Record<string, CardId> = {
    roof_tile_type: "tile_type",
    roof_mossiness: "mossiness",
    roof_condition: "roof_condition",
  };

  const renderRow = (item: ChecklistItemData) => {
    const card3d = ROOF_ITEM_TO_3D_CARD[item.id];
    if (card3d && item.options) {
      return (
        <Roof3DFieldCard
          key={item.id}
          cardId={card3d}
          icon={itemIcon(item.id)}
          label={item.label}
          options={item.options}
          value={item.value}
          status={item.status}
          confidence={item.confidence}
          evidenceSummary={item.evidenceSummary}
          conflictChoices={item.conflictChoices}
          onSelect={(opt) =>
            patchItems({
              [item.id]: {
                value: opt,
                status: "human_confirmed",
                conflictChoices: undefined,
              },
            })
          }
          onConfirm={() => patchItems({ [item.id]: { status: "human_confirmed" } })}
          onResolveConflict={(chosen) =>
            patchItems({
              [item.id]: {
                value: chosen,
                status: "human_confirmed",
                conflictChoices: undefined,
              },
            })
          }
        />
      );
    }

    return (
      <ChecklistRow
        key={item.id}
        icon={itemIcon(item.id)}
        label={item.label}
        value={item.value}
        placeholder={item.placeholder}
        inputKind={item.inputKind}
        options={item.options}
        status={item.status}
        confidence={item.confidence}
        evidenceSummary={item.evidenceSummary}
        editableValue={item.editableValue ?? true}
        conflictChoices={item.conflictChoices}
        onConfirm={() => patchItems({ [item.id]: { status: "human_confirmed" } })}
        onChangeValue={(next) =>
          patchItems({
            [item.id]: {
              value: next,
              status: "human_confirmed",
              conflictChoices: undefined,
            },
          })
        }
        onResolveConflict={(chosen) =>
          patchItems({
            [item.id]: {
              value: chosen,
              status: "human_confirmed",
              conflictChoices: undefined,
            },
          })
        }
      />
    );
  };

  const buildingItem = visit.items.find((i) => i.id === "building_type");

  return (
    <div className="mx-auto max-w-2xl space-y-4 px-4 pt-4 pb-32 sm:px-6">
      {/* Compact Navy Visit Summary + Finish Gate Bar */}
      <SectionCard
        surface="navy"
        eyebrow={visit.address || "Address not pinned yet"}
        title={visit.customerName}
        subtitle={`${filledCount}/${visit.items.length} filled · ${confirmedCount} human-confirmed`}
        icon={
          visit.finished ? (
            <CheckCircle size={24} weight="bold" />
          ) : (
            <House size={24} weight="bold" />
          )
        }
        iconTone={visit.finished ? "confirmed" : "onNavy"}
        headerRight={
          <Button
            size="sm"
            variant="onNavyOutline"
            aria-label="Project settings and address map"
            onClick={() => setSettingsOpen(true)}
          >
            <GearSix size={18} weight="bold" />
          </Button>
        }
      >
        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            variant="gold"
            leftIcon={<MapPin size={16} weight="bold" />}
            onClick={() => setSettingsOpen(true)}
          >
            {visit.address ? "Change Address" : "Pin Address (Maps)"}
          </Button>

          <Button
            size="sm"
            variant="onNavyOutline"
            leftIcon={<UploadSimple size={16} weight="bold" />}
            onClick={triggerHomeBatchUpload}
          >
            Upload Transcript + 20 Photos
          </Button>

          {visit.finished ? (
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
              variant={allRequiredComplete ? "success" : "secondary"}
              leftIcon={<CheckCircle size={16} weight="bold" />}
              onClick={handleFinishClick}
            >
              Finish Project
            </Button>
          )}
        </div>

        {finishGateTriggered && !allRequiredComplete && (
          <p className="mt-3 rounded-xl border-2 border-[#F8B4B4] bg-[#FEE8E8] px-3 py-2 text-xs font-extrabold text-[#991B1B]">
            Finish blocked — complete sections marked with a red ! badge (or resolve conflicts) first.
          </p>
        )}
      </SectionCard>

      {/* SECTION 01: BUILDING & CUSTOMER */}
      <SectionCard
        eyebrow="Section 01"
        title="Building & Customer"
        subtitle="Tap to pick building type manually anytime"
        icon={<House size={22} weight="bold" />}
        iconTone="navy"
        progressText={sectionProgress("building")}
        attentionBadge={finishGateTriggered && sectionHasBlockingGap("building")}
        collapsible
      >
        <div className="space-y-3">
          <div className="grid grid-cols-3 gap-2">
            {[
              { label: "Single family", hint: "Detached", icon: <House size={24} weight="bold" /> },
              { label: "Multi family", hint: "2+ units", icon: <Buildings size={24} weight="bold" /> },
              { label: "Commercial", hint: "Hall / biz", icon: <Warehouse size={24} weight="bold" /> },
            ].map((opt) => (
              <OptionTile
                key={opt.label}
                label={opt.label}
                hint={opt.hint}
                visual={opt.icon}
                confirmed={buildingItem?.value === opt.label}
                onClick={() =>
                  patchItems({
                    building_type: { value: opt.label, status: "human_confirmed" },
                  })
                }
              />
            ))}
          </div>

          {itemsBySection.building
            .filter((i) => i.id !== "building_type")
            .map(renderRow)}
        </div>
      </SectionCard>

      {/* SECTION 02: SITE & SOLAR (MAPS) */}
      <SectionCard
        eyebrow="Section 02 · Google Maps Agent"
        title="Site & Solar Potential"
        subtitle={visit.address ? `Pinned: ${visit.address}` : "Pin address to autofill"}
        icon={<Sun size={22} weight="bold" />}
        iconTone="gold"
        progressText={sectionProgress("site_geo")}
        attentionBadge={finishGateTriggered && sectionHasBlockingGap("site_geo")}
        collapsible
      >
        <div className="space-y-2.5">
          {itemsBySection.site_geo.map(renderRow)}
        </div>
      </SectionCard>

      {/* SECTION 03: ROOF & 3D GEOMETRY (LIVE AI + ROTATING 3D SWATCHES) */}
      <SectionCard
        eyebrow="Section 03 · Live Roof AI & 3D Swatches"
        title="Roof Tiles & Condition"
        subtitle={
          visit.exteriorAngles > 0
            ? `360° Exterior: ${visit.exteriorAngles}/4 sides`
            : "Tap any 3D swatch or snap a real roof photo"
        }
        icon={<CubeFocus size={22} weight="bold" />}
        iconTone="royal"
        progressText={sectionProgress("roof")}
        attentionBadge={finishGateTriggered && sectionHasBlockingGap("roof")}
        collapsible
      >
        <div className="space-y-3">
          {visit.flags
            .filter((f) => f.sectionId === "roof")
            .map((flag) => (
              <CalloutBanner
                key={flag.id}
                tone={flag.tone}
                title={flag.title}
                tags={flag.tags}
                summary={flag.summary}
                details={flag.details}
              />
            ))}

          <div className="space-y-3">
            {itemsBySection.roof.map(renderRow)}
          </div>
        </div>
      </SectionCard>

      {/* HOUSE VIEW: narrated house video, before/after, 3D model (voice agent + ElevenLabs) */}
      <HouseViewCard visitKey={voiceVisit} />

      {/* SECTION 04: ELECTRICAL & METER CABINET */}
      <SectionCard
        eyebrow="Section 04 · Electrical Bot"
        title="Electrical & Meter Cabinet"
        subtitle="OCR Meter ID · Fuses · Compatibility"
        icon={<Lightning size={22} weight="bold" />}
        iconTone="gold"
        progressText={sectionProgress("electrical")}
        attentionBadge={finishGateTriggered && sectionHasBlockingGap("electrical")}
        collapsible
      >
        <div className="space-y-3">
          {visit.flags
            .filter((f) => f.sectionId === "electrical")
            .map((flag) => (
              <CalloutBanner
                key={flag.id}
                tone={flag.tone}
                title={flag.title}
                tags={flag.tags}
                summary={flag.summary}
                details={flag.details}
                actionLabel={flag.actionLabel}
                actionDoneLabel="Added to electrical notes"
                onAction={() =>
                  flag.noteText && appendElectricalNote(flag.noteText, flag.id)
                }
              />
            ))}

          <div className="space-y-2.5">
            {itemsBySection.electrical.map(renderRow)}
          </div>

          {visit.electricalNotes.length > 0 && (
            <div className="rounded-2xl border-2 border-[#C7D4F5] bg-[#F2F5FC] p-3">
              <p className="mb-1.5 flex items-center gap-1.5 text-xs font-extrabold text-[#071B71] uppercase">
                <NotePencil size={15} weight="bold" />
                Further Notes on Electricity
              </p>
              <ul className="space-y-1 text-xs font-semibold text-[#394B82]">
                {visit.electricalNotes.map((n, i) => (
                  <li key={i}>• {n}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </SectionCard>

      {/* SECTION 05: HEATING, HOT WATER & WISHES */}
      <SectionCard
        eyebrow="Section 05 · Voice & Cross-Check"
        title="Heating, Hot Water & Wishes"
        subtitle="Hot water · Timeline · Conflicts"
        icon={<Microphone size={22} weight="bold" />}
        iconTone="navy"
        progressText={sectionProgress("voice_heating")}
        attentionBadge={finishGateTriggered && sectionHasBlockingGap("voice_heating")}
        collapsible
      >
        <div className="space-y-2.5">
          <VoiceAgentCard
            name={AGENT}
            openCount={itemsBySection.voice_heating.filter((i) => i.status !== "ai_preliminary" && i.status !== "human_confirmed").length}
            busy={callBusy}
            onTalk={() => { setExpandedToastId(null); setCallOpen(true); }}
            onPull={() => { setCallNote(null); void pullCall(); }}
            note={callNote}
            noteBusy={noteBusy}
            onVoiceNote={(a) => void addVoiceNote(a)}
            onNoteError={setCallNote}
            onTypedNote={(t) => void addTypedNote(t)}
          />
          {itemsBySection.voice_heating.map(renderRow)}
        </div>
      </SectionCard>

      {/* GOLDEN RULE EXPANDABLE TODO TOAST STACK + PERSISTENT CAMERA FAB */}
      <ToastDock
        toasts={syncedDockToasts}
        onExpandToast={(toast) => {
          const target = syncedToastStack.find((j) => j.id === toast.id);
          if (target && target.kind !== "analyzing") {
            setExpandedToastId(toast.id);
          }
        }}
        onDismissToast={dismissJob}
        onVoiceClick={() => {
          // like the camera: compact any open review dialog first, then open the in-app call
          setExpandedToastId(null);
          setCallOpen(true);
        }}
        voiceActive={callLive}
        voiceLabel={callLive ? `Back to the call with ${AGENT}` : `Talk to ${AGENT}`}
        onCameraClick={() => {
          // Golden Rule: compact any open dialog safely back into toast stack before opening camera!
          setExpandedToastId(null);
          setCameraOpen(true);
        }}
      />

      {/* IN-APP VOICE AGENT CALL (stays mounted so a compacted call keeps running) */}
      <VoiceCallSheet
        open={callOpen}
        visitKey={voiceVisit}
        onCompact={() => setCallOpen(false)}
        onLiveChange={setCallLive}
        onFinished={(cid) => {
          setCallOpen(false);
          void pullCall(cid);
        }}
      />

      {/* EXPANDABLE REVIEW SHEET FROM TOAST STACK */}
      <ReviewSheet
        open={Boolean(expandedJob)}
        eyebrow={expandedJob?.eyebrow}
        title={expandedJob?.title ?? ""}
        onCompactToToast={() => setExpandedToastId(null)}
        onQuickCamera={() => {
          setExpandedToastId(null);
          setCameraOpen(true);
        }}
        footer={
          expandedJob && (
            <div className="flex items-center justify-between gap-2">
              <Button
                variant="outline"
                size="md"
                onClick={() => dismissJob(expandedJob.id)}
              >
                Keep AI
              </Button>

              {expandedJob.isBlurryRetake ? (
                <Button
                  variant="gold"
                  size="md"
                  leftIcon={<Camera size={18} weight="bold" />}
                  onClick={() => {
                    dismissJob(expandedJob.id);
                    setCameraOpen(true);
                  }}
                >
                  Retake Photo
                </Button>
              ) : expandedJob.is360Prompt ? (
                <Button
                  variant="gold"
                  size="md"
                  leftIcon={<Camera size={18} weight="bold" />}
                  onClick={() => {
                    setExpandedToastId(null);
                    setCameraOpen(true);
                  }}
                >
                  Snap Next Side
                </Button>
              ) : (
                <Button
                  variant="success"
                  size="md"
                  leftIcon={<CheckCircle size={18} weight="bold" />}
                  onClick={() => {
                    const confirmPatch: Record<string, Partial<ChecklistItemData>> = {};
                    expandedJob.affectedItemIds.forEach((id) => {
                      const found = visit.items.find((i) => i.id === id);
                      if (found && found.status !== "conflict" && found.status !== "outdated") {
                        confirmPatch[id] = { status: "human_confirmed" };
                      }
                    });
                    patchItems(confirmPatch);
                    dismissJob(expandedJob.id);
                  }}
                >
                  Confirm All
                </Button>
              )}
            </div>
          )
        }
      >
        {expandedJob?.isBlurryRetake && (
          <div className="flex flex-col items-center rounded-2xl border-2 border-[#D4920E] bg-[#FFF6DC] p-5 text-center">
            <span className="mb-2.5 inline-flex h-14 w-14 items-center justify-center rounded-2xl bg-[#FFC043] text-[#071B71]">
              <Camera size={30} weight="bold" />
            </span>
            <p className="text-base font-extrabold text-[#071B71]">Photo Too Blurry</p>
            <div className="mt-2 flex flex-wrap justify-center gap-1.5">
              <span className="rounded-lg border-2 border-[#F3C85C] bg-white px-2.5 py-0.5 text-xs font-extrabold text-[#071B71]">
                Labels unreadable
              </span>
              <span className="rounded-lg border-2 border-[#F3C85C] bg-white px-2.5 py-0.5 text-xs font-extrabold text-[#071B71]">
                Hold steady 1s
              </span>
            </div>
          </div>
        )}

        {expandedJob?.is360Prompt && (
          <div className="space-y-3">
            <CalloutBanner
              tone="gold"
              title={`360° House Scan (${visit.exteriorAngles}/4 sides)`}
              tags={["3D Roof Model", "Shading Check"]}
              details="Capturing Front, Left, Back, and Right angles lets the 3D pipeline verify dormers, chimneys, and shading automatically."
            />
            <div className="grid grid-cols-4 gap-2">
              {["Front", "Left", "Back", "Right"].map((side, idx) => {
                const done = idx < visit.exteriorAngles;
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
                    <p className="mt-0.5 text-[11px] font-bold">
                      {done ? "Done ✓" : "Snap"}
                    </p>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {expandedJob?.callout && (
          <CalloutBanner
            tone={expandedJob.callout.tone}
            title={expandedJob.callout.title}
            tags={expandedJob.callout.tags}
            summary={expandedJob.callout.summary}
            details={expandedJob.callout.details}
            actionLabel={expandedJob.callout.actionLabel}
            actionDoneLabel="Added to electrical notes"
            onAction={() =>
              expandedJob.callout?.noteText &&
              appendElectricalNote(expandedJob.callout.noteText, expandedJob.callout.id)
            }
          />
        )}

        {expandedJob &&
          expandedJob.affectedItemIds.map((id) => {
            const item = visit.items.find((i) => i.id === id);
            return item ? renderRow(item) : null;
          })}
      </ReviewSheet>

      {/* FULL-SCREEN CAMERA CAPTURE */}
      <CameraScreen
        open={cameraOpen}
        onClose={() => setCameraOpen(false)}
        onCaptureScenario={handleCaptureScenario}
        onCaptureRealRoof={handleCaptureRealRoof}
      />

      {/* SETTINGS & ADDRESS MAP PIN SHEET */}
      <SettingsAddressSheet
        open={settingsOpen}
        customerName={visit.customerName}
        phone={visit.phone}
        address={visit.address}
        onClose={() => setSettingsOpen(false)}
        onSaveMetadata={({ customerName, phone }) =>
          onUpdateVisit((prev) => ({ ...prev, customerName, phone }))
        }
        onPinAddress={triggerAddressAnalysis}
      />

      {/* ENGINEER EXPORT / JSON HANDOVER MODAL */}
      <EngineerExportModal
        open={exportOpen}
        visit={visit}
        onClose={() => setExportOpen(false)}
      />

      {/* Hidden unused import guard */}
      {false && (
        <>
          <StatusBadge status="missing" />
          <ShieldWarning size={14} weight="bold" />
        </>
      )}
    </div>
  );
};
