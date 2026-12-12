---
name: reonic-ux-workflow
description: Decided mobile-first UX baseline, Golden Rule, bottom Toast Stack interaction model, and per-agent UI contracts for the Reonic Site Visit Copilot. Activate whenever designing, implementing, or integrating any sub-agent (roof, electrical, site_geo, voice, photo_sorter), FastAPI endpoint, or frontend component in this repository.
---

# Reonic Site Visit Copilot — Decided UX Workflow Skill

Use this skill to ensure every agent output, API payload, and mobile UI interaction fits seamlessly into our team's **decided 58-frame mobile-first user journey** (`docs/demo_walkthrough_deck.html`).

## Core Mental Model (The Golden Rule)

> **At any point, any interaction can be abandoned for the user to add a photo or fill in information. Anything unresolved, needing review, or autofilled and never seen lives in the bottom Toast Stack. Every single dialog except the take-picture screen (`📷`) opens by tapping that Toast Stack (or clicking deeper inside a dialog) and can be compacted (`⌄`) right back into the stack for further work.**

### Guaranteed Interaction Cycle (Zero-Skip)
1. User taps **`📷` Camera FAB** (bottom-right, always reachable) → **Take-Picture Screen** (the *only* direct full-screen modal) → taps **Shutter**.
2. App **immediately returns to the Checklist Home** (never blocks with a full-screen spinner!).
3. A **Loading Toast (`⏳ Analyzing…`)** pushes onto the top of the **bottom Toast Stack** (showing a depth count badge e.g. `2` when other unreviewed toasts are parked underneath).
4. When the agent finishes, affected checklist rows update live with **Yellow ✓ (`ai_estimate`)** and the top toast transitions to its result state:
   - **Normal Ready:** Navy/green (`🏠 Roof photo · 3 filled ▲`, `📍 Address · 3 filled ▲`, `🔢 Meter OCR ▲`)
   - **360° Exterior Helper:** Sky-blue (`🧭 Outside view (1/4 angles) · Build 3D? ▲`)
   - **Quality Failure:** Pulsing amber (`! Blurry image · Tap to retake ▲`)
   - **Critical Alert / Conflict:** Pulsing crimson (`⚠️ Heavily outdated system ▲`, `📂 Bulk: 14 filled · ⚡ 1 Conflict ▲`)
5. User **taps the toast** → it **expands upward** into a focused **Review Sheet** showing *only* the items in that batch (`batch_delta`), sectioned by checklist part.
6. Inside the Review Sheet, the user can:
   - **`✓ Confirm`** → marks items **Green ✓ (`confirmed_by_user`)**, clears toast from stack.
   - **Edit / Pick another chip + `✓ Confirm Edit`** → marks **Green ✓ Edited (`corrected_by_user`)**, clears toast.
   - **`✕` (Keep as AI)** → clears toast from stack while keeping items **Yellow ✓ (`ai_estimate`)** (*never* silently marks human-confirmed!).
   - **`⌄ Compact`** (or tap `📷` anytime) → shrinks dialog right back into the **bottom Toast Stack** with remaining unreviewed count intact.

## Which Reference File to Read Next

Read the reference matching your task before editing code:

1. **Building frontend flows, Toast Stack state, or Finish Gate logic?**
   → Read [`references/golden_rule_and_toast_stack.md`](references/golden_rule_and_toast_stack.md)
2. **Building or updating a Python sub-agent (`roof`, `electrical`, `site_geo`, `voice`, `photo_sorter`, `eval`)?**
   → Read [`references/agent_ux_expectations.md`](references/agent_ux_expectations.md)
3. **Building FastAPI endpoints, `batch_delta`, or wiring `copilot/guided/api.py`?**
   → Read [`references/ui_and_api_contract.md`](references/ui_and_api_contract.md)
4. **Need the visual frame-by-frame mockup?**
   → Open [`docs/demo_walkthrough_deck.html`](../../../docs/demo_walkthrough_deck.html) in a browser (58 atomic mobile frames).

## Quick Verification Checklist (Before Pushing Any PR/Commit)

- [ ] Does my agent return `ItemResult`s keyed by dynamic checklist item IDs (looked up by title via `ctx.checklist_items`, never hardcoded to a single block when titles repeat)?
- [ ] Does every `filled` answer have grounded `Evidence` (photo file / region+box, transcript segment+quote, or geo source)?
- [ ] Are low-confidence guesses (`< 0.70`) left empty as `needs_human` with candidate options in `note` (via `copilot/review.py`)?
- [ ] Do critical/blocker alerts populate `Flag.code`, `Flag.explanation` (for the `?` button), and `Flag.append_note` (for 1-tap `+ Add to notes`)?
- [ ] Do `pytest` and `python eval/run_cases.py` pass offline with zero API keys?
