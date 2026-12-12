import React, { useState } from "react";
import {
  House,
  Buildings,
  Warehouse,
  Lightning,
  Sun,
  MapPin,
  Camera,
  Microphone,
  UploadSimple,
  CheckCircle,
  Sparkle,
  Warning,
  ArrowsLeftRight,
  CubeFocus,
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
  REONIC_COLORS,
  ReviewSheet,
  SectionCard,
  StatusBadge,
  ToastDock,
  type ReviewStatus,
  type ToastItem,
  type ToastKind,
} from "./index";

const SWATCHES = [
  { name: "Reonic Navy", role: "Primary chrome & CTAs", hex: REONIC_COLORS.brand.navy, dark: true },
  { name: "Royal Blue", role: "Secondary surface & chips", hex: REONIC_COLORS.brand.royal, dark: true },
  { name: "Solar Gold", role: "AI preliminary & highlights", hex: REONIC_COLORS.gold.base, dark: false },
  { name: "Crisp White", role: "Card surface & navy text", hex: REONIC_COLORS.surface.card, dark: false },
  { name: "Field Canvas", role: "Outdoor-readable backdrop", hex: REONIC_COLORS.surface.canvas, dark: false },
  { name: "Confirmed Green", role: "Human-approved state", hex: REONIC_COLORS.status.confirmed, dark: true },
  { name: "Alert Red", role: "Conflict / incompatible", hex: REONIC_COLORS.status.danger, dark: true },
];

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
  angle_360: {
    id: "t-360",
    kind: "angle_360",
    title: "360° Exterior · 1 of 4 angles",
    subtitle: "Tap to add 3 more sides for 3D roof model",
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

  const [demoSides, setDemoSides] = useState(["Front"]);
  const hotWaterRow = (
    <ChecklistRow
      icon={<Thermometer size={18} weight="bold" />}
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
    <div className="min-h-screen bg-[#F2F5FC] pb-32">
      {/* Sticky Reonic Navy Brand Header */}
      <header className="sticky top-0 z-30 border-b-2 border-[#1C36AD] bg-[#071B71] text-white shadow-[0_6px_20px_rgba(7,27,113,0.22)]">
        <div className="mx-auto flex max-w-4xl items-center justify-between gap-3 px-4 py-3.5 sm:px-6">
          <div className="flex items-center gap-3">
            <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white text-[#071B71] shadow-xs">
              <Lightning size={24} weight="bold" />
            </span>
            <div>
              <p className="text-[11px] font-extrabold tracking-wider text-[#FFC043] uppercase">
                Reonic Site Visit Copilot
              </p>
              <h1 className="text-base leading-tight font-extrabold tracking-tight sm:text-lg">
                Design System & Component Kit
              </h1>
            </div>
          </div>

          <span className="hidden rounded-full border-2 border-[#2D48C4] bg-[#13288A] px-3 py-1 text-xs font-extrabold text-[#FFC043] sm:inline-flex">
            Mobile-First · Phosphor Bold
          </span>
        </div>
      </header>

      <main className="mx-auto max-w-4xl space-y-4 px-2.5 pt-4 sm:px-6">
        {/* Hero Overview Card — Reonic Navy Surface matching the Hackathon Slide */}
        <SectionCard
          surface="navy"
          eyebrow="UI Foundation · Ready for Team & Agents"
          title="Built for One-Thumb Field Speed"
          subtitle="Heavy tactile buttons, chunky Phosphor Bold icons, clear section framing, and the Golden-Rule bottom toast dock."
          icon={<Sparkle size={24} weight="bold" />}
          progressText="v1.0 Kit"
        >
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="rounded-2xl border-2 border-[#2A42B0] bg-[#13288A] p-3.5">
              <p className="text-xs font-extrabold text-[#FFC043]">01 · Brand Palette</p>
              <p className="mt-1 text-sm font-extrabold text-white">Navy · Royal · Gold · White</p>
              <p className="mt-1 text-xs font-semibold text-[#B7C6F5]">
                High-contrast light cards for outdoor sunlight + iconic Navy chrome.
              </p>
            </div>
            <div className="rounded-2xl border-2 border-[#2A42B0] bg-[#13288A] p-3.5">
              <p className="text-xs font-extrabold text-[#FFC043]">02 · Heavy Tactile UI</p>
              <p className="mt-1 text-sm font-extrabold text-white">3D Lip + Bold Strokes</p>
              <p className="mt-1 text-xs font-semibold text-[#B7C6F5]">
                44–56px touch targets with Phosphor Bold icons so actions are unmistakable.
              </p>
            </div>
            <div className="rounded-2xl border-2 border-[#2A42B0] bg-[#13288A] p-3.5">
              <p className="text-xs font-extrabold text-[#FFC043]">03 · Golden Rule</p>
              <p className="mt-1 text-sm font-extrabold text-white">Never Block Capture</p>
              <p className="mt-1 text-xs font-semibold text-[#B7C6F5]">
                Every dialog compacts into the bottom toast stack; Camera FAB is always live.
              </p>
            </div>
          </div>
        </SectionCard>

        {/* 1. COLOR TOKENS */}
        <SectionCard
          eyebrow="Section 01"
          title="Color Palette & Semantic Tokens"
          subtitle="Directly sampled from the Reonic slide theme (#071B71, #13288A, #FFC043, #FFFFFF)"
          icon={<Palette size={24} weight="bold" />}
          iconTone="navy"
        >
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {SWATCHES.map((s) => (
              <div
                key={s.name}
                className="overflow-hidden rounded-2xl border-2 border-[#C7D4F5] bg-white"
              >
                <div
                  className="flex h-16 items-end justify-between p-2.5"
                  style={{ backgroundColor: s.hex }}
                >
                  <span
                    className={`rounded-md px-1.5 py-0.5 text-[11px] font-extrabold tabular-nums ${
                      s.dark ? "bg-black/25 text-white" : "bg-white/80 text-[#071B71]"
                    }`}
                  >
                    {s.hex}
                  </span>
                </div>
                <div className="p-2.5">
                  <p className="text-xs font-extrabold text-[#071B71]">{s.name}</p>
                  <p className="mt-0.5 text-[11px] font-semibold text-[#586A9C]">{s.role}</p>
                </div>
              </div>
            ))}
          </div>
        </SectionCard>

        {/* 2. HEAVY-STROKE ICONOGRAPHY */}
        <SectionCard
          eyebrow="Section 02"
          title="Heavy-Stroke Icon System (Phosphor Bold)"
          subtitle="MIT open-source @phosphor-icons/react with weight='bold' across all 5 agent domains"
          icon={<Shapes size={24} weight="bold" />}
          iconTone="royal"
        >
          <div className="grid grid-cols-3 gap-2.5 sm:grid-cols-6">
            {[
              { label: "Roof", icon: <House size={24} weight="bold" />, tone: "navy" as const },
              { label: "Electrical", icon: <Lightning size={24} weight="bold" />, tone: "gold" as const },
              { label: "Solar / Geo", icon: <Sun size={24} weight="bold" />, tone: "gold" as const },
              { label: "Address", icon: <MapPin size={24} weight="bold" />, tone: "royal" as const },
              { label: "Camera", icon: <Camera size={24} weight="bold" />, tone: "navy" as const },
              { label: "Voice", icon: <Microphone size={24} weight="bold" />, tone: "royal" as const },
              { label: "360° Scan", icon: <CubeFocus size={24} weight="bold" />, tone: "softBlue" as const },
              { label: "Upload", icon: <UploadSimple size={24} weight="bold" />, tone: "softBlue" as const },
              { label: "OCR / ID", icon: <Barcode size={24} weight="bold" />, tone: "softBlue" as const },
              { label: "Confirmed", icon: <CheckCircle size={24} weight="bold" />, tone: "confirmed" as const },
              { label: "Conflict", icon: <ArrowsLeftRight size={24} weight="bold" />, tone: "danger" as const },
              { label: "Outdated", icon: <ShieldWarning size={24} weight="bold" />, tone: "danger" as const },
            ].map((item) => (
              <div
                key={item.label}
                className="flex flex-col items-center gap-1.5 rounded-2xl border-2 border-[#E6ECFF] bg-[#F8FAFF] p-3 text-center"
              >
                <IconBadge tone={item.tone} size="md">
                  {item.icon}
                </IconBadge>
                <span className="text-xs font-extrabold text-[#071B71]">{item.label}</span>
              </div>
            ))}
          </div>
        </SectionCard>

        {/* 3. HEAVY TACTILE BUTTONS & CAMERA FAB */}
        <SectionCard
          eyebrow="Section 03"
          title="Heavy Tactile Buttons & Camera FAB"
          subtitle="Click any button to test the physical 3D bottom-lip press feel"
          icon={<Sliders size={24} weight="bold" />}
          iconTone="gold"
        >
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2.5">
              <Button variant="primary" leftIcon={<Check size={18} weight="bold" />}>
                Primary Navy
              </Button>
              <Button variant="secondary" leftIcon={<Compass size={18} weight="bold" />}>
                Royal Blue
              </Button>
              <Button variant="gold" leftIcon={<Sparkle size={18} weight="bold" />}>
                Solar Gold CTA
              </Button>
              <Button variant="success" leftIcon={<CheckCircle size={18} weight="bold" />}>
                Confirm All
              </Button>
              <Button variant="danger" leftIcon={<Warning size={18} weight="bold" />}>
                Retake Photo
              </Button>
              <Button variant="outline" rightIcon={<ArrowRight size={18} weight="bold" />}>
                Outline
              </Button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border-2 border-[#DCE5FF] bg-[#F2F5FC] p-3.5">
              <div className="flex flex-wrap items-center gap-2.5">
                <Button size="sm" variant="primary">
                  Small (40px)
                </Button>
                <Button size="md" variant="primary">
                  Medium (48px)
                </Button>
                <Button size="lg" variant="gold" leftIcon={<Camera size={20} weight="bold" />}>
                  Large Field CTA (56px)
                </Button>
              </div>

              <div className="flex items-center gap-3">
                <div className="text-right">
                  <p className="text-xs font-extrabold text-[#071B71]">Persistent Camera FAB</p>
                  <p className="text-[11px] font-semibold text-[#586A9C]">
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
          eyebrow="Section 04"
          title="Status Badges & Critical Callout Banners"
          subtitle="Direct 1-to-1 mapping to copilot/schema.py ReviewState + expandable ? explanations"
          icon={<ShieldWarning size={24} weight="bold" />}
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

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <CalloutBanner
                tone="danger"
                title="Electrical cabinet appears outdated"
                summary="No SLS main switch & legacy screw-in fuses detected. Likely incompatible with PV + battery."
                details="Detected porcelain fuse carriers without a modern 35A SLS breaker or surge protection (ÜSS). Per VDE-AR-N 4100, a full meter cabinet replacement (~€2,500–€4,000) is typically required before grid feed-in."
                actionLabel="Add to electrical notes"
              />
              <CalloutBanner
                tone="gold"
                title="360° Exterior Capture Recommended"
                summary="Front facade captured (1 of 4 angles). Snap left, back & right sides for automatic 3D roof reconstruction."
                details="Capturing 3–4 exterior angles lets the Roof & 3D pipeline verify dormers, chimney shading, and ridge geometry without climbing onto the roof."
                actionLabel="Queue 360° capture"
                actionDoneLabel="360° queued in toast"
                onAction={() => setToastKind("angle_360")}
              />
            </div>
          </div>
        </SectionCard>

        {/* 5. INTERACTIVE OPTION TILES & CHECKLIST ROWS */}
        <SectionCard
          eyebrow="Section 05"
          title="Interactive Checklist Rows & Option Tiles"
          subtitle="Try tapping an option tile, confirming an AI row, editing OCR text, or resolving the conflict"
          icon={<ListChecks size={24} weight="bold" />}
          iconTone="confirmed"
          progressText="Interactive"
          collapsible
        >
          <div className="space-y-4">
            {/* Option Tiles */}
            <div>
              <p className="mb-2 text-xs font-extrabold tracking-wide text-[#586A9C] uppercase">
                Tactile Option Tiles (tap to switch)
              </p>
              <div className="grid grid-cols-3 gap-2.5">
                {[
                  { label: "Single family", hint: "Detached house", icon: <House size={26} weight="bold" />, ai: true },
                  { label: "Multi family", hint: "2+ apartments", icon: <Buildings size={26} weight="bold" />, ai: false },
                  { label: "Commercial", hint: "Hall / warehouse", icon: <Warehouse size={26} weight="bold" />, ai: false },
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
              <p className="text-xs font-extrabold tracking-wide text-[#586A9C] uppercase">
                Checklist Rows (AI Preliminary · OCR Edit · Conflict)
              </p>

              <ChecklistRow
                icon={<House size={18} weight="bold" />}
                label="Roof Tile Type"
                value="Frankfurt pan tile"
                status={tileStatus}
                confidence={0.93}
                evidenceSummary="Detected flat trough with bold symmetrical concrete ridge profile from IMG_4021.jpg (roof close-up)."
                onConfirm={() => setTileStatus("human_confirmed")}
              />

              <ChecklistRow
                icon={<Barcode size={18} weight="bold" />}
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
          icon={<Stack size={24} weight="bold" />}
          iconTone="navy"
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
                  ["angle_360", "360° Nudge"],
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

            <p className="rounded-xl border-2 border-[#DCE5FF] bg-[#F2F5FC] px-3 py-2 text-xs font-semibold text-[#394B82]">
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
              <Button variant="success" size="sm" leftIcon={<CheckCircle size={18} weight="bold" />}
                onClick={() => {
                  setTileStatus("human_confirmed");
                  setMeterStatus("human_confirmed");
                  setSheetOpen(false);
                }}>Confirm all</Button>
            )}
            {toastKind === "angle_360" && (
              <Button variant="ghost" onClick={() => setSheetOpen(false)}>Skip this example</Button>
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
        ) : toastKind === "conflict" ? hotWaterRow : toastKind === "angle_360" ? (
          <div className="grid grid-cols-2 gap-2">
            {["Front", "Left", "Back", "Right"].map((side) => (
              <Button key={side} variant={demoSides.includes(side) ? "success" : "outline"}
                disabled={demoSides.includes(side)} onClick={() => setDemoSides((sides) => [...sides, side])}>
                {demoSides.includes(side) ? `${side} captured` : `Simulate ${side.toLowerCase()} photo`}
              </Button>
            ))}
          </div>
        ) : toastKind === "analyzing" ? (
          <p role="status" className="text-sm">The visit checklist remains available while a photo is processed.</p>
        ) : (
          <>
            <ChecklistRow
              icon={<House size={18} weight="bold" />}
              label="Roof Tile Type"
              value="Frankfurt pan tile"
              status={tileStatus}
              confidence={0.93}
              evidenceSummary="Matched flat trough + centered ridge profile in IMG_4021.jpg."
              onConfirm={() => setTileStatus("human_confirmed")}
            />
            <ChecklistRow
              icon={<Barcode size={18} weight="bold" />}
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
    </div>
  );
};
