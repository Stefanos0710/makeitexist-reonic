# Reonic Site Visit Copilot — Design System & UI Component Guideline

> **Canonical UI reference for all teammates and AI coding agents.**
> Build every screen in `frontend/` by importing components and tokens from `src/design-system`.
> Do **not** invent ad-hoc hex colors, thin-stroke icon packs, unframed divs, or blocking modals.

---

## 1. Visual Identity & Brand Tokens

Sampled directly from the Reonic Hackathon brand theme (`src/design-system/tokens.css` and `src/design-system/tokens.ts`):

| Role | Token Path (`REONIC_COLORS.*`) | CSS Variable | Hex | Usage |
|---|---|---|---|---|
| **Primary Deep Navy** | `brand.navy` | `--reonic-navy` | `#071B71` | Sticky top bar, primary CTA buttons, primary text on light, Navy hero/sheet headers |
| **Deep Navy Lip** | `brand.navyDeep` | `--reonic-navy-deep` | `#04104A` | 2px border & 4px tactile bottom lip on primary Navy buttons |
| **Secondary Royal Blue** | `brand.royal` | `--reonic-royal` | `#13288A` | Secondary buttons, elevated cards on Navy surfaces, section eyebrow labels |
| **Royal Blue Hover** | `brand.royalHover` | `--reonic-royal-hover` | `#1C36AD` | Hover state for Royal Blue / Navy surfaces & dark card borders |
| **Soft Blue Tint** | `brand.blueSoft` | `--reonic-blue-soft` | `#E6ECFF` | Soft icon badge fills, selected light tile fill, subtle section dividers |
| **Heavy Blue Border** | `brand.blueBorder` | `--reonic-blue-border` | `#C7D4F5` | Default `2px` card borders, outline buttons, progress pills |
| **Solar Gold Accent** | `gold.base` | `--reonic-gold` | `#FFC043` | AI-preliminary badges, persistent Camera FAB, Navy surface eyebrows, high-priority CTAs |
| **Solar Gold Deep Lip** | `gold.deep` | `--reonic-gold-deep` | `#D4920E` | Heavy `2px` border & `4px` bottom lip on Gold buttons & Camera FAB |
| **Solar Gold Soft Tint** | `gold.soft` | `--reonic-gold-soft` | `#FFF6DC` | AI-estimate row/badge backgrounds, 360° nudge banners, blurry warnings |
| **Solar Gold Border** | `gold.border` | `--reonic-gold-border` | `#F3C85C` | Border for AI-preliminary rows & low-confidence chips |
| **Field Light Canvas** | `surface.canvas` | `--surface-canvas` | `#F2F5FC` | Outdoor sunlight-readable page background |
| **Pure Card White** | `surface.card` | `--surface-card` | `#FFFFFF` | Light `SectionCard` body, crisp text on Navy surfaces |
| **Subtle Surface** | `surface.subtle` | `--surface-subtle` | `#EAF0FB` | Unfilled/missing status badge background |
| **Confirmed Green** | `status.confirmed` | `--status-confirmed` | `#16A34A` | Human-confirmed checkmarks, `Confirm` / `Finish` CTAs (`deep: #117A37`, `soft: #E7F9EE`) |
| **Alert Red** | `status.danger` | `--status-danger` | `#DC2626` | Conflicts, incompatible/outdated callouts, retake photo, finish-gate `!` badges (`deep: #A31818`, `soft: #FEE8E8`) |

### Typography, Borders & Tactile Physics
- **Font Family:** `"Plus Jakarta Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`
  - Eyebrows: `11px`, `font-extrabold`, `uppercase`, `tracking-wider` (`#13288A` on light, `#FFC043` on Navy)
  - Section Titles: `18px` (`text-lg`), `font-extrabold`, `tracking-tight`
  - Checklist Values: `16px` (`text-base`), `font-extrabold`, `#071B71`
  - Supporting copy / hints: `12px` (`text-xs`), `font-semibold` (`#586A9C` on light, `#B7C6F5` on Navy)
- **Heavy Framing:** All cards, rows, badges, and buttons use `2px` borders (`border-2`). Cards use `rounded-[20px]` or `rounded-2xl` (`16px`).
- **Tactile 3D Lip:** Primary interactive controls (`Button`, `CameraFab`, `OptionTile`, `ToastDock` pill) use `border-b-[4px]` (or `border-b-[5px]` on `CameraFab`) + `.reonic-tactile`, physically depressing `translateY(2px)` with `active:border-b-2` on press.
- **Touch Targets:** Minimum `40px` (`sm`), `48px` (`md`), `56px` (`lg`), and `60×60px` (`CameraFab`) for reliable one-thumb outdoor use.

---

## 2. Heavy-Stroke Iconography (`@phosphor-icons/react`)

- **Library:** `@phosphor-icons/react` (MIT license — already installed in `frontend/package.json`).
- **Mandatory Weight:** ALWAYS pass `weight="bold"` so strokes stay thick, rounded, and legible in sunlight.
- **Standard Sizes:**
  - `15–16px`: Inside `StatusBadge`, small buttons, conflict source labels, details chevron
  - `18px`: Inside `md` buttons and `sm` `IconBadge` (checklist rows)
  - `22–24px`: Inside `md` `IconBadge` (section headers) and `CalloutBanner`
  - `26–28px`: Inside `OptionTile` visuals and `CameraFab`
- **Recommended Domain Icons:**
  - **Roof:** `House`, `CubeFocus`, `Compass`
  - **Electrical:** `Lightning`, `Barcode`, `ShieldWarning`, `Plugs`
  - **Site Geo / Solar:** `MapPin`, `Sun`, `MapTrifold`
  - **Voice / Files / Capture:** `Camera`, `Microphone`, `UploadSimple`, `FileText`, `NotePencil`
  - **Review States:** `CheckCircle` (confirmed), `Sparkle` (AI estimate), `Warning` (needs review / blurry), `ArrowsLeftRight` (conflict), `CircleDashed` (unfilled), `WarningCircle` (finish-gate `!`)

---

## 3. Core UX & Interaction Rules (HARD INVARIANTS)

1. **Golden Rule (Never Block Capture):**
   - Any interaction can be abandoned at any moment to snap a photo or edit another section.
   - All unreviewed AI updates, blurry photo retakes, conflicts, and 360° exterior nudges live in **`ToastDock`** at the bottom.
   - Every review dialog opens upward via **`ReviewSheet`** when tapping the toast and can always be compacted (`Minimize` / `Keep AI`) right back into the toast without losing progress.
   - **`CameraFab`** stays pinned bottom-right at all times.
2. **Toast Queue = Live Step-by-Step Todo List (NOT Generic Notifications!):**
   - **STRICTLY FORBIDDEN:** Never push meaningless status toasts (`"Saved!"`, `"Uploaded!"`, `"Done!"`). Every toast MUST map to real unresolved `affectedItemIds`, `isBlurryRetake`, `is360Prompt`, or a real `callout` flag.
   - **Expandable Queue:** The bottom-left Stack button fans out the entire pending queue so the user can tackle steps in any order.
   - **Two-Way Sync & Superseding:** `syncedToastStack` derives remaining items live from `visit.items`. Confirming/resolving an item in the Root Checklist shrinks or removes its toast automatically. When a newer conflict or extraction touches an item, `supersedeAndResolveJob()` strips that item from older toasts and deletes any older `"Needs verification"` toast that now has 0 items left.
3. **Instant Visual Intuitiveness (Zero Paragraphs):**
   - Every `<ChecklistRow>` uses a **2-part anatomy**: explicit Field Header on top + **directly tappable typed input box** below (`inputKind="date"` with calendar icon + quick quarters/date picker, `inputKind="select"` with tactile option pills, `inputKind="text"` with inline edit).
   - Conflicts MUST render as side-by-side **`VS` cards** (`[🎤 Transcript] VS [📷 Photo AI]`), never text paragraphs.
   - `<CalloutBanner>` uses 2–3 short scannable `tags` chips (`No SLS Switch`, `Legacy Fuses`, `Cabinet Upgrade`) + `?` button for full technical details.
4. **Yellow vs. Green Approval Semantics:**
   - `ai_preliminary` → **Solar Gold (`#FFC043`)** chip + yellow-tinted row. Allowed at project finish, clearly marked as AI-filled.
   - `human_confirmed` → **Confirmed Green (`#16A34A`)** chip + green-tinted row. Triggered only when the user taps **Confirm**, edits a value, or resolves a conflict.
   - Dismissing/minimizing a sheet NEVER silently marks items as `human_confirmed`.

---

## 4. Complete Component API Reference (`src/design-system`)

Import everything from the barrel:

```tsx
import {
  REONIC_COLORS,
  ICON_DEFAULTS,
  Button,
  CameraFab,
  IconBadge,
  StatusBadge,
  ConfidenceChip,
  SectionCard,
  CalloutBanner,
  OptionTile,
  ChecklistRow,
  ToastDock,
  ReviewSheet,
} from "./design-system";
```

### 4.1 `Button` & `CameraFab` (`components/Button.tsx`)
Heavy 3D-lip tactile buttons and persistent bottom-right Camera FAB.
- **Props (`Button`):**
  - `variant?: "primary" | "secondary" | "gold" | "success" | "danger" | "outline" | "onNavyOutline" | "ghost"` (default `"primary"`)
  - `size?: "sm" | "md" | "lg"` (default `"md"` — `40px` / `48px` / `56px`)
  - `leftIcon?: React.ReactNode`, `rightIcon?: React.ReactNode`
  - `fullWidth?: boolean`
  - Extends `React.ButtonHTMLAttributes<HTMLButtonElement>`
- **Props (`CameraFab`):**
  - `label?: string` (aria-label, default `"Take photo"`)
  - `badgeCount?: number` (optional navy counter pill top-right)
  - Extends `React.ButtonHTMLAttributes<HTMLButtonElement>`
- **Usage:**
  ```tsx
  <Button variant="gold" size="lg" leftIcon={<Camera size={20} weight="bold" />}>
    Capture Roof Photo
  </Button>
  <Button variant="success" size="sm" leftIcon={<Check size={16} weight="bold" />}>
    Confirm
  </Button>
  ```

### 4.2 `IconBadge` (`components/IconBadge.tsx`)
Standardized heavy-bordered icon container for section headers and checklist rows.
- **Props:**
  - `tone?: "navy" | "royal" | "gold" | "softBlue" | "confirmed" | "danger" | "onNavy"` (default `"softBlue"`)
  - `size?: "sm" | "md" | "lg"` (`36px` / `44px` / `52px`)
  - `children: React.ReactNode` (pass a Phosphor icon with `weight="bold"`)

### 4.3 `StatusBadge` & `ConfidenceChip` (`components/StatusBadge.tsx`)
Direct 1-to-1 visual mapping of `copilot/schema.py` review & flag states.
- **Type `ReviewStatus`:** `"human_confirmed" | "ai_preliminary" | "needs_review" | "conflict" | "missing" | "outdated"`
- **Props (`StatusBadge`):**
  - `status: ReviewStatus`
  - `compact?: boolean` (smaller pill for dense rows)
  - `label?: string` (optional override text)
- **Props (`ConfidenceChip`):**
  - `confidence: number` (`0..1`; below `0.70` automatically highlights in gold warning tint)

### 4.4 `SectionCard` (`components/SectionCard.tsx`)
Primary sectioning frame for every checklist group, metadata card, or Navy hero banner.
- **Props:**
  - `eyebrow?: string` (uppercase micro-label)
  - `title: string`
  - `subtitle?: string`
  - `icon?: React.ReactNode` (wrapped in `IconBadge` automatically)
  - `iconTone?: IconBadgeTone`
  - `surface?: "light" | "navy"` (default `"light"`; `"navy"` uses `#071B71` + `#FFC043` eyebrow)
  - `progressText?: string` (e.g. `"3/5"` or `"Done"`)
  - `attentionBadge?: boolean` (renders red `!` finish-gate badge next to title)
  - `collapsible?: boolean`, `defaultOpen?: boolean`
  - `headerRight?: React.ReactNode`
  - `children: React.ReactNode`
- **Usage:**
  ```tsx
  <SectionCard
    eyebrow="Section 02"
    title="Electrical Cabinet"
    subtitle="Meter ID, SLS switch & PV compatibility"
    icon={<Lightning size={24} weight="bold" />}
    iconTone="gold"
    progressText="2/4"
    attentionBadge
    collapsible
  >
    {/* ChecklistRow items */}
  </SectionCard>
  ```

### 4.5 `CalloutBanner` (`components/CalloutBanner.tsx`)
High-visibility domain flag banner (outdated electrical cabinet, asbestos warning, 360° exterior capture suggestion, blurry retake notice).
- **Props:**
  - `tone?: "danger" | "gold" | "navy"` (default `"danger"`)
  - `title: string`
  - `summary: string`
  - `details?: string` (revealed only when user taps the `?` icon button)
  - `actionLabel?: string` (renders one-tap CTA button, e.g. `"Add to electrical notes"`)
  - `actionDoneLabel?: string` (default `"Added to notes"`)
  - `onAction?: () => void`

### 4.6 `OptionTile` (`components/OptionTile.tsx`)
Duolingo-style selectable visual card for discrete choices (building type, roof tile type, mossiness, roof condition).
- **Props:**
  - `label: string`
  - `hint?: string`
  - `visual?: React.ReactNode` (accepts a Phosphor Bold icon **or** a 3D Three.js canvas!)
  - `selected?: boolean` (Reonic Navy border + soft blue fill)
  - `aiRecommended?: boolean` (Solar Gold border + `AI` sparkle badge)
  - `confirmed?: boolean` (Confirmed Green border + green check badge)
  - `onClick?: () => void`

### 4.7 `ChecklistRow` (`components/ChecklistRow.tsx`)
Canonical row primitive shared across every checklist domain (Roof, Electrical, Site Geo, Voice).
- **Props:**
  - `icon: React.ReactNode`
  - `label: string`
  - `value?: string`
  - `status: ReviewStatus`
  - `confidence?: number`
  - `evidenceSummary?: string` (collapsed by default under `"Details & evidence"`)
  - `editableValue?: boolean` (adds pencil button + inline input + `Save` for OCR/text correction)
  - `conflictChoices?: [ConflictChoice, ConflictChoice]` (renders two-source resolution buttons when `status === "conflict"`)
  - `onConfirm?: () => void` (renders one-tap green `Confirm` button when `ai_preliminary` or `needs_review`)
  - `onChangeValue?: (nextValue: string) => void`
  - `onResolveConflict?: (chosenValue: string) => void`

### 4.8 `ToastDock` (`components/ToastDock.tsx`)
Persistent Golden-Rule bottom dock combining the expandable toast stack pill and the gold `CameraFab`.
- **Types:**
  - `ToastKind = "analyzing" | "ready" | "warning" | "alert" | "conflict" | "angle_360"`
  - `ToastItem = { id: string; kind: ToastKind; title: string; subtitle: string; countBadge?: number; canDismiss?: boolean }`
- **Props:**
  - `toasts?: ToastItem[]` (the current review queue in priority order)
  - `activeToast?: ToastItem | null` (single-entry preview)
  - `queuedCount?: number` (additional entries counted by the queue button in a preview)
  - `onExpandToast?: (toast: ToastItem) => void`
  - `onCameraClick?: () => void`
  - `inlinePreview?: boolean` (optional non-fixed mode for embedded previews)

### 4.9 `ReviewSheet` (`components/ReviewSheet.tsx`)
Bottom-up review sheet that expands from `ToastDock` and always supports minimizing back to the toast stack or jumping straight to the camera.
- **Props:**
  - `open: boolean`
  - `eyebrow?: string`
  - `title: string`
  - `subtitle?: string` (supporting text at the start of the scrollable body)
  - `onCompactToToast: () => void` (wired to the `Minimize` button in the Navy header)
  - `onQuickCamera?: () => void` (optional gold camera icon button in the Navy header)
  - `footer?: React.ReactNode` (sticky white footer for `"Keep in queue"` / `"Confirm all"`)
  - `children: React.ReactNode`

---

## 5. Local Interactive Showcase

Run the live interactive component playground anytime to test press states, colors, and responsive mobile layout:

```bash
cd frontend
npm install
npm run dev
# Opens http://127.0.0.1:5174/
```
