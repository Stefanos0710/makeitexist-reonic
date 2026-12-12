import React, { useState } from "react";
import {
  House,
  Lightning,
  Buildings,
  Warehouse,
  Sun,
  MapPin,
  Camera,
  Microphone,
  UploadSimple,
  CheckCircle,
  Sparkle,
  Warning,
  ArrowsLeftRight,
  Sliders,
  ShieldWarning,
  Compass,
  Barcode,
  Thermometer,
  Check,
  ArrowRight,
  Palette,
  Shapes,
  Stack,
  ListChecks,
} from "@phosphor-icons/react";
import {
  Button,
  CameraFab,
  CalloutBanner,
  ChecklistRow,
  ConfidenceChip,
  IconBadge,
  OptionTile,
  REONIC_SWATCHES,
  ReviewSheet,
  SectionCard,
  StatusBadge,
  ToastDock,
  type ReviewStatus,
  type ToastItem,
  type ToastKind,
} from "./index";

const DEMO_TOASTS: Record<ToastKind, ToastItem> = {
  analyzing: {
    id: "t-analyzing",
    kind: "analyzing",
    title: "Analyzing roof close-up…",
    subtitle: "Extracting tile type, mossiness & condition",
  },
  ready: {
    id: "t-ready",
    kind: "ready",
    title: "4 items auto-filled from photo",
    subtitle: "Roof & Address · Tap to review & confirm",
  },
  warning: {
    id: "t-warning",
    kind: "warning",
    title: "Blurry photo — retake needed",
    subtitle: "Meter cabinet labels unreadable · Tap to retake",
  },
  alert: {
    id: "t-alert",
    kind: "alert",
    title: "Roof condition: Poor",
    subtitle: "Inspect before mounting",
  },
  conflict: {
    id: "t-conflict",
    kind: "conflict",
    title: "1 conflict needs your pick",
    subtitle: "Transcript vs. photo disagree on hot water",
  },
};

export const DesignSystemShowcase: React.FC = () => {
  // Interactive OptionTile demo state
  const [buildingType, setBuildingType] = useState("Single family");

  // Interactive ChecklistRow demo state
  const [tileStatus, setTileStatus] = useState<ReviewStatus>("ai_preliminary");
  const [meterId, setMeterId] = useState("1EMH00 9482 1104");
  const [meterStatus, setMeterStatus] = useState<ReviewStatus>("ai_preliminary");
  const [hotWaterValue, setHotWaterValue] = useState("Conflict");
  const [hotWaterStatus, setHotWaterStatus] = useState<ReviewStatus>("conflict");

  // Interactive ToastDock + ReviewSheet demo state
  const [toastKind, setToastKind] = useState<ToastKind>("ready");
  const [sheetOpen, setSheetOpen] = useState(false);
  const [cameraClicks, setCameraClicks] = useState(0);

  const hotWaterRow = (
    <ChecklistRow
      icon={<Thermometer size={18} weight="regular" />}
      label="Hot Water System"
      value={hotWaterValue}
      status={hotWaterStatus}
      evidenceSummary="The transcript mentions a small electric heater. The basement photo shows a 300 L tank."
      conflictChoices={[
        { sourceLabel: "Transcript", sourceType: "transcript", value: "Small flow heater" },
        { sourceLabel: "Photo AI", sourceType: "photo", value: "300L Storage Tank" },
      ]}
      onResolveConflict={(chosen) => {
        setHotWaterValue(chosen);
        setHotWaterStatus("human_confirmed");
      }}
    />
  );

  return (
    <>
      <main className="mx-auto max-w-[var(--app-width)] space-y-5 px-[var(--app-gutter)] pt-8 pb-24">
        <h1 className="text-[clamp(2rem,4vw,3.5rem)] leading-tight font-bold tracking-tight">Design system</h1>
        <SectionCard title="Color palette" icon={<Palette size={22} />}>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {REONIC_SWATCHES.map((s) => (
              <div
                key={s.name}
                className="overflow-hidden rounded-2xl border border-line bg-white"
              >
                <div className="h-14 border-b border-line" style={{ backgroundColor: s.color }} />
                <div className="p-2.5">
                  <p className="text-xs font-semibold text-ink">{s.name}</p>
                  <p className="mt-0.5 text-[11px] font-semibold text-muted">{s.role}</p>
                </div>
              </div>
            ))}
          </div>
        </SectionCard>

        <SectionCard
          title="Icons"
          icon={<Shapes size={24} weight="regular" />}
          iconTone="blue"
        >
          <div className="grid grid-cols-3 gap-2.5 sm:grid-cols-6">
            {[
              { label: "Roof", icon: <House size={24} weight="regular" />, tone: "neutral" as const },
              { label: "Electrical", icon: <Lightning size={24} weight="regular" />, tone: "gold" as const },
              { label: "Solar / Geo", icon: <Sun size={24} weight="regular" />, tone: "gold" as const },
              { label: "Address", icon: <MapPin size={24} weight="regular" />, tone: "blue" as const },
              { label: "Camera", icon: <Camera size={24} weight="regular" />, tone: "neutral" as const },
              { label: "Voice", icon: <Microphone size={24} weight="regular" />, tone: "blue" as const },
              { label: "Upload", icon: <UploadSimple size={24} weight="regular" />, tone: "softBlue" as const },
              { label: "OCR / ID", icon: <Barcode size={24} weight="regular" />, tone: "softBlue" as const },
              { label: "Confirmed", icon: <CheckCircle size={24} weight="regular" />, tone: "confirmed" as const },
              { label: "Conflict", icon: <ArrowsLeftRight size={24} weight="regular" />, tone: "danger" as const },
              { label: "Outdated", icon: <ShieldWarning size={24} weight="regular" />, tone: "danger" as const },
            ].map((item) => (
              <div
                key={item.label}
                className="flex flex-col items-center gap-1.5 rounded-2xl border border-blue-soft bg-canvas p-3 text-center"
              >
                <IconBadge tone={item.tone} size="md">
                  {item.icon}
                </IconBadge>
                <span className="text-xs font-semibold text-ink">{item.label}</span>
              </div>
            ))}
          </div>
        </SectionCard>

        <SectionCard
          title="Buttons and capture"
          icon={<Sliders size={24} weight="regular" />}
          iconTone="gold"
        >
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2.5">
              <Button variant="primary" leftIcon={<Check size={18} weight="regular" />}>
                Primary action
              </Button>
              <Button variant="secondary" leftIcon={<Compass size={18} weight="regular" />}>
                Secondary
              </Button>
              <Button variant="gold" leftIcon={<Sparkle size={18} weight="regular" />}>
                Amber
              </Button>
              <Button variant="success" leftIcon={<CheckCircle size={18} weight="regular" />}>
                Confirm All
              </Button>
              <Button variant="danger" leftIcon={<Warning size={18} weight="regular" />}>
                Retake Photo
              </Button>
              <Button variant="outline" rightIcon={<ArrowRight size={18} weight="regular" />}>
                Outline
              </Button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-line bg-canvas p-3.5">
              <div className="flex flex-wrap items-center gap-2.5">
                <Button size="sm" variant="primary">
                  Small (44px)
                </Button>
                <Button size="md" variant="primary">
                  Medium (48px)
                </Button>
                <Button size="lg" variant="gold" leftIcon={<Camera size={20} weight="regular" />}>
                  Large (56px)
                </Button>
              </div>

              <div className="flex items-center gap-3">
                <div className="text-right">
                  <p className="text-xs font-semibold text-ink">Persistent Camera FAB</p>
                  <p className="text-[11px] font-semibold text-muted">
                    Tapped {cameraClicks}×
                  </p>
                </div>
                <CameraFab
                  badgeCount={cameraClicks > 0 ? cameraClicks : undefined}
                  onClick={() => setCameraClicks((c) => c + 1)}
                />
              </div>
            </div>
          </div>
        </SectionCard>

        {/* 4. STATUS BADGES & CALLOUT BANNERS */}
        <SectionCard
          title="Status Badges & Critical Callout Banners"
          subtitle="Direct 1-to-1 mapping to copilot/schema.py ReviewState + expandable ? explanations"
          icon={<ShieldWarning size={24} weight="regular" />}
          iconTone="danger"
          attentionBadge
        >
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              <StatusBadge status="human_confirmed" />
              <StatusBadge status="ai_preliminary" />
              <StatusBadge status="needs_review" />
              <StatusBadge status="conflict" />
              <StatusBadge status="missing" />
              <StatusBadge status="outdated" />
              <ConfidenceChip confidence={0.94} />
              <ConfidenceChip confidence={0.58} />
            </div>

            <div>
              <CalloutBanner
                tone="danger"
                title="Electrical cabinet appears outdated"
                summary="No SLS main switch & legacy screw-in fuses detected. Likely incompatible with PV + battery."
                details="Detected porcelain fuse carriers without a modern 35A SLS breaker or surge protection (ÜSS). Per VDE-AR-N 4100, a full meter cabinet replacement (~€2,500–€4,000) is typically required before grid feed-in."
                actionLabel="Add to electrical notes"
              />
            </div>
          </div>
        </SectionCard>

        {/* 5. INTERACTIVE OPTION TILES & CHECKLIST ROWS */}
        <SectionCard
          title="Interactive Checklist Rows & Option Tiles"
          subtitle="Try tapping an option tile, confirming an AI row, editing OCR text, or resolving the conflict"
          icon={<ListChecks size={24} weight="regular" />}
          iconTone="confirmed"
          progressText="Interactive"
          collapsible
        >
          <div className="space-y-4">
            {/* Option Tiles */}
            <div>
              <p className="mb-2 text-xs font-semibold tracking-wide text-muted uppercase">
                Option tiles
              </p>
              <div className="grid grid-cols-3 gap-2.5">
                {[
                  { label: "Single family", hint: "Detached house", icon: <House size={26} weight="regular" />, ai: true },
                  { label: "Multi family", hint: "2+ apartments", icon: <Buildings size={26} weight="regular" />, ai: false },
                  { label: "Commercial", hint: "Hall / warehouse", icon: <Warehouse size={26} weight="regular" />, ai: false },
                ].map((opt) => (
                  <OptionTile
                    key={opt.label}
                    label={opt.label}
                    hint={opt.hint}
                    visual={opt.icon}
                    aiRecommended={opt.ai && buildingType !== opt.label}
                    confirmed={buildingType === opt.label}
                    onClick={() => setBuildingType(opt.label)}
                  />
                ))}
              </div>
            </div>

            {/* Checklist Rows */}
            <div className="space-y-2.5">
              <p className="text-xs font-semibold tracking-wide text-muted uppercase">
                Checklist Rows (AI Preliminary · OCR Edit · Conflict)
              </p>

              <ChecklistRow
                icon={<House size={18} weight="regular" />}
                label="Roof Tile Type"
                value="Frankfurt pan tile"
                status={tileStatus}
                confidence={0.93}
                evidenceSummary="Detected flat trough with bold symmetrical concrete ridge profile from IMG_4021.jpg (roof close-up)."
                onConfirm={() => setTileStatus("human_confirmed")}
              />

              <ChecklistRow
                icon={<Barcode size={18} weight="regular" />}
                label="Electricity Meter ID (OCR)"
                value={meterId}
                status={meterStatus}
                confidence={0.78}
                editableValue
                evidenceSummary="OCR extracted from cropped meter nameplate in IMG_4034.jpg. Tap pencil to fix any misread digit."
                onConfirm={() => setMeterStatus("human_confirmed")}
                onChangeValue={(next) => {
                  setMeterId(next);
                  setMeterStatus("human_confirmed");
                }}
              />

              {hotWaterRow}
            </div>
          </div>
        </SectionCard>

        {/* 6. INTERACTIVE GOLDEN-RULE TOAST STACK & REVIEW SHEET */}
        <SectionCard
          eyebrow="Section 06 · Golden Rule Interaction"
          title="Toast Stack & Expandable Review Sheet"
          subtitle="Pick a toast state below, then tap the docked toast at the bottom to expand the ReviewSheet!"
          icon={<Stack size={24} weight="regular" />}
          iconTone="neutral"
        >
          <div className="space-y-3">
            <div className="flex flex-wrap gap-2">
              {(
                [
                  ["analyzing", "Analyzing"],
                  ["ready", "Ready (4 items)"],
                  ["warning", "Blurry Warning"],
                  ["alert", "Roof Alert"],
                  ["conflict", "Conflict"],
                ] as Array<[ToastKind, string]>
              ).map(([kind, label]) => (
                <Button
                  key={kind}
                  size="sm"
                  variant={toastKind === kind ? "primary" : "outline"}
                  onClick={() => setToastKind(kind)}
                >
                  {label}
                </Button>
              ))}
            </div>

            <p className="rounded-xl border border-line bg-canvas px-3 py-2 text-xs font-semibold text-subtle">
              Look at the floating dock pinned to the bottom of the screen — tap the toast pill to
              expand the <strong>ReviewSheet</strong> upwards, then tap <strong>Minimize</strong>{" "}
              to compact it right back into the stack without losing state.
            </p>
          </div>
        </SectionCard>
      </main>

      {/* Live Floating Golden-Rule Bottom Dock */}
      <ToastDock
        activeToast={DEMO_TOASTS[toastKind]}
        onExpandToast={() => setSheetOpen(true)}
        onCameraClick={() => {
          setCameraClicks((c) => c + 1);
          setToastKind("analyzing");
        }}
      />

      {/* Live Expandable Bottom-Up ReviewSheet */}
      <ReviewSheet
        open={sheetOpen}
        eyebrow="Interactive example"
        title={DEMO_TOASTS[toastKind].title}
        subtitle="Review the results and confirm the estimates."
        onCompactToToast={() => setSheetOpen(false)}
        onQuickCamera={() => {
          setSheetOpen(false);
          setCameraClicks((c) => c + 1);
          setToastKind("analyzing");
        }}
        footer={
          <div className="flex flex-wrap items-stretch gap-2 [&>button]:grow">
            <Button variant="outline" size="sm" onClick={() => setSheetOpen(false)}>
              Keep in queue
            </Button>
            {toastKind === "ready" && (
              <Button variant="success" size="sm" leftIcon={<CheckCircle size={18} weight="regular" />}
                onClick={() => {
                  setTileStatus("human_confirmed");
                  setMeterStatus("human_confirmed");
                  setSheetOpen(false);
                }}>Confirm all</Button>
            )}
          </div>
        }
      >
        {toastKind === "warning" ? (
          <CalloutBanner
            tone="gold"
            title="Photo is too blurry to read labels"
            summary="The meter serial number and breaker ratings are out of focus. Hold steady for 1 second and retake."
            actionLabel="Open camera to retake"
            onAction={() => {
              setSheetOpen(false);
              setToastKind("analyzing");
            }}
          />
        ) : toastKind === "alert" ? (
          <CalloutBanner
            tone="danger"
            title="Roof condition: Poor"
            summary="Inspect before mounting."
            details="Several tiles show cracks and chipped edges."
          />
        ) : toastKind === "conflict" ? hotWaterRow : toastKind === "analyzing" ? (
          <p role="status" className="text-sm">The visit checklist remains available while a photo is processed.</p>
        ) : (
          <>
            <ChecklistRow
              icon={<House size={18} weight="regular" />}
              label="Roof Tile Type"
              value="Frankfurt pan tile"
              status={tileStatus}
              confidence={0.93}
              evidenceSummary="Matched flat trough + centered ridge profile in IMG_4021.jpg."
              onConfirm={() => setTileStatus("human_confirmed")}
            />
            <ChecklistRow
              icon={<Barcode size={18} weight="regular" />}
              label="Electricity Meter ID (OCR)"
              value={meterId}
              status={meterStatus}
              confidence={0.78}
              editableValue
              onConfirm={() => setMeterStatus("human_confirmed")}
              onChangeValue={(next) => {
                setMeterId(next);
                setMeterStatus("human_confirmed");
              }}
            />
          </>
        )}
      </ReviewSheet>
    </>
  );
};
