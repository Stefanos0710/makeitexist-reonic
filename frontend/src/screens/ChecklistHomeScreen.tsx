import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import {
  ArrowRight, BellSimple, Camera, CaretDown, CaretLeft, CheckCircle, CubeFocus, DotsThree, FileCode, GearSix, House, ImageSquare,
  MapPin, PhoneCall, SpinnerGap, UploadSimple,
} from "@phosphor-icons/react";
import { Button, CalloutBanner, CameraFab, ReviewSheet } from "../design-system";
import {
  copilotApi, extractSuggestion, isHumanVerified, parseConflictChoices, photoUrl, RequestError,
  toReviewStatus, valueText, visitTypeNames, type ApiFlag, type ApiItem, type BatchDelta, type DemoAddress, type Evidence,
  type ProjectState, type SectionId, type SourceAnswer, type VisitType,
} from "../api/copilotApi";
import { CaptureScreen, type CaptureShotPayload } from "../components/CaptureScreen";
import { ChecklistProgress } from "../components/ChecklistProgress";
import { downloadVisitJson, EngineerExportModal } from "../components/EngineerExportModal";
import { Lod2ViewerModal } from "../components/Lod2ViewerModal";
import { PhotoWithBoxes } from "../components/PhotoWithBoxes";
import { SendLenaSheet } from "../components/SendLenaSheet";
import { SiteRoof3DCard } from "../components/SiteRoof3DCard";
import { VisitTaskRow, type TaskEditor } from "../components/VisitTaskRow";
import { completeItem, hasDifferentAnswers, isPhotoQualityCheck, photoSection, roofFieldNames, roofFieldOptions, roofFields, visitSections, type RoofField } from "../visitWorkflow";
import { VisitHub } from "./VisitHub";
import { fieldPresentation, sectionSummaries } from "../visitPresentation";
import { GuideSheet } from "../components/voice/GuideSheet";
import { LenaAvatar } from "../components/voice/LenaAvatar";
import { nextGuideSection, nextGuideStep, understandReply, type GuideAction, type GuideStep } from "../components/voice/visitGuide";
import { visitWindow } from "../visitWindow";

interface Props {
  initialProject: ProjectState;
  onBackToProjects: () => void;
  onProjectUpdate?: (next: ProjectState) => void;
}

type CustomerPull = Parameters<typeof copilotApi.pullLena>[1];

const PHOTO_QUALITY_LABELS: Record<string, { clear: string; issue: string }> = {
  "No distracting reflections": { clear: "Glare-free", issue: "Glare" },
  "Correct brightness (adjust the brightness settings)": { clear: "Brightness OK", issue: "Poor lighting" },
  "No fingers, shadows or other objects in the picture": { clear: "Clear view", issue: "Partly obstructed" },
  "Important areas photographed from different angles": { clear: "Multiple angles", issue: "Limited coverage" },
};

function sectionFromUrl(project: ProjectState): SectionId | null {
  const section = visitWindow.location.hash.split("/")[3];
  return project.sections.find((entry) => entry.id === section)?.id ?? null;
}

function sourceLabel(answer: SourceAnswer) {
  if (answer.source_agent === "user") return "Saved answer";
  if (answer.source_agent === "lena") return "Customer via Lena";
  if (answer.source_agent === "site_geo" || answer.evidence.some((entry) => entry.type === "geo")) return "Maps";
  if (answer.source_agent === "voice_note" || answer.evidence.some((entry) => entry.type === "voice_note")) return "Voice note";
  if (answer.source_agent === "voice" || answer.evidence.some((entry) => entry.type === "transcript")) return "Transcript";
  if (answer.evidence.some((entry) => entry.file)) return "Site photo";
  return "Analysis";
}

export function ChecklistHomeScreen({ initialProject, onBackToProjects, onProjectUpdate }: Props) {
  const [project, setProject] = useState(initialProject);
  const latest = useRef(initialProject);
  const [sectionId, setSectionId] = useState(() => sectionFromUrl(initialProject));
  const [capture, setCapture] = useState<{ retakeOf?: string; demoScene?: string; guided?: boolean } | null>(null);
  const [guidedRetake, setGuidedRetake] = useState<string>();
  const camera = useRef<{ shutter: (allowNative?: boolean) => boolean }>(null);
  const [recent, setRecent] = useState<BatchDelta | null>(null);
  const [redirect, setRedirect] = useState<SectionId | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [settings, setSettings] = useState(false);
  const [headerExpanded, setHeaderExpanded] = useState(false);
  const headerPanel = useId();
  const [lenaOpen, setLenaOpen] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);
  const [guideExpanded, setGuideExpanded] = useState(false);
  const [guiding, setGuiding] = useState(false);
  const guidePanel = useId();
  const [liveGuide, setLiveGuide] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [lod2Open, setLod2Open] = useState(false);
  const [addressDraft, setAddressDraft] = useState(initialProject.metadata.address);
  const [addressOptions, setAddressOptions] = useState<DemoAddress[] | null>(null);
  const [addressFeedback, setAddressFeedback] = useState<{ message: string; suggestion?: string; lookup: boolean } | null>(null);
  const [openDisclosure, setOpenDisclosure] = useState<{ id: string; checklistOrder?: string[] } | null>(null);
  const pendingFocus = useRef<string | null>(null);
  const [photoPreview, setPhotoPreview] = useState<{
    file: string;
    title: string;
    evidence: Evidence[];
    tone: "red" | "green" | "gold";
  } | null>(null);
  const [assignment, setAssignment] = useState<ApiItem | null>(null);
  const [settingsDraft, setSettingsDraft] = useState(initialProject.metadata);
  const transcriptInput = useRef<HTMLInputElement>(null);
  const busyRef = useRef(false);

  const sections = visitSections(project);
  const current = sections.find((section) => section.id === sectionId);
  const currentIndex = sections.findIndex((section) => section.id === sectionId);
  const guideStep: GuideStep = guiding ? nextGuideStep(project, current) : {
    kind: "welcome", key: "welcome", section: current?.id, title: "Ready when you are",
    prompt: current ? "Say “Start this section” to go one step at a time, or tell me what you need."
      : "Say “Start the visit” to go one step at a time, or name the section you want to open.",
  };
  const electricalRehearsal = project.metadata.mode === "offline"
    && new URLSearchParams(visitWindow.location.search).get("walkthrough") === "electrical";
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
    const target = pendingFocus.current;
    pendingFocus.current = null;
    setOpenDisclosure(target ? { id: target } : null);
    window.scrollTo(0, 0);
    if (target) requestAnimationFrame(() => document.getElementById(`item-${target}`)?.scrollIntoView({ block: "nearest" }));
  }, [sectionId]);

  function disclosure(id: string) {
    return {
      open: openDisclosure?.id === id,
      onToggle: () => {
        if (openDisclosure?.id === id) setOpenDisclosure(null);
        else openTask(id);
      },
    };
  }

  function openTask(id: string) {
    const order = checklistRows.map((entry) => entry.id);
    setOpenDisclosure({ id, checklistOrder: order.includes(id) ? order : undefined });
  }

  function jumpToTask(id: string) {
    openTask(id);
    requestAnimationFrame(() => {
      const task = document.getElementById(`item-${id}`);
      task?.querySelector("button")?.focus({ preventScroll: true });
    });
  }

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
    return nextGuideSection(nextProject, after)?.id ?? null;
  }

  function startGuide() {
    setGuideOpen(true);
    setGuiding(false);
    setGuidedRetake(undefined);
    setHeaderExpanded(false);
    setGuideExpanded(true);
  }

  function openSettings() {
    setHeaderExpanded(false);
    setSettingsDraft(project.metadata);
    setSettings(true);
  }

  function previewPhoto(file: string, title: string, evidence: Evidence[], tone: "red" | "green" | "gold") {
    setPhotoPreview({ file, title, evidence, tone });
  }

  function openGuideCamera() {
    if (busyRef.current || capture || redirect || lenaOpen || exportOpen || settings || assignment || photoPreview) return false;
    const currentStep = nextGuideStep(latest.current, current);
    const retakeOf = currentStep.kind === "photo" ? currentStep.retakeOf : undefined;
    const cabinet = electricalRehearsal && sectionId === "electrical"
      && (retakeOf === "syn_cabinet_blurry.jpg" || (!retakeOf && currentStep.items?.[0]?.title === "Photos of the meter cabinet"));
    const demoScene = cabinet ? (retakeOf ? "syn_cabinet_old_metal_no_rcd.jpg" : "syn_cabinet_blurry.jpg") : undefined;
    setGuiding(true);
    setGuidedRetake(undefined);
    setCapture({ retakeOf, demoScene, guided: true });
    return true;
  }

  function getGuideCommand(text: string) {
    const visit = visitSections(latest.current);
    const section = visit.find((candidate) => candidate.id === sectionId);
    const step = guiding ? nextGuideStep(latest.current, section) : guideStep;
    const reply = understandReply(text, step, section?.items, visit.flatMap((entry) => entry.items));
    return { step, reply };
  }

  function guideProposal(text: string) {
    const { reply } = getGuideCommand(text);
    if (reply.kind === "edits") {
      const changed = reply.edits.filter(({ item, value }) => !isHumanVerified(item)
        || (value !== undefined && JSON.stringify(value) !== JSON.stringify(item.value)));
      return changed.length ? changed.map(({ item, value }) => value === undefined
        ? `Confirm ${item.title}: ${valueText(item)}` : `Set ${item.title} to ${[value].flat().join(", ")}`).join(". ") : null;
    }
    if (reply.kind === "field") {
      const actions = { confirm: "Confirm", dismiss: "Dismiss the suggestion for", flag_conflict: "Report a conflict for",
        defer: "Follow up on", reopen: "Reopen", show: "Show", evidence: "Show evidence for" };
      return `${actions[reply.action]} ${reply.item.title}${reply.action === "confirm" ? `: ${valueText(reply.item)}` : ""}`;
    }
    if (reply.kind === "metadata") return `Set ${reply.field.replace("_", " ")} to ${reply.value}`;
    if (reply.kind === "address") return `Set the property address to ${reply.value}`;
    if (reply.kind === "roof") return `Set ${roofFieldNames[reply.field]} to ${reply.value}`;
    if (reply.kind === "roof_action" && !["show", "evidence"].includes(reply.action)) {
      const field = roofFieldNames[reply.field];
      if (reply.action === "confirm") return `Confirm ${field}: ${latest.current.roof_insights[reply.field].value}`;
      if (reply.action === "flag_conflict") return `Report a conflict for ${field}`;
      return reply.action === "reopen" ? `Reopen ${field}` : `Follow up on ${field}`;
    }
    if (reply.kind === "link_photo") {
      const file = latest.current.photos[reply.photo - 1];
      return file ? `Link visit photo ${reply.photo} (${file}) to ${reply.item.title}` : null;
    }
    if (reply.kind === "submit") return "Submit the active visit with its current answers and any open items";
    if (reply.kind === "download") return "Download the active visit as JSON";
    return null;
  }

  async function runGuideNavigation(text: string) {
    const { reply } = getGuideCommand(text);
    const mayNavigate = reply.kind === "navigate" || reply.kind === "view" || reply.kind === "start" || reply.kind === "next"
      || ((reply.kind === "field" || reply.kind === "roof_action") && ["show", "evidence"].includes(reply.action));
    return mayNavigate && await runGuideCommand(text);
  }

  async function runGuideAction({ action, section, value }: GuideAction): Promise<boolean> {
    if (busyRef.current) return false;
    const activeSection = visitSections(latest.current).find((entry) => entry.id === sectionId);
    const step = guiding ? nextGuideStep(latest.current, activeSection) : guideStep;
    if (capture && action !== "take_photo" && action !== "close_camera" && action !== "open_camera") return false;

    switch (action) {
      case "start_guidance": return runGuideCommand("Start guidance");
      case "next_section": return runGuideCommand("Next section");
      case "open_section": {
        if (section === "hub") return runGuideCommand("Open hub");
        if (!latest.current.sections.some((entry) => entry.id === section)) return false;
        return runGuideCommand(`Open ${section}`);
      }
      case "open_camera": return Boolean(capture) || openGuideCamera();
      case "take_photo": return Boolean(capture && camera.current?.shutter(false));
      case "close_camera": return runGuideCommand("Close camera");
      case "acknowledge_alert":
      case "save_alert_note": return Boolean(step.kind === "alert" && step.flag && await resolveFlag(step.flag, action === "save_alert_note"));
      case "confirm_findings": return Boolean(step.kind === "review" && await confirmFindings(step.items ?? [], step.roof ?? []));
      case "defer_current_step": return step.kind !== "welcome" && step.kind !== "complete" && runGuideCommand("Follow up later");
      case "set_address": return step.kind === "address" && typeof value === "string" && runGuideCommand(`Set property address to ${value}`);
      case "accept_address_suggestion": return step.section === "address" && runGuideCommand("Use the suggested address");
      case "set_current_answer": {
        if (step.kind !== "question" || typeof value !== "string") return false;
        const title = step.items?.[0]?.title ?? (step.roof?.[0] && roofFieldNames[step.roof[0]]);
        return Boolean(title && await runGuideCommand(`Set ${title} to ${value}`));
      }
    }
    return false;
  }

  async function runGuideCommand(text: string, approved = false) {
    const { step, reply } = getGuideCommand(text);
    if (reply.kind === "end") { setGuideOpen(false); setGuideExpanded(false); return true; }
    if (capture) {
      if (reply.kind === "shutter") return camera.current?.shutter(false) ?? false;
      if (reply.kind === "close_camera" || (reply.kind === "view" && reply.view === "close")) { setCapture(null); return true; }
      return reply.kind === "camera";
    }
    if (reply.kind === "view") {
      switch (reply.view) {
        case "projects": onBackToProjects(); return true;
        case "settings": openSettings(); return true;
        case "export": setExportOpen(true); return true;
        case "follow_up": setGuideOpen(false); setGuideExpanded(false); setLenaOpen(true); return true;
        case "customer_answers": {
          const destination = visitSections(latest.current).find((section) => section.lena)?.id;
          if (!destination) return false;
          goTo(destination);
          return true;
        }
        case "model": if (!latest.current.site_dossier?.has_3d_viewer) return false; setLod2Open(true); return true;
        case "photo_section": if (!redirect) return false; goTo(redirect); return true;
        case "stay": setRedirect(null); return true;
        case "close": {
          if (photoPreview) setPhotoPreview(null);
          else if (lod2Open) setLod2Open(false);
          else if (exportOpen) setExportOpen(false);
          else if (settings) setSettings(false);
          else if (assignment) setAssignment(null);
          else if (redirect) setRedirect(null);
          else setGuideExpanded(false);
          return true;
        }
      }
    }
    if (reply.kind === "submit") return approved ? submit() : false;
    if (reply.kind === "download") {
      try { downloadVisitJson(project.id, await copilotApi.exportProject(project.id)); return true; }
      catch { setError("Could not download the current visit."); return false; }
    }
    if (reply.kind === "field") {
      const { item, action } = reply;
      if (action === "defer" || action === "reopen") return Boolean(await perform("Updating follow-up…", () => copilotApi.followUp(project.id, item.id, action === "defer")));
      if (action === "show" || action === "evidence") {
        if (action === "evidence") {
          const file = item.evidence.find((evidence) => evidence.file)?.file;
          if (!file) return false;
          previewPhoto(file, item.title, item.evidence, isHumanVerified(item) ? "green" : "gold");
        }
        if (action === "show") {
          if (item.section === sectionId) jumpToTask(item.id);
          else pendingFocus.current = item.id;
        }
        goTo(item.section);
        return true;
      }
      return reviewItem({ item_id: item.id, action }, item.version);
    }
    if (reply.kind === "roof_action") {
      const { action, field } = reply;
      if (!latest.current.sections.some((section) => section.id === "roof")) return false;
      if (action === "defer" || action === "reopen") return Boolean(await perform("Updating follow-up…", () => copilotApi.followUp(project.id, field, action === "defer")));
      if (action === "show" || action === "evidence") {
        if (action === "evidence") {
          const evidence = latest.current.roof_insights[field].evidence ?? [];
          const file = evidence.find((entry) => entry.file)?.file;
          if (!file) return false;
          previewPhoto(file, roofFieldNames[field], evidence, "gold");
        } else if (sectionId === "roof") jumpToTask(field);
        else pendingFocus.current = field;
        goTo("roof");
        return true;
      }
      return reviewRoof(field, action);
    }
    if (reply.kind === "link_photo") {
      const file = latest.current.photos[reply.photo - 1];
      return Boolean(file && await perform("Attaching photo…", () => copilotApi.linkPhotoEvidence(project.id, reply.item.id, file)));
    }
    if (reply.kind === "metadata") {
      const type = (Object.entries(visitTypeNames) as [VisitType, string][]).find(([id, name]) => [id, name.toLowerCase()].includes(reply.value.toLowerCase()))?.[0];
      if (reply.field === "visit_type" && !type) return false;
      const value = reply.field === "visit_type" ? type : reply.value;
      const updated = await perform("Saving visit settings…", () => copilotApi.updateMetadata(project.id, { [reply.field]: value }));
      if (updated && settings) setSettingsDraft(updated.metadata);
      if (updated && sectionId && !updated.sections.some((section) => section.id === sectionId)) goTo(null);
      return Boolean(updated);
    }
    if (reply.kind === "navigate") {
      if (reply.section && !latest.current.sections.some((entry) => entry.id === reply.section)) return false;
      setGuiding(Boolean(reply.section));
      goTo(reply.section);
      return true;
    }
    if (reply.kind === "start") {
      if (!current || step.kind === "complete") goTo(guideDestination(latest.current, sectionId));
      setGuiding(true);
      return true;
    }
    if (reply.kind === "next") {
      setGuiding(true);
      const destination = guideDestination(latest.current, sectionId);
      if (destination !== sectionId) goTo(destination);
      return true;
    }
    if (reply.kind === "camera" || reply.kind === "shutter") return openGuideCamera();
    if ((reply.kind === "save_alert_note" || reply.kind === "acknowledge_alert") && step.flag) {
      return resolveFlag(step.flag, reply.kind === "save_alert_note");
    }
    if (reply.kind === "address" || reply.kind === "accept_address_suggestion") {
      const address = reply.kind === "address" ? reply.value : addressFeedback?.suggestion;
      if (!address) return false;
      setAddressDraft(address);
      return Boolean(await saveAddress(address));
    }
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
      if (guideOpen && guiding && sectionId && guideStep.kind !== "complete" && label !== "Analyzing photo…" && label !== "Checking retake…") {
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

  async function resolveFlag(flag: ApiFlag, saveNote: boolean) {
    const note = saveNote ? flag.append_note : null;
    if (saveNote && !note) return false;
    const saved = await reviewItem(note
      ? { action: "append_note", note_item_id: note.item_id, note_text: note.text, flag_key: flag.key }
      : { action: "acknowledge_flag", flag_key: flag.key });
    if (saved && note) jumpToTask(note.item_id);
    return saved;
  }

  async function reviewRoof(field: RoofField, action: "confirm" | "override" | "flag_conflict", value?: string) {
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
      setAddressOptions(null);
      setRecent(updated.batch_delta);
      if (!guideOpen && updated.site_dossier?.has_3d_viewer) goTo(null);
    }
    return updated;
  }

  /** Lena's notes: a recorded voice note or a typed note goes through the voice pipeline into the checklist. */
  async function saveLenaNote(note: { text?: string; audio?: File }) {
    return Boolean(await perform("Saving note…", () => copilotApi.ingestVoice(project.id, { voice_note: note.text, audio: note.audio })));
  }

  /** Lena's "Simulate a visit": upload a sample photo as if the user took it (no camera). */
  async function simulatePhoto(file: string, retakeOf?: string, target?: { itemId: string; partId: string }) {
    setRecent(null);
    setRedirect(null);
    return perform(retakeOf ? "Checking retake…" : "Analyzing photo…",
      () => copilotApi.ingest(project.id, { demo: [file], replaces: retakeOf, target }));
  }

  async function capturePhoto(payload: CaptureShotPayload) {
    const origin = sectionId;
    const retake = capture?.retakeOf;
    setCapture(null);
    setRecent(null);
    setRedirect(null);
    const updated = await perform(retake ? "Checking retake…" : "Analyzing photo…",
      async () => {
        const result = await copilotApi.ingest(project.id, { files: payload.files, demo: payload.demo, voice_note: payload.voice_note, replaces: retake });
        setGuidedRetake(capture?.guided ? result.batch_delta?.rejected_photos[0]?.file : undefined);
        return result;
      });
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
    return Boolean(updated);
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
            else void resolveFlag(flag, Boolean(flag.append_note));
          }}
          dismissLabel={project.follow_ups.includes(flag.key) ? "Reopen" : "Follow up later"}
          onDismiss={() => { void defer(flag.key); }} />
        {file && (retake || flag.evidence.some((evidence) => evidence.box)) && (
          <Button size="sm" variant="ghost" leftIcon={<ImageSquare size={16} />} className="!text-xs"
            onClick={() => previewPhoto(file, "Flagged photo", flag.evidence, retake ? "gold" : "red")}>
            View flagged photo
          </Button>
        )}
      </div>
    );
  }

  function renderPhotoQuality(item: ApiItem) {
    const issues = Array.from((item.note ?? "").matchAll(/Fails '([^']+)': ([^;]+)/g), ([, check, files]) => ({
      label: PHOTO_QUALITY_LABELS[check]?.issue ?? check,
      files: files.split(", "),
    }));
    const passed = Array.isArray(item.value) ? item.value.map((check) => PHOTO_QUALITY_LABELS[check]?.clear ?? check) : [];
    const checkedLabel = item.source_agent === "electrical" ? "Auto-checked" : "Checked";
    return (
      <VisitTaskRow id={item.id} {...disclosure(item.id)} label="Photo quality" icon={<ImageSquare size={17} />}
        summary={issues.map((issue) => issue.label).join(" · ") || passed.slice(0, 2).join(" · ")}
        status={issues.length ? "needs_review" : undefined}
        statusLabel={issues.length ? `${issues.length} ${issues.length === 1 ? "issue" : "issues"}` : checkedLabel}>
        {issues.map(({ label, files }) => (
          <div key={label} className="flex flex-wrap items-center gap-2">
            <p className="flex-1 text-sm font-medium text-amber">{label}</p>
            {files.map((file, index) => (
              <button key={file} type="button" aria-label={`View photo ${index + 1} with ${label.toLowerCase()}`}
                className="reonic-interactive size-12 cursor-pointer overflow-hidden rounded-lg border border-line hover:border-action"
                onClick={() => previewPhoto(file, label, item.evidence, "gold")}>
                <img src={photoUrl(file)} alt="" className="size-full object-cover" loading="lazy" />
              </button>
            ))}
          </div>
        ))}
        {passed.length > 0 && <p className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted">
          {passed.map((label) => <span key={label} className="inline-flex items-center gap-1">
            <CheckCircle size={14} className="text-green" />{label}
          </span>)}
        </p>}
        {!issues.length && !passed.length && <p className="text-xs text-muted">Quality check recorded.</p>}
      </VisitTaskRow>
    );
  }

  function renderEvidence(entries: Evidence[], title: string, tone: "red" | "green" | "gold") {
    const files = [...new Set(entries.flatMap((entry) => entry.file ? [entry.file] : []))];
    const quotes = [...new Set(entries.flatMap((entry) => entry.quote && entry.type !== "rule" ? [entry.quote] : []))];
    if (!files.length && !quotes.length) return null;
    return (
      <div className="space-y-1.5">
        {quotes.map((quote) => <p key={quote} className="text-xs leading-snug wrap-anywhere text-subtle">{quote}</p>)}
        {files.length > 0 && <div className="flex flex-wrap gap-1.5">
          {files.map((file, index) => (
            <button key={file} type="button" aria-label={`View ${title.toLowerCase()} evidence ${index + 1}`}
              className="reonic-interactive h-12 w-15 cursor-pointer overflow-hidden rounded-lg border border-line bg-paper hover:border-action"
              onClick={() => previewPhoto(file, title, entries, tone)}>
              <img className="size-full object-cover" src={photoUrl(file)} alt="" loading="lazy" />
            </button>
          ))}
        </div>}
      </div>
    );
  }

  function renderRow(item: ApiItem) {
    const verified = completeItem(item);
    const deferred = project.follow_ups.includes(item.id);
    const status = toReviewStatus(item);
    const presentation = fieldPresentation(item.title);
    const savedAnswer = typeof item.value === "string" ? item.value : "";
    let editor: TaskEditor;
    if (item.type === "Radio") editor = {
      kind: "single", value: savedAnswer, options: item.options, visual: item.title === "Tile type" ? "tile_type" : undefined,
    };
    else if (item.type === "Checkbox") editor = {
      kind: "multiple", value: Array.isArray(item.value) ? item.value : [], options: item.options,
    };
    else if (item.title === "Customer's date of birth") editor = {
      kind: "date", value: savedAnswer, max: new Date().toISOString().slice(0, 10),
    };
    else editor = { kind: "text", value: savedAnswer };

    const differentAnswers = hasDifferentAnswers(item);
    const sourceChoices = status === "conflict" || differentAnswers
      ? item.candidates?.length ? item.candidates.map((answer) => ({
          label: sourceLabel(answer), value: answer.value, tentative: answer.tentative,
          evidence: renderEvidence(answer.evidence, sourceLabel(answer), status === "conflict" ? "red" : "gold"),
        })) : parseConflictChoices(item)?.map((choice) => ({
          label: choice.sourceLabel, value: editor.kind === "multiple" ? choice.value.split(", ") : choice.value,
        }))
      : undefined;
    const displayedEvidence = new Set(sourceChoices && item.candidates?.flatMap((answer) => answer.evidence).map((entry) => JSON.stringify(entry)));
    const remainingEvidence = item.evidence.filter((entry) => !displayedEvidence.has(JSON.stringify(entry)));
    const note = item.note && !item.note.startsWith("No evidence found") && !sourceChoices?.length ? item.note : undefined;
    const confirmable = item.status === "filled" && !verified && !differentAnswers && Boolean(valueText(item));

    return (
      <VisitTaskRow key={item.id} id={item.id} {...disclosure(item.id)}
        label={presentation.label} hint={presentation.hint} summary={valueText(item) || undefined}
        status={verified ? "human_confirmed" : differentAnswers && status !== "conflict" ? "needs_review"
          : item.added_by_lena && status !== "conflict" ? "transcript_preliminary" : status}
        statusLabel={deferred && !verified ? "Follow-up needed" : differentAnswers && !verified && status !== "conflict" ? "Sources differ"
          : !verified && item.added_by_lena && status !== "conflict" ? "Lena · To review" : undefined}
        editor={editor} version={item.version} evidence={note} busy={Boolean(busy)}
        evidenceContent={renderEvidence(remainingEvidence, presentation.label, verified ? "green" : status === "conflict" ? "red" : "gold")}
        suggestion={extractSuggestion(item)} sourceChoices={sourceChoices}
        onAnswer={(value, version) => reviewItem({ action: "override", item_id: item.id, value }, version)}
        onConfirm={confirmable ? () => reviewItem({ action: "confirm", item_id: item.id }) : undefined}
        onFlagConflict={status !== "conflict" && (valueText(item) || item.candidates?.length || item.evidence.length)
          ? () => reviewItem({ action: "flag_conflict", item_id: item.id }) : undefined}
        deferred={deferred} onFollowUp={!verified ? () => void defer(item.id) : undefined}>
        {project.photos.length > 0 && <Button size="sm" variant="ghost" leftIcon={<ImageSquare size={15} />}
          className="!px-1.5 !text-xs" disabled={Boolean(busy)} onClick={() => setAssignment(item)}>Link visit photo</Button>}
      </VisitTaskRow>
    );
  }

  function renderRoofField(field: RoofField) {
    const insight = project.roof_insights[field];
    const verified = insight.review_state === "confirmed_by_user" || insight.review_state === "corrected_by_user";
    return (
      <VisitTaskRow key={field} id={field} {...disclosure(field)} icon={<House size={17} />} label={roofFieldNames[field]}
        editor={{ kind: "single", options: roofFieldOptions[field], value: insight.value ?? "", visual: field }}
        summary={insight.value ?? undefined}
        status={verified ? "human_confirmed" : insight.review_state === "ai_estimate" ? "ai_preliminary"
          : insight.review_state === "conflict" ? "conflict" : "needs_review"}
        statusLabel={project.follow_ups.includes(field) && !verified ? "Follow-up needed" : undefined}
        busy={Boolean(busy)} evidence={insight.reason}
        evidenceContent={renderEvidence(insight.evidence ?? [], roofFieldNames[field], verified ? "green" : "gold")}
        onAnswer={(value) => reviewRoof(field, "override", String(value))}
        onConfirm={insight.review_state === "ai_estimate" ? () => reviewRoof(field, "confirm") : undefined}
        onFlagConflict={insight.review_state !== "conflict" && (insight.value || insight.evidence?.length)
          ? () => reviewRoof(field, "flag_conflict") : undefined}
        deferred={project.follow_ups.includes(field)} onFollowUp={!verified ? () => void defer(field) : undefined} />
    );
  }

  const coveredByGuide = new Set(guideOpen && guideExpanded && guideStep.kind === "review" ? guideStep.items?.map((item) => item.id) : []);
  const batches = current ? project.review_batches.map((batch) => {
    const items = current.items.filter((item) => batch.affected_item_ids.includes(item.id) && !completeItem(item) && !project.follow_ups.includes(item.id) && !coveredByGuide.has(item.id));
    const flags = current.flags.filter((flag) => batch.new_flags.some((entry) => entry.key === flag.key));
    const roof = current.id === "roof" && batch.review_roof ? roofFields.filter((field) => project.roof_insights[field].review_state === "ai_estimate"
      && !project.follow_ups.includes(field) && !(guideOpen && guideExpanded && guideStep.roof?.includes(field))) : [];
    return { batch, items, flags, roof };
  }).filter(({ items, flags, roof }) => items.length || flags.length || roof.length) : [];
  const queuedFlags = new Set(batches.flatMap(({ flags }) => flags.map((flag) => flag.key)));
  const priority = new Set(batches.flatMap(({ items }) => items.map((item) => item.id)));
  const roofObservations = current?.id === "roof" ? roofFields.filter((field) => project.roof_insights[field].review_state) : [];
  const photoQuality = project.checklist.items.find((item) => current && item.section === current.id
    && isPhotoQualityCheck(item) && item.status === "filled");
  const siteDossier = project.site_dossier?.mode !== "manual" ? project.site_dossier : undefined;
  const submitAddress = (event: FormEvent) => { event.preventDefault(); void saveAddress(addressDraft.trim()); };
  const addressDisabled = Boolean(busy) || addressDraft.trim().length < 3;
  const suggestedAddress = addressFeedback?.suggestion;
  const address = current?.id === "address" && (
    <VisitTaskRow key="property-address" id="property-address" {...disclosure("property-address")} label="Property address"
      icon={<MapPin size={17} />} summary={project.metadata.address} hint={!project.metadata.address ? "Street, number, postcode and city" : undefined}
      status={project.metadata.address ? "human_confirmed" : "missing"}
      statusLabel={project.site_dossier?.mode === "manual" ? "Saved without a map match"
        : !project.metadata.address && project.follow_ups.includes("address") ? "Follow-up needed" : undefined}
      deferred={project.follow_ups.includes("address")} onFollowUp={!project.metadata.address ? () => void defer("address") : undefined}
      busy={Boolean(busy)}>
      <form className="space-y-1.5" onSubmit={submitAddress}>
        <label htmlFor="visit-address" className="sr-only">Street address</label>
        <div className="flex flex-wrap gap-1.5">
          <input id="visit-address" autoComplete="street-address" value={addressDraft} readOnly={Boolean(busy)}
            aria-describedby={addressFeedback ? "visit-address-feedback" : undefined}
            onChange={(event) => { setAddressDraft(event.target.value); setAddressFeedback(null); }}
            placeholder="Street, number, postcode, city" className="min-h-11 min-w-32 flex-1 rounded-control border border-line bg-paper px-2.5 text-base" />
          <Button type="submit" size="sm" disabled={addressDisabled}>Pin & analyze</Button>
        </div>
        {addressFeedback && (
          <div className="grid justify-items-start gap-1">
            <p id="visit-address-feedback" role={addressFeedback.lookup ? "status" : "alert"}
              className={addressFeedback.lookup ? "text-sm text-muted" : "text-sm text-red-deep"}>{addressFeedback.message}</p>
            {suggestedAddress && <Button type="button" size="sm" variant="secondary" disabled={Boolean(busy)}
              onClick={() => void saveAddress(suggestedAddress)}>Use suggested address: {suggestedAddress}</Button>}
          </div>
        )}
        <div className="flex flex-wrap gap-1">
          {project.metadata.mode === "offline" && <Button size="sm" variant="ghost" className="!px-2 !text-xs" aria-expanded={Boolean(addressOptions)}
            onClick={() => {
              if (addressOptions) setAddressOptions(null);
              else void copilotApi.demoAddresses().then(setAddressOptions).catch(() => setError("Could not load demo addresses."));
            }}>Demo addresses</Button>}
          <Button type="button" size="sm" variant="outline" className="!px-2 !text-xs" disabled={addressDisabled}
            onClick={() => void saveAddress(addressDraft.trim(), true)}>Save without map lookup</Button>
        </div>
      </form>
      {addressOptions && <div className="flex flex-wrap gap-1">{addressOptions.filter((option) => option.fixture).map((option) => (
        <Button key={option.address} size="sm" variant="secondary" className="!text-xs"
          onClick={() => { setAddressDraft(option.address); setAddressOptions(null); setAddressFeedback(null); }}>{option.address}</Button>
      ))}</div>}
    </VisitTaskRow>
  );
  const addressRow = address ? [{ id: "property-address", element: address }] : [];
  const roofComplete = (field: RoofField) =>
    ["confirmed_by_user", "corrected_by_user"].includes(project.roof_insights[field].review_state ?? "");
  const checklistRows = [
    ...(!project.metadata.address ? addressRow : []),
    ...roofObservations.filter((field) => !roofComplete(field)).map((field) => ({ id: field, element: renderRoofField(field) })),
    ...[...(current?.items ?? [])].sort((a, b) => Number(completeItem(a)) - Number(completeItem(b))
      || Number(priority.has(b.id)) - Number(priority.has(a.id))).map((item) => ({ id: item.id, element: renderRow(item) })),
    ...roofObservations.filter(roofComplete).map((field) => ({ id: field, element: renderRoofField(field) })),
    ...(project.metadata.address ? addressRow : []),
  ];
  // An open item keeps its place while someone reviews it. Closing it restores the section's usual order.
  const openOrder = openDisclosure?.checklistOrder;
  const orderById = new Map(openOrder?.map((id, index) => [id, index]));
  const displayedRows = openOrder ? [...checklistRows].sort((a, b) =>
    (orderById.get(a.id) ?? openOrder.length) - (orderById.get(b.id) ?? openOrder.length)) : checklistRows;

  return (
    <div className={current ? undefined : "flex h-dvh flex-col"}>
      {headerExpanded && <div className="fixed inset-0 z-30 bg-ink/15" onClick={() => setHeaderExpanded(false)} aria-hidden="true" />}
      <header className="sticky top-0 z-40 shrink-0 border-b border-line bg-paper/95 backdrop-blur-md"
        onKeyDown={(event) => {
          if (event.key === "Escape" && headerExpanded) {
            event.preventDefault();
            setHeaderExpanded(false);
            document.getElementById(`${headerPanel}-toggle`)?.focus();
          }
        }}>
        <div className="relative mx-auto flex min-h-15 max-w-[var(--app-width)] items-center gap-0.5 px-2 sm:gap-1 sm:px-[var(--app-gutter)]">
          <Button size="sm" variant="ghost" aria-label={current ? "Home" : "Projects"} title={current ? "Home" : "Projects"}
            className="size-11 shrink-0 !px-0" onClick={current ? () => goTo(null) : onBackToProjects}>
            <CaretLeft size={19} />
          </Button>
          <div className="min-w-0 flex-1 py-1">
            <div className="flex min-w-0 max-w-full items-center">
              {current ? <p className="truncate text-xs font-medium text-muted">{project.metadata.name}</p>
                : <h1 className="truncate text-base leading-tight font-semibold tracking-tight">{project.metadata.name}</h1>}
              <Button size="sm" variant="ghost" aria-label="Visit settings" title="Visit settings"
                className="relative !min-h-0 h-7 w-11 shrink-0 !justify-start !border-0 !px-1.5 !py-0 before:absolute before:inset-x-0 before:-inset-y-2 before:content-['']"
                onClick={openSettings}><GearSix size={current ? 16 : 19} /></Button>
            </div>
            {current ? <h1 className="truncate text-sm leading-tight font-semibold sm:text-base">
              {currentIndex + 1}. {current.id === "address" ? "Address Details" : current.title}
            </h1> : <p className="truncate text-xs text-muted">{visitTypeNames[project.metadata.visit_type]}</p>}
          </div>
          {project.lena_pending.length > 0 && !current && (
            <Button size="sm" variant="ghost" aria-label="Review Lena answers" title="Review Lena answers" className="size-11 shrink-0 !px-0"
              onClick={() => goTo(sections.find((section) => section.lena)?.id ?? null)}>
              <span className="relative text-link"><BellSimple size={19} /><span className="absolute -top-0.5 -right-0.5 size-2 rounded-full bg-action" /></span>
            </Button>
          )}
          {current && <ChecklistProgress done={current.done} review={current.review} total={current.total} compact
            className="shrink-0 max-[360px]:hidden" />}
          <Button size="sm" variant="ghost" id={`${headerPanel}-toggle`} aria-expanded={headerExpanded} aria-controls={headerPanel}
            aria-label="Visit actions" title="Visit actions" className="size-11 shrink-0 !px-0" onClick={() => setHeaderExpanded(!headerExpanded)}>
            <DotsThree size={23} weight="bold" />
          </Button>
          {current && <Button size="sm" variant="ghost" aria-label="Next Step" title="Next Step" className="size-11 shrink-0 !px-0"
            onClick={() => goTo(next?.id ?? null)}><ArrowRight size={19} /></Button>}
          <div id={headerPanel} hidden={!headerExpanded}
            className="absolute inset-x-2 top-[calc(100%+0.25rem)] max-h-[min(70dvh,34rem)] overflow-y-auto overscroll-contain rounded-panel border border-line bg-paper p-2.5 shadow-float sm:inset-x-auto sm:right-[var(--app-gutter)] sm:w-[min(38rem,95vw)]">
            <div className="px-1">
              <p className="text-sm font-semibold wrap-anywhere">{current ? `${project.metadata.name} · ${current.title}` : visitTypeNames[project.metadata.visit_type]}</p>
              <p className="text-xs text-muted wrap-anywhere">{current ? sectionSummaries[current.id] : project.metadata.address || "Address pending"}</p>
              <p className="mt-0.5 text-xs text-muted">{current
                ? `${current.done} complete · ${current.review} to review · ${current.total - current.done - current.review} missing${current.deferred ? ` · ${current.deferred} for follow-up` : ""}`
                : `${sections.filter((section) => section.complete).length} of ${sections.length} sections complete`}
                {project.submitted_at && ` · ${project.finished ? "Submitted and complete" : "Submitted with open items"}`}</p>
            </div>
            <div className="mt-1 flex flex-wrap gap-1 text-xs">
              {current?.id === "customer" && <Button size="sm" variant="ghost" leftIcon={<UploadSimple size={15} />}
                onClick={() => { setHeaderExpanded(false); transcriptInput.current?.click(); }}>Upload transcript</Button>}
              <Button size="sm" variant="ghost" leftIcon={<PhoneCall size={15} />}
                onClick={() => { setHeaderExpanded(false); setLenaOpen(true); }}>Follow up with the customer</Button>
              <Button size="sm" variant="ghost" leftIcon={<FileCode size={15} />}
                onClick={() => { setHeaderExpanded(false); setExportOpen(true); }}>Export JSON</Button>
              <Button size="sm" variant="ghost" disabled={Boolean(busy)} onClick={() => { setHeaderExpanded(false); void submit(); }}>
                {project.submitted_at ? "Submit updated visit" : "Submit visit"}
              </Button>
            </div>
          </div>
        </div>
        {busy && (
          <div className={busy === "Saving review…" ? "sr-only" : "border-t border-blue-line bg-blue-soft"}>
            <p role="status" className="mx-auto flex min-h-9 max-w-[58rem] items-center gap-2 px-[var(--app-gutter)] py-1 text-sm font-medium text-link">
              <SpinnerGap size={19} weight="bold" className="shrink-0 motion-safe:animate-spin" aria-hidden="true" />
              {busy}
            </p>
          </div>
        )}
      </header>
      {error && (
        <div className="mx-auto max-w-[58rem] px-[var(--app-gutter)] pt-1.5">
          <p role="alert" className="rounded-control border border-red-line bg-red-soft px-2.5 py-1 text-xs text-red-deep wrap-anywhere">{error}</p>
        </div>
      )}

      {current ? (
        <main className="mx-auto max-w-[58rem] space-y-2.5 px-[var(--app-gutter)] pt-3 pb-36">
          {batches.map(({ batch, items, flags, roof }) => {
            const confirmable = items.filter((item) => item.status === "filled" && valueText(item) && !isHumanVerified(item) && !hasDifferentAnswers(item));
            const canConfirm = confirmable.length + roof.length > 0;
            const batchPanel = `findings-${batch.batch_id}`;
            const review = disclosure(batchPanel);
            return (
              <section key={batch.batch_id} aria-label="Review new findings" className="space-y-1">
                {(items.length > 0 || roof.length > 0) && (
                  <div className="min-h-11 rounded-control border border-blue-line bg-blue-soft"
                    onKeyDown={(event) => {
                      if (event.key === "Escape" && review.open) {
                        event.stopPropagation();
                        review.onToggle();
                        document.getElementById(`${batchPanel}-toggle`)?.focus({ preventScroll: true });
                      }
                    }}>
                    <button type="button" id={`${batchPanel}-toggle`} aria-expanded={review.open} aria-controls={batchPanel}
                      onClick={review.onToggle}
                      className="flex min-h-11 w-full cursor-pointer items-center gap-1.5 rounded-control px-2.5 py-1 text-left text-xs font-semibold text-link">
                      <BellSimple size={15} className="shrink-0" />
                      <span className="min-w-0 flex-1 wrap-anywhere">
                        {batch.source === "lena" ? "Lena’s answers to review" : batch.source === "address" ? "Address lookup findings" : "Review new findings"} · {items.length + roof.length}
                      </span>
                      <CaretDown size={13} className={`shrink-0 ${review.open ? "rotate-180" : ""}`} />
                    </button>
                    <div id={batchPanel} hidden={!review.open} className="space-y-0.5 border-t border-blue-line px-2 py-1">
                      {[
                        ...items.map((item) => ({ id: item.id, label: fieldPresentation(item.title).label,
                          value: valueText(item) || (item.status === "conflict" ? "Sources disagree" : "Needs a check") })),
                        ...roof.map((field) => ({ id: field, label: roofFieldNames[field], value: project.roof_insights[field].value })),
                      ].map(({ id, label, value }) => (
                        <button key={id} type="button" onClick={() => jumpToTask(id)}
                          className="flex min-h-11 w-full cursor-pointer items-center gap-2 rounded-lg bg-paper px-2 py-1 text-left text-xs hover:bg-canvas">
                          <span className="flex-1">{label}</span><span className="font-semibold">{value}</span><ArrowRight size={14} className="shrink-0 text-link" />
                        </button>
                      ))}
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
                  </div>
                )}
                {flags.map(renderFlag)}
              </section>
            );
          })}
          {recent?.photos.length && !redirect && !batches.length && recent.affected_item_ids.length === 0 && recent.new_flags.length === 0
            ? <p role="status" className="rounded-control border border-line bg-paper p-3 text-sm text-muted">Photo saved to the visit.</p> : null}
          {current.flags.filter((flag) => !queuedFlags.has(flag.key)).map(renderFlag)}
          {photoQuality && renderPhotoQuality(photoQuality)}
          {current.id === "address" && siteDossier && (
            <SiteRoof3DCard projectId={project.id} dossier={siteDossier}
              compactPreview={Boolean(siteDossier.has_3d_viewer)} hideIframe={!siteDossier.has_3d_viewer}
              onExpand={() => setLod2Open(true)} />
          )}
          {current.id === "roof" && siteDossier?.has_3d_viewer && (
            <Button size="sm" variant="outline" leftIcon={<CubeFocus size={17} />} onClick={() => setLod2Open(true)}>
              View property in 3D
            </Button>
          )}

          <input ref={transcriptInput} type="file" accept=".json,application/json" hidden onChange={(event) => {
            const file = event.target.files?.[0]; event.target.value = "";
            if (file) void capturePhoto({ files: [file] });
          }} />
          <section aria-label={`${current.title} checklist`} className="space-y-2">
            {displayedRows.map(({ element }) => element)}
          </section>
        </main>
      ) : (
        <VisitHub project={project} sections={sections} onOpenSection={goTo} />
      )}

      <div className="fixed right-[var(--app-gutter)] bottom-[max(0.875rem,env(safe-area-inset-bottom))] z-40 flex items-center gap-2">
        <Button size="sm" variant="secondary" aria-label={current ? "Ask Lena" : "Guide my visit"}
          aria-expanded={guideExpanded} aria-controls={guideOpen ? guidePanel : undefined}
          className="min-h-14! rounded-full! border-blue-line! bg-paper! px-4! shadow-float"
          leftIcon={<LenaAvatar size={22} />}
          onClick={() => guideOpen ? setGuideExpanded(!guideExpanded) : startGuide()}>Lena</Button>
        <CameraFab onClick={() => { setHeaderExpanded(false); setCapture({}); }} disabled={Boolean(busy)} />
      </div>
      {guideOpen && <div id={guidePanel} hidden={!guideExpanded}
        className="fixed inset-x-[var(--app-gutter)] bottom-[calc(max(0.875rem,env(safe-area-inset-bottom))+4rem)] z-40 ml-auto max-h-[min(62dvh,32rem)] max-w-[25rem] overflow-y-auto overscroll-contain rounded-[28px] border border-white/70 bg-gradient-to-br from-[#f5f3ff]/95 via-white/95 to-[#eef8ff]/95 shadow-[0_24px_60px_-18px_rgba(109,93,252,.35)] backdrop-blur-xl"
        onKeyDown={(event) => {
          if (event.key === "Escape") { event.stopPropagation(); setGuideExpanded(false); }
        }}>
        <GuideSheet project={project} step={guideStep} liveAvailable={liveGuide}
          autoRetake={Boolean(guideStep.retakeOf && guideStep.retakeOf === guidedRetake)}
          addressFeedback={addressFeedback}
          cameraOpen={Boolean(capture)}
          canOpenCamera={!capture && !redirect && !lenaOpen && !exportOpen && !settings && !assignment && !photoPreview}
          busy={Boolean(busy)} onClose={() => { setGuideOpen(false); setGuideExpanded(false); }}
          onCamera={openGuideCamera} onCommand={runGuideCommand} onPropose={guideProposal} onNavigate={runGuideNavigation} onAction={runGuideAction}
          onDemoPhoto={simulatePhoto} onNote={saveLenaNote} />
      </div>}
      <ReviewSheet compact open={Boolean(photoPreview)} title={photoPreview?.title ?? "Photo evidence"}
        onCompactToToast={() => setPhotoPreview(null)}>
        {photoPreview && <PhotoWithBoxes file={photoPreview.file} evidence={photoPreview.evidence} tone={photoPreview.tone} />}
      </ReviewSheet>

      <CaptureScreen ref={camera} open={Boolean(capture)} retakeOf={capture?.retakeOf} demoScene={capture?.demoScene}
        onClose={() => setCapture(null)} onShot={(payload) => void capturePhoto(payload)} />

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

      <ReviewSheet compact open={Boolean(assignment)}
        title={assignment ? `Photo evidence for ${fieldPresentation(assignment.title).label.toLowerCase()}` : "Link a visit photo"}
        onCompactToToast={() => setAssignment(null)}>
        {error && <p role="alert" className="text-sm text-red">{error}</p>}
        {project.photos.length === 0
          ? <div className="grid gap-2"><p className="text-sm text-muted">Take a photo to add it to this visit.</p><Button size="sm" leftIcon={<Camera size={17} />}
              onClick={() => { setAssignment(null); setCapture({}); }}>Open camera</Button></div>
          : <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              {project.photos.map((file) => <Button key={file} variant="outline" disabled={Boolean(busy)} className="!block overflow-hidden !p-2"
                onClick={async () => {
                  if (!assignment) return;
                  if (await perform("Attaching photo…", () => copilotApi.linkPhotoEvidence(project.id, assignment.id, file))) setAssignment(null);
                }}>
                <img className="aspect-square w-full rounded-control object-cover" src={photoUrl(file)} alt={file} />
                <span className="mt-1 block truncate text-xs">{project.photo_labels.find((label) => label.file === file)?.category.split("_").join(" ") ?? "Visit photo"}</span>
              </Button>)}
            </div>}
      </ReviewSheet>

      <SendLenaSheet open={lenaOpen} projectId={project.id} onClose={() => setLenaOpen(false)} onSubmitPull={submitCustomerAnswers} />
      <Lod2ViewerModal open={lod2Open} projectId={project.id} dossier={project.site_dossier} onClose={() => setLod2Open(false)} />
      <EngineerExportModal open={exportOpen} project={project} onClose={() => setExportOpen(false)} />
    </div>
  );
}
