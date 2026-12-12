---
name: reonic-design-system
description: Design system, shared color tokens, Phosphor outline icons, reusable React UI primitives, and hard UX anti-patterns for the Reonic Site Visit Copilot frontend. Load this skill BEFORE creating or editing any UI screen, toast, modal, checklist row, or domain integration.
---

# Reonic Site Visit Copilot — Strict UI Design System & Integration Skill

**Load this skill before touching any file in `frontend/`.** Every teammate's domain (`roof`, `electrical`, `site_geo`, `voice`) MUST plug into this exact system without deviating.

---

## 1. STRICTLY FORBIDDEN ANTI-PATTERNS (DO NOT DO THESE)

1. **NO Meaningless / Generic Toast Notifications:**
   - NEVER push toasts like `"Photo uploaded!"`, `"Changes saved!"`, `"Address updated!"`, or `"Success!"`.
   - `ToastDock` is an **expandable step-by-step review queue**, NOT a notification banner. Every toast MUST represent an unresolved review task (`affectedItemIds`, `isBlurryRetake`, or a real `callout` flag).
2. **NO Stale / Unsynced Toasts:**
   - NEVER leave a toast in the queue after its items are confirmed/resolved in the Root Checklist.
   - NEVER show BOTH an older `"Needs verification"` toast AND a newer `"Conflict"` toast for the same item. Always use `supersedeAndResolveJob()` so newer extractions/conflicts strip claimed `item_id`s from older toasts and delete empty superseded toasts.
3. **NO Convoluted Random Items or Walls of Text:**
   - NEVER add arbitrary debug cards, multi-paragraph explanations, or non-schema fields directly into checklist sections.
   - Every checklist field MUST use `<ChecklistRow>` with explicit `inputKind` (`"text" | "date" | "select"`), a directly tappable value box, and concise labels.
   - Every conflict MUST render as visual side-by-side **`VS` cards** (zero sentences to read).
   - Every alert MUST render as `<CalloutBanner>` with 2–3 short `tags` chips and put technical norm text inside `details` behind the `?` button.
4. **Use the shared design system:** Build with `frontend/src/design-system` primitives. For feature-specific controls, reuse the typography, spacing, colors and focus styles from the component kit. Use bottom sheets for review flows.

## 2. Visual baseline

Read [the design system](../../../frontend/DESIGN_SYSTEM.md) and [reference analysis](../../../frontend/REFERENCE_ANALYSIS.md). Use white cards, a neutral canvas, near-black text and thin gray borders. Use action blue for primary buttons and indigo for inline actions. Use amber, green and red for labeled review states. Use Phosphor regular outlines and the system sans stack.

## 3. Exact Integration Recipe for Teammates (Electrical / Site Geo / Voice)

Follow `handleCaptureRealRoof` in `frontend/src/screens/ChecklistHomeScreen.tsx` verbatim:

1. **Trigger from `CameraScreen` or Section Action** → close full-screen capture immediately so the user returns to the Home Checklist (Golden Rule).
2. **Push an `"analyzing"` job** into `toastStack` via `pushOrReplaceJob({ id, kind: "analyzing", ... })`.
3. **Call your backend endpoint** (proxied via `frontend/vite.config.ts`).
4. **Patch `visit.items`** via `patchItems(...)` mapping your backend outputs to real `item.id`s with `status`:
   - `confidence >= 0.70` → `"ai_preliminary"` (Solar Gold ✓)
   - `confidence < 0.70` → `"needs_review"` (no pre-selected value)
   - Source mismatch → `"conflict"` + `conflictChoices: [sourceA, sourceB]`
   - Critical incompatibility → `"outdated"` + `CalloutFlag` with `tags` & `details`
5. **Resolve the toast via `supersedeAndResolveJob(jobId, { kind, title, subtitle, affectedItemIds, callout })`**:
   - Automatically removes superseded items from older toasts, deletes empty older toasts, and stays live-synced with `visit.items` via `syncedToastStack`.

---

## 4. Canonical References

- Complete TypeScript props & token table: `frontend/DESIGN_SYSTEM.md`
- Reference live integration (Roof AI + 3D swatches): `frontend/src/screens/ChecklistHomeScreen.tsx` & `frontend/src/components/roof/Roof3DFieldCard.tsx`
- Interactive component playground: `frontend/src/design-system/DesignSystemShowcase.tsx` (`npm run dev` in `frontend/` → `http://127.0.0.1:5174/`)
