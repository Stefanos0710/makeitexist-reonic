import React, { useEffect, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Code2,
  Home,
  Rotate3d,
  ShieldAlert,
  Sparkles,
  User,
  Wrench,
  Zap,
} from "lucide-react";
import {
  analyzeRoofTiles,
  confirmDecisions,
  fetchHealth,
  fetchPresets,
} from "./api";
import { CaptureBar } from "./components/CaptureBar";
import { DebugModal } from "./components/DebugModal";
import { Roof3DGallery } from "./components/Roof3DGallery";
import { RoofChecklistCard } from "./components/RoofChecklistCard";
import type {
  CardDecision,
  CardId,
  ConfirmDecisionsResponse,
  DemoPreset,
  HealthResponse,
  ReviewState,
  RoofTileAnalysisResponse,
} from "./types";

const INITIAL_REVIEW_STATES: Record<CardId, ReviewState> = {
  tile_type: "missing",
  mossiness: "missing",
  roof_condition: "missing",
};

export function App() {
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [presets, setPresets] = useState<DemoPreset[]>([]);

  // Capture inputs
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [photoPreviewUrl, setPhotoPreviewUrl] = useState<string | null>(null);
  const [photoLabel, setPhotoLabel] = useState<string | null>(null);
  const [activePresetId, setActivePresetId] = useState<string | null>(null);
  const [noteText, setNoteText] = useState("");

  // Pipeline state
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [analysis, setAnalysis] = useState<RoofTileAnalysisResponse | null>(null);
  const [confirmed, setConfirmed] = useState<ConfirmDecisionsResponse | null>(null);

  // One-page overview state
  const [roofOpen, setRoofOpen] = useState(false);
  const [buildingOpen, setBuildingOpen] = useState(false);
  const [selections, setSelections] = useState<Partial<Record<CardId, string | null>>>({});
  const [itemReviewStates, setItemReviewStates] =
    useState<Record<CardId, ReviewState>>(INITIAL_REVIEW_STATES);

  const [debugOpen, setDebugOpen] = useState(false);
  const [galleryOpen, setGalleryOpen] = useState(() =>
    new URLSearchParams(window.location.search).get("gallery") === "1"
  );

  useEffect(() => {
    fetchHealth().then(setHealth).catch(() => setHealth(null));
    fetchPresets().then(setPresets).catch(() => setPresets([]));
  }, []);

  const runAnalysis = async (params: {
    file?: File | null;
    transcript?: string;
    presetId?: string | null;
    preview?: string | null;
    label?: string | null;
  }) => {
    setIsLoading(true);
    setError(null);
    setConfirmed(null);
    try {
      const result = await analyzeRoofTiles({
        photoFile: params.file ?? null,
        transcript: params.transcript ?? "",
        presetId: params.presetId ?? null,
      });

      setAnalysis(result);
      if (params.preview !== undefined) setPhotoPreviewUrl(params.preview);
      if (params.label !== undefined) setPhotoLabel(params.label);

      // Initialize selections strictly from backend confidence gate (preselected_value)
      const nextSelections: Partial<Record<CardId, string | null>> = {};
      const nextStates: Record<CardId, ReviewState> = { ...INITIAL_REVIEW_STATES };
      for (const card of result.cards) {
        nextSelections[card.card_id] = card.preselected_value;
        nextStates[card.card_id] = card.review_state;
      }
      setSelections(nextSelections);
      setItemReviewStates(nextStates);

      // Automatically open the relevant checklist part ("PV: Roof planning")!
      setRoofOpen(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Analysis failed");
    } finally {
      setIsLoading(false);
    }
  };

  // Selecting/dropping a photo immediately triggers analysis for zero-friction UX
  const handleSelectPhoto = (file: File) => {
    const preview = URL.createObjectURL(file);
    setPhotoFile(file);
    setActivePresetId(null);
    setPhotoPreviewUrl(preview);
    setPhotoLabel(file.name);
    runAnalysis({
      file,
      transcript: noteText,
      presetId: null,
      preview,
      label: file.name,
    });
  };

  const handleClearPhoto = () => {
    setPhotoFile(null);
    setActivePresetId(null);
    setPhotoPreviewUrl(null);
    setPhotoLabel(null);
  };

  const handleSubmitNote = () => {
    runAnalysis({
      file: photoFile,
      transcript: noteText,
      presetId: activePresetId,
      preview: photoPreviewUrl,
      label: photoLabel,
    });
  };

  const handleRunPreset = (preset: DemoPreset) => {
    setPhotoFile(null);
    setActivePresetId(preset.id);
    setNoteText(preset.transcript || "");
    runAnalysis({
      file: null,
      transcript: preset.transcript || "",
      presetId: preset.id,
      preview: preset.photo_url || null,
      label: preset.label,
    });
  };

  const handleSelectOption = (cardId: CardId, option: string) => {
    setSelections((prev) => ({ ...prev, [cardId]: option }));
    // If previously confirmed/retake, reset to ai_estimate until user taps Confirm again
    setItemReviewStates((prev) => ({
      ...prev,
      [cardId]: "ai_estimate",
    }));
  };

  const persistDecisions = async (decisions: CardDecision[], collapseAfter: boolean) => {
    if (!analysis) return;
    try {
      const res = await confirmDecisions(analysis, decisions);
      setConfirmed(res);
      const nextStates: Record<CardId, ReviewState> = { ...itemReviewStates };
      for (const item of res.checklist_items) {
        if (item.item_key === "roof_tile_type") nextStates.tile_type = item.review_state;
        if (item.item_key === "roof_mossiness") nextStates.mossiness = item.review_state;
        if (item.item_key === "roof_condition") nextStates.roof_condition = item.review_state;
      }
      setItemReviewStates(nextStates);
      if (collapseAfter) {
        setRoofOpen(false);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save confirmation");
    }
  };

  // Confirm button: AI-matched selections -> confirmed_by_user; human-changed -> corrected_by_user
  const handleConfirmAll = async () => {
    if (!analysis) return;
    const decisions: CardDecision[] = analysis.cards.map((card) => {
      const chosen = selections[card.card_id];
      if (!chosen) {
        return {
          card_id: card.card_id,
          action: "skip",
          selected_value: card.ai_suggested_value,
        };
      }
      const isMatchWithAi =
        card.can_one_tap_confirm &&
        card.ai_suggested_value !== null &&
        chosen === card.ai_suggested_value;

      return {
        card_id: card.card_id,
        action: isMatchWithAi ? "confirm" : "override",
        selected_value: chosen,
      };
    });
    await persistDecisions(decisions, false);
  };

  // Clicking X: stays autofilled by AI (ai_estimate), NOT confirmed by human, collapses card cleanly
  const handleDismissAsAi = async () => {
    if (!analysis) return;
    const decisions: CardDecision[] = analysis.cards.map((card) => ({
      card_id: card.card_id,
      action: "skip",
      selected_value: card.ai_suggested_value,
    }));
    await persistDecisions(decisions, true);
  };

  // Flag retake on an individual card
  const handleFlagRetake = async (cardId: CardId) => {
    if (!analysis) return;
    setSelections((prev) => ({ ...prev, [cardId]: null }));
    const decisions: CardDecision[] = analysis.cards.map((card) => {
      if (card.card_id === cardId) {
        return { card_id: cardId, action: "cant_tell", selected_value: null };
      }
      const st = itemReviewStates[card.card_id];
      const val = selections[card.card_id];
      if (st === "confirmed_by_user" && val) {
        return { card_id: card.card_id, action: "confirm", selected_value: val };
      }
      if (st === "corrected_by_user" && val) {
        return { card_id: card.card_id, action: "override", selected_value: val };
      }
      return {
        card_id: card.card_id,
        action: "skip",
        selected_value: card.ai_suggested_value,
      };
    });
    await persistDecisions(decisions, false);
  };

  // Derive concise summary pill for the Roof Planning row header
  const getRoofRowBadge = () => {
    if (!analysis) {
      return { label: "Waiting for photo", cls: "bg-slate-100 text-slate-400" };
    }
    if (analysis.asbestos_alert.triggered) {
      return { label: "Asbestos alert", cls: "bg-rose-100 text-rose-700" };
    }
    const states = Object.values(itemReviewStates);
    const anyCorrected = states.includes("corrected_by_user");
    const anyConfirmed = states.includes("confirmed_by_user");
    const anyRetake = states.includes("needs_retake");
    const hasFlags = (confirmed?.flags ?? analysis.flags).some(
      (f) => f.level === "high" || f.level === "critical"
    );

    if (anyRetake) {
      return { label: "Needs follow-up", cls: "bg-rose-100 text-rose-700" };
    }
    if (anyCorrected) {
      return { label: "Corrected by human", cls: "bg-sky-100 text-sky-800" };
    }
    if (anyConfirmed && !states.includes("ai_estimate")) {
      return { label: "Confirmed by human", cls: "bg-emerald-100 text-emerald-800" };
    }
    if (hasFlags || analysis.gatekeeper_blocked) {
      return { label: "Needs review", cls: "bg-amber-100 text-amber-900" };
    }
    return { label: "Autofilled by AI", cls: "bg-indigo-100 text-indigo-700" };
  };

  const roofBadge = getRoofRowBadge();
  const activeFlags = confirmed?.flags ?? analysis?.flags ?? [];
  const roofSummaryText = analysis
    ? [selections.tile_type, selections.mossiness, selections.roof_condition]
        .filter(Boolean)
        .join(" · ") || "Needs input"
    : "Tile type · Mossiness · Condition";

  return (
    <div className="min-h-screen bg-[#F6F8FB] pb-16">
      {/* Minimal Header */}
      <header className="sticky top-0 z-30 border-b border-slate-200/80 bg-white/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-2xl items-center justify-between px-4 py-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#102A68] text-xs font-black text-white">
              R
            </div>
            <span className="text-sm font-black text-[#102A68]">
              Reonic Site Visit Copilot
            </span>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setGalleryOpen((v) => !v)}
              className={`inline-flex items-center gap-1 rounded-xl border px-2.5 py-1 text-xs font-extrabold transition ${
                galleryOpen
                  ? "border-sky-500 bg-sky-50 text-sky-800"
                  : "border-slate-200 bg-slate-50 text-slate-500 hover:border-slate-300 hover:text-slate-800"
              }`}
              title="Preview all 12 rotating 3D roof models"
            >
              <Rotate3d className="h-3.5 w-3.5" />
              3D
            </button>
            <button
              type="button"
              onClick={() => setDebugOpen(true)}
              className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-extrabold text-slate-500 hover:border-slate-300 hover:text-slate-800"
              title="Inspect Reonic JSON contract & 3-stage pipeline trace"
            >
              <Code2 className="h-3.5 w-3.5" />
              JSON
            </button>
          </div>
        </div>
      </header>

      <main className={`mx-auto space-y-4 px-4 pt-5 ${galleryOpen ? "max-w-5xl" : "max-w-2xl"}`}>
        {galleryOpen ? (
          <Roof3DGallery onBack={() => setGalleryOpen(false)} />
        ) : (
        <>
        {/* Missing API Key Banner */}
        {health && !health.api_key_configured && (
          <div className="flex items-center gap-2.5 rounded-2xl border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-xs font-bold text-amber-950">
            <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" />
            <span>
              Add <code className="rounded bg-amber-100 px-1 font-mono">OPENAI_API_KEY</code> to{" "}
              <code className="rounded bg-amber-100 px-1 font-mono">backend/.env</code> (model:{" "}
              <code className="rounded bg-amber-100 px-1 font-mono">{health.vision_model}</code>)
              to run live analysis.
            </span>
          </div>
        )}

        {/* Universal Capture Bar (Photo + Mic + Note + Demo Shortcuts) */}
        <CaptureBar
          presets={presets}
          isLoading={isLoading}
          photoPreviewUrl={photoPreviewUrl}
          photoLabel={photoLabel}
          noteText={noteText}
          onNoteChange={setNoteText}
          onSelectPhoto={handleSelectPhoto}
          onClearPhoto={handleClearPhoto}
          onSubmitNote={handleSubmitNote}
          onRunPreset={handleRunPreset}
        />

        {error && (
          <div className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs font-extrabold text-rose-800">
            {error}
          </div>
        )}

        {/* Subdivided One-Page To-Do Checklist */}
        <div className="space-y-2.5">
          <div className="flex items-center justify-between px-1">
            <h2 className="text-xs font-black uppercase tracking-wider text-slate-400">
              Site Visit Checklist · PV
            </h2>
            {isLoading && (
              <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-[#1CB0F6]">
                <Sparkles className="h-3.5 w-3.5 animate-pulse" />
                Analyzing roof…
              </span>
            )}
          </div>

          {/* Sibling Part 1: Basic Customer Info (context placeholder) */}
          <div className="flex items-center justify-between rounded-2xl border border-slate-200/80 bg-white/70 px-4 py-3 text-slate-400">
            <div className="flex items-center gap-3">
              <User className="h-4 w-4" />
              <span className="text-sm font-extrabold text-slate-600">
                1. Basic customer info
              </span>
            </div>
            <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[10px] font-extrabold text-slate-400">
              Voice agent
            </span>
          </div>

          {/* ACTIVE PART: PV: Roof Planning (Auto-opens on photo/note!) */}
          <div
            className={`overflow-hidden rounded-3xl border-2 bg-white shadow-sm transition ${
              analysis?.asbestos_alert.triggered
                ? "border-rose-400"
                : roofOpen
                ? "border-[#58CC02]"
                : "border-slate-200"
            }`}
          >
            <button
              type="button"
              onClick={() => setRoofOpen((v) => !v)}
              className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left transition hover:bg-slate-50/70"
            >
              <div className="flex min-w-0 items-center gap-3">
                <div
                  className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
                    analysis?.asbestos_alert.triggered
                      ? "bg-rose-100 text-rose-600"
                      : roofBadge.label === "Confirmed by human" ||
                        roofBadge.label === "Corrected by human"
                      ? "bg-emerald-100 text-emerald-700"
                      : analysis
                      ? "bg-sky-100 text-sky-700"
                      : "bg-slate-100 text-slate-500"
                  }`}
                >
                  {analysis?.asbestos_alert.triggered ? (
                    <ShieldAlert className="h-4 w-4" />
                  ) : roofBadge.label === "Confirmed by human" ||
                    roofBadge.label === "Corrected by human" ? (
                    <CheckCircle2 className="h-4 w-4" />
                  ) : (
                    <Home className="h-4 w-4" />
                  )}
                </div>

                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-black text-slate-900">
                      2. Roof planning
                    </span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-extrabold ${roofBadge.cls}`}
                    >
                      {roofBadge.label}
                    </span>
                  </div>
                  <p className="truncate text-xs font-bold text-slate-400">
                    {roofSummaryText}
                  </p>
                </div>
              </div>

              {roofOpen ? (
                <ChevronDown className="h-4 w-4 shrink-0 text-slate-400" />
              ) : (
                <ChevronRight className="h-4 w-4 shrink-0 text-slate-400" />
              )}
            </button>

            {roofOpen && (
              <div className="border-t border-slate-100 px-4 pb-4 pt-3">
                {analysis ? (
                  <RoofChecklistCard
                    key={analysis.analysis_id}
                    analysis={analysis}
                    selections={selections}
                    itemReviewStates={itemReviewStates}
                    photoPreviewUrl={photoPreviewUrl}
                    onSelectOption={handleSelectOption}
                    onConfirmAll={handleConfirmAll}
                    onDismissAsAi={handleDismissAsAi}
                    onFlagRetake={handleFlagRetake}
                    onTriggerUpload={() => {
                      const input = document.querySelector<HTMLInputElement>(
                        'input[type="file"]'
                      );
                      input?.click();
                    }}
                  />
                ) : (
                  <p className="py-4 text-center text-xs font-bold text-slate-400">
                    Snap a roof photo, tap the mic, or pick a demo input above to autofill this section.
                  </p>
                )}
              </div>
            )}
          </div>

          {/* Sibling Part 3: Building Notes & Flags (auto-synced expandable preview) */}
          <div className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white/80">
            <button
              type="button"
              onClick={() => setBuildingOpen((v) => !v)}
              className="flex w-full items-center justify-between px-4 py-3 text-left hover:bg-slate-50/70"
            >
              <div className="flex items-center gap-3">
                <Wrench className="h-4 w-4 text-slate-400" />
                <span className="text-sm font-extrabold text-slate-600">
                  3. Building notes &amp; planner flags
                </span>
                {activeFlags.length > 0 && (
                  <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-extrabold text-amber-900">
                    {activeFlags.length} flag{activeFlags.length > 1 ? "s" : ""}
                  </span>
                )}
              </div>
              {buildingOpen ? (
                <ChevronDown className="h-4 w-4 text-slate-400" />
              ) : (
                <ChevronRight className="h-4 w-4 text-slate-400" />
              )}
            </button>

            {buildingOpen && (
              <div className="space-y-2 border-t border-slate-100 px-4 py-3 text-xs font-bold text-slate-600">
                {activeFlags.length === 0 ? (
                  <p className="text-slate-400">No planner flags raised yet.</p>
                ) : (
                  activeFlags.map((flag) => (
                    <div
                      key={flag.id}
                      className={`rounded-xl border px-3 py-2 ${
                        flag.level === "critical"
                          ? "border-rose-300 bg-rose-50 text-rose-900"
                          : flag.level === "high"
                          ? "border-amber-300 bg-amber-50 text-amber-950"
                          : "border-slate-200 bg-slate-50 text-slate-700"
                      }`}
                    >
                      <p className="font-black">{flag.title}</p>
                      <p className="mt-0.5 font-semibold opacity-90">{flag.text}</p>
                    </div>
                  ))
                )}
              </div>
            )}
          </div>

          {/* Sibling Part 4: Meter Cabinet (context placeholder) */}
          <div className="flex items-center justify-between rounded-2xl border border-slate-200/80 bg-white/70 px-4 py-3 text-slate-400">
            <div className="flex items-center gap-3">
              <Zap className="h-4 w-4" />
              <span className="text-sm font-extrabold text-slate-600">
                4. Meter cabinet
              </span>
            </div>
            <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[10px] font-extrabold text-slate-400">
              Electric bot
            </span>
          </div>
        </div>
        </>
        )}
      </main>

      <DebugModal
        open={debugOpen}
        onClose={() => setDebugOpen(false)}
        analysis={analysis}
        confirmed={confirmed}
      />
    </div>
  );
}

export default App;
