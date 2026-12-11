# Team Instructions (Claude Code / Coding Agents)

**STOP AND READ BEFORE WRITING ANY CODE:**
1. Read [`AGENTS.md`](AGENTS.md) — especially **Section 1 (Golden UX Rule)** and **Section 3 (Hard UI & Design System Invariants)**.
2. Load both skills before modifying any agent, API endpoint, or UI component:
   - **UX workflow skill:** [`.agents/skills/reonic-ux-workflow/SKILL.md`](.agents/skills/reonic-ux-workflow/SKILL.md)
   - **UI Design System skill & anti-patterns:** [`.agents/skills/reonic-design-system/SKILL.md`](.agents/skills/reonic-design-system/SKILL.md)
   - **Complete UI Component API & Sync Contract:** [`frontend/DESIGN_SYSTEM.md`](frontend/DESIGN_SYSTEM.md)

### Non-Negotiable UI Rules (Do Not Breach)
- **NO generic toasts** (`"Saved!"`, `"Done!"`). `ToastDock` holds ONLY live-synced actionable review tasks that auto-disappear when resolved in the Root Checklist and supersede older toasts on conflicts.
- **NO raw buttons, ad-hoc colors, thin icons, or text walls.** Import strictly from `frontend/src/design-system` + `@phosphor-icons/react` (`weight="bold"`).
- **NO convoluted random fields.** Every field uses `<ChecklistRow>` with explicit `inputKind` (`"text" | "date" | "select"`), directly tappable value box, visual `VS` conflict cards, and `<CalloutBanner tags={[...]}>`.
- **Reference integration:** Copy the exact pattern of `handleCaptureRealRoof` + `supersedeAndResolveJob` in `frontend/src/screens/ChecklistHomeScreen.tsx`.

- **Decided UX baseline & 8-beat demo spec:** [`docs/DEMO_WORKFLOW_SPEC.md`](docs/DEMO_WORKFLOW_SPEC.md)
- **58-frame interactive mobile storyboard:** [`docs/demo_walkthrough_deck.html`](docs/demo_walkthrough_deck.html)
