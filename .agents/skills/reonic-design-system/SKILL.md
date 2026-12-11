---
name: reonic-design-system
description: Design system, brand color tokens, heavy-stroke Phosphor Bold icon rules, and reusable React UI primitives for the Reonic Site Visit Copilot frontend. Load this skill whenever creating or editing UI screens, modals, checklists, or domain cards so all teammate screens stay 100% visually and behaviorally consistent.
---

# Reonic Site Visit Copilot — UI Design System Skill

Use this skill whenever building or modifying any frontend screen or component in `frontend/`.

## Mandatory Visual & Interaction Rules

1. **Exact Brand Palette (from Reonic slide theme):**
   - Primary Deep Navy: `#071B71` (lip/border `#04104A`)
   - Secondary Royal Blue: `#13288A` (hover `#1C36AD`)
   - Solar Gold Accent: `#FFC043` (lip/border `#D4920E`, soft `#FFF6DC`)
   - Crisp White cards `#FFFFFF` on light outdoor-readable canvas `#F2F5FC`
   - Semantic Confirmed Green `#16A34A` and Alert Red `#DC2626`
   - Import `REONIC_COLORS` from `src/design-system` — never invent ad-hoc brand hex codes.

2. **Heavy-Stroke Icons (`@phosphor-icons/react`):**
   - Always use `@phosphor-icons/react` with `weight="bold"`. Do not mix thin-stroke icon packs.
   - Wrap section and row icons in `<IconBadge>` so framing and contrast stay uniform.

3. **Heavy Tactile Buttons & Clear Sectioning:**
   - Always use `<Button>` (heavy 2px border + 4px tactile bottom lip, 40–56px touch targets) instead of raw `<button>`.
   - Group every domain checklist or form block inside `<SectionCard>` (`surface="light"` for checklists, `surface="navy"` for hero/project banners).

4. **Reuse Canonical Primitives (Do Not Rebuild):**
   - `src/design-system/index.ts` exports: `Button`, `CameraFab`, `SectionCard`, `IconBadge`, `StatusBadge`, `ConfidenceChip`, `CalloutBanner`, `OptionTile`, `ChecklistRow`, `ToastDock`, `ReviewSheet`.
   - Every checklist item row MUST use `<ChecklistRow>` (with `evidenceSummary` collapsed by default).
   - Critical domain warnings (e.g. outdated electrical cabinet, 360° exterior capture nudge) MUST use `<CalloutBanner>` with `details` behind the `?` button.
   - All async review dialogs MUST expand from `<ToastDock>` via `<ReviewSheet>` and support minimizing back to the toast at any moment (Golden Rule).

5. **Reference & Live Preview:**
   - Full API reference: `frontend/DESIGN_SYSTEM.md`
   - Interactive component playground: `frontend/src/design-system/DesignSystemShowcase.tsx` (`npm run dev` in `frontend/` → `http://127.0.0.1:5174/`)
   - Full UX flow & Golden Rule contract: `.agents/skills/reonic-ux-workflow/SKILL.md`
