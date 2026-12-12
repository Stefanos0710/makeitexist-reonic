# Site Visit Copilot design system

The current visual baseline is documented in [Reference analysis](REFERENCE_ANALYSIS.md). Shared CSS tokens live in [tokens.css](src/design-system/tokens.css). The UI Kit beside the phone pairing control in the desktop preview shows the tokens and components.

## Visual rules

- Use white panels on the neutral canvas. Use the gray well for editable fields, quiet controls and icon tiles.
- Set interface text in the local system sans. Use 600–700 weights for headings and actions, 400–500 for supporting copy, and tabular digits for counts and elapsed time.
- Use 1 px neutral borders and separators. Use 20 px panel corners, 12 px control corners, and full pills for counts and floating controls. Reserve elevation for the review queue, sheets and the capture button.
- Use Phosphor regular outlines with 16–22 px glyphs. Filled indicators work for active recording, capture status and finish blockers. Keep tap targets at least 44 px for shared buttons.
- Use `action` for primary blue controls and `link` for inline indigo emphasis and focus. `#1A69E8` is the action blue used behind white text for stronger contrast than the sampled `#1C71EE`.
- Pair color with a glyph and a readable label. Use amber for AI estimates and retakes, green for verified answers, and red for conflicts, warnings and active recording. The pastel blue is also used for transcript evidence.
- Lay out the checklist and project pages in one column on narrow screens. On wider screens, use a separate visit overview and keep the checklist as a readable, flexible column. Long names, values, evidence and button labels wrap.
- Keep the capture viewfinder dark for photo contrast. Its controls, sample strip and note field follow the neutral palette.

## Components and states

| Component | Use |
| --- | --- |
| `Button` | `primary` for the main action, `secondary` for tinted supporting actions, `outline` and `ghost` for quiet controls, `gold` for amber actions, `success` and `danger` for semantic actions. Sizes are 44, 48 and 56 px minimum heights. |
| `CameraFab` | The single 56 px floating blue capture action, anchored with the review dock. |
| `SectionCard` | White section panel with icon plate, title, optional metadata, count and chevron. Expandable panels use a button and expose their open state. |
| `ChecklistRow` | Field header with status above a directly tappable input or evidence well. Conflicts show source choices side by side. Missing photo slots use a dashed well and a capture action. |
| `IconBadge`, `StatusBadge`, `ConfidenceChip` | Neutral or tinted plates and compact status indicators. |
| `OptionTile` | Selectable choices such as roof swatches. Use a distinct tint and border for selection and verification. |
| `CalloutBanner` | Small icon and semantic tint, concise tags, expanded technical details, and any relevant actions. |
| `ToastDock` | A floating white review queue with semantic icon tiles. Unresolved actions stay accessible while the checklist remains usable. |
| `ReviewSheet` | A white bottom sheet with gray handle, labeled heading, scrollable content and sticky footer. Minimize and Escape restore the working surface. |

Review behavior and finish semantics are defined in the [UX workflow instructions](../.agents/skills/reonic-ux-workflow/SKILL.md). The component API is exported by [the design-system entry point](src/design-system/index.ts).
