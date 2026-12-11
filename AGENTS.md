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

## 3. Hard Repo Invariants

- **Shared contract:** Do NOT rename fields in `copilot/schema.py` without team agreement.
- **Tracing:** Always import `openai` and `observe` from `copilot.tracing` (never directly) so Aditya's Langfuse tracing works automatically.
- **Public repo privacy:** NEVER commit Reonic `.jpg`/`.jpeg` photos, raw transcripts, or `.env` secrets. Use `scripts/setup_data.py` locally and commit only code + hand-labelled golden JSONs (`data/images/*_golden.json`).
- **Offline tests before push:** Run `pytest` and `python eval/run_cases.py` offline (`ELECTRICAL_OFFLINE=1 ROOF_OFFLINE=1 SORTER_OFFLINE=1`) before pushing to `main`.
