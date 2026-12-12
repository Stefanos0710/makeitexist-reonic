# Site Visit Copilot — Team Agent Instructions & Decided UX Baseline

> **Read this before writing any agent, API, or UI code.** This repository follows one unified, decided mobile-first UX architecture so all 5 sub-agents (`roof`, `electrical`, `site_geo`, `voice`, `photo_sorter`) plug cleanly into one coherent app.

---

## 1. The Golden UX Rule (Non-Negotiable)

> **At any point, any interaction can be abandoned for the user to add a photo or fill in information. Anything unresolved, needing review, or autofilled and never seen lives in the bottom Toast Stack. Every single dialog except the "take-picture screen" (`📷`) opens by tapping that Toast Stack (or clicking deeper inside a dialog) and can be compacted (`⌄`) right back into the stack for further work.**

### Practical Consequences for Every Teammate's Agent
1. **Never assume a blocking modal flow:** When a user snaps a photo, pins an address, or uploads 20 files, the app returns immediately to the Home Checklist while your agent runs in the background. Your output lands as a card in the **bottom Toast Stack** via `batch_delta`.
2. **Flag, never invent (`CONFIDENCE_GATE = 0.70`):** Only pre-select AI answers at `confidence >= 0.70` (enforced by `copilot/review.py`). Below `0.70`, leave `value=None`, set `status="needs_human"`, and put top candidates in `note`.
3. **Never auto-resolve cross-source conflicts:** Return your agent's own evidence cleanly. `copilot/crosscheck.py` flags disagreements as `status="conflict"` with `value=None` so the human resolves them inside the Toast Review Sheet.
4. **Rich UI hooks come straight from `copilot/schema.py`:**
   - **Blurry / unreadable photos:** Emit `Flag(level="high", code="retake_photo", text=..., evidence=[...])` + set affected items to `status="needs_human"`.
   - **Critical compatibility / safety callouts** (e.g., outdated cabinet, asbestos roof): Emit `Flag(level="high", code=..., text=<short callout headline>, explanation=<details for "?" button>, append_note=NoteSuggestion(item_id=..., text=...))`.
   - **Visual localization:** Populate `Evidence.region` and `Evidence.box` (`[x_min, y_min, x_max, y_max]` in 0–1 fractions) whenever your vision model can point to the defect/label so `copilot/annotate.py` draws bounding boxes.
5. **Yellow vs. Green approval semantics:**
   - `review_state="ai_estimate"` → **Yellow ✓** (preliminary AI autofill; **allowed** when clicking **Finish Project**).
   - `review_state="confirmed_by_user"` / `"corrected_by_user"` → **Green ✓** (human-verified; preserves `acknowledged_evidence_refs` so re-runs never overwrite OCR edits, while *genuinely new* contradicting evidence re-opens a conflict).
   - Clicking `✕` ("Keep AI") dismisses a toast while keeping items **Yellow ✓** (never silently upgrades to human-confirmed!).
   - Clicking `⌄ Compact` folds a dialog right back into the bottom Toast Stack with its remaining unreviewed count intact.

---

## 2. Canonical References & Skill

Load the team UX skill whenever implementing or modifying an agent, API endpoint, or UI component:

- **UX workflow skill:** [`.agents/skills/reonic-ux-workflow/SKILL.md`](.agents/skills/reonic-ux-workflow/SKILL.md)
  - [`references/golden_rule_and_toast_stack.md`](.agents/skills/reonic-ux-workflow/references/golden_rule_and_toast_stack.md) — Toast Stack lifecycle, compact/expand symmetry, Finish Gate rules
  - [`references/agent_ux_expectations.md`](.agents/skills/reonic-ux-workflow/references/agent_ux_expectations.md) — Exact per-agent expectations for **Benno (`roof`)**, **Donghyun (`electrical`/`photo_sorter`)**, **Stefano (`site_geo`)**, **Harismitha (`voice`/3D)**, **Aditya (`eval`/`tracing`)**
  - [`references/ui_and_api_contract.md`](.agents/skills/reonic-ux-workflow/references/ui_and_api_contract.md) — FastAPI endpoints, `batch_delta`, and `guided` capture integration
- **UI Design System skill & component kit:** [`.agents/skills/reonic-design-system/SKILL.md`](.agents/skills/reonic-design-system/SKILL.md) & [`frontend/DESIGN_SYSTEM.md`](frontend/DESIGN_SYSTEM.md) — Exact Reonic Navy/Royal/Gold/White tokens, Phosphor Bold heavy-stroke icon rules, and reusable React primitives (`Button`, `CameraFab`, `SectionCard`, `ChecklistRow`, `OptionTile`, `CalloutBanner`, `ToastDock`, `ReviewSheet`)
- **End-to-end demo spec:** [`docs/DEMO_WORKFLOW_SPEC.md`](docs/DEMO_WORKFLOW_SPEC.md)
- **58-frame interactive mobile storyboard (open in any browser):** [`docs/demo_walkthrough_deck.html`](docs/demo_walkthrough_deck.html)

---

## 3. Hard UI & Design System Invariants (ZERO-TOLERANCE FOR ALL UI AGENTS)

> **READ THIS BEFORE TOUCHING ANY FILE IN `frontend/`.** Violations of these rules break the unified app and will be reverted.

1. **NEVER Create Meaningless / Generic Toast Notifications:**
   - `ToastDock` is **NOT** a notification bar for `"Saved!"`, `"File uploaded!"`, `"Processing complete!"`, or generic status popups.
   - A toast in `ToastDock` is **ONLY** an actionable, unresolved review task in the expandable step-by-step queue (`affectedItemIds`, `isBlurryRetake`, `is360Prompt`, or a real `callout` flag).
   - **Mandatory Live Two-Way Sync:** Every toast MUST derive its remaining items from live `visit.items`. If the user confirms/edits/resolves an item in the Root Checklist, the toast count MUST shrink immediately and **auto-disappear** when 0 items remain.
   - **Mandatory Superseding:** When a newer source contradicts or updates an item (e.g. a transcript contradicts an earlier photo), the new unified **Conflict** toast MUST strip that `item_id` from older toasts and **delete** any older `"Needs verification"` toast that now has 0 items left. Never leave stale duplicate toasts in the stack.
2. **NEVER Invent Convoluted Random Fields or Cluttered Paragraphs:**
   - Every checklist item MUST map to a real Reonic checklist field inside one of the 5 sections (`building`, `site_geo`, `roof`, `electrical`, `voice_heating`). Do NOT dump debug fields, raw JSON blobs, or random extra checkboxes onto the screen.
   - **Scan-in-1-Second Rule:** Dialogs, conflicts, and callouts MUST be immediately clear **without reading paragraphs**:
     - Every field uses `<ChecklistRow>`'s **2-part anatomy**: explicit Field Header on top + **directly tappable typed input box** below (`inputKind="date"` with calendar icon + presets, `inputKind="select"` with pill options, `inputKind="text"` with inline edit). Never hide editing behind a tiny separate icon only.
     - Conflicts MUST use the visual side-by-side **`VS` cards** (`[🎤 Transcript] VS [📷 Photo AI]`), never text paragraphs.
     - Callouts MUST use `<CalloutBanner>` with 2–3 short `tags` chips + expandable `?` button for technical details.
3. **NEVER Breach the Design System (`frontend/src/design-system`):**
   - **Colors:** Use ONLY `REONIC_COLORS` (`#071B71` Navy, `#13288A` Royal Blue, `#FFC043` Solar Gold, `#FFFFFF` White, `#F2F5FC` Light Canvas, `#16A34A` Confirmed Green, `#DC2626` Alert Red). Never invent random purples, teals, or custom gradients.
   - **Icons:** Use ONLY `@phosphor-icons/react` with `weight="bold"`. Never mix thin-stroke icon sets or unstyled raw SVGs.
   - **Components:** ALWAYS import `Button`, `CameraFab`, `IconBadge`, `StatusBadge`, `ConfidenceChip`, `SectionCard`, `CalloutBanner`, `OptionTile`, `ChecklistRow`, `ToastDock`, `ReviewSheet` from `frontend/src/design-system`. Never style raw `<button>` or custom modals by hand.
   - **Golden Rule Reference Implementation:** Follow `frontend/src/screens/ChecklistHomeScreen.tsx` (specifically `handleCaptureRealRoof` + `supersedeAndResolveJob` + `syncedToastStack`) as the exact template when integrating your agent (`electrical`, `site_geo`, `voice`).

---

## 4. Hard Repo Invariants

- **Shared contract:** Do NOT rename fields in `copilot/schema.py` without team agreement.
- **Tracing:** Always import `openai` and `observe` from `copilot.tracing` (never directly) so Aditya's Langfuse tracing works automatically.
- **Public repo privacy:** NEVER commit Reonic `.jpg`/`.jpeg` photos, raw transcripts, or `.env` secrets. Use `scripts/setup_data.py` locally and commit only code + hand-labelled golden JSONs (`data/images/*_golden.json`).
- **Offline tests before push:** Run `pytest` and `python eval/run_cases.py` offline (`ELECTRICAL_OFFLINE=1 ROOF_OFFLINE=1 SORTER_OFFLINE=1`) before pushing to `main`.
