# Golden Rule, Bottom Toast Stack & State Machine Reference

This document specifies the exact UX state machine and Toast Stack behavior implemented in the 58-frame storyboard (`docs/demo_walkthrough_deck.html`) and backed by `copilot/schema.py` + `copilot/review.py`.

---

## 1. The Bottom Toast Stack Data Model

The Toast Stack sits anchored at the bottom-left/center of the mobile viewport, beside the persistent bottom-right **`📷` Camera FAB** (and **`📂` Batch Upload** button).

```ts
type ToastKind =
  | "loading"       // ⏳ Spinner while async agent/ingest runs
  | "review"        // Normal AI autofill ready for verification (Navy/Green)
  | "guide_360"     // Sky-blue exterior house multi-angle 360° helper (1/4 -> 4/4)
  | "retake"        // Pulsing Amber (! Blurry / glare / finger / wrong subject)
  | "alert"         // Pulsing Crimson (Outdated cabinet / Asbestos hazard)
  | "conflict";     // Pulsing Crimson (Photo vs. Transcript disagreement)

interface ToastCard {
  id: string;                      // matches batch_delta.batch_id
  kind: ToastKind;
  title: string;                   // concise 1-line headline
  subtitle: string;                // e.g. "3 fields filled · Tap to open"
  affected_item_ids: string[];     // items touched by this batch
  unreviewed_count: number;        // decrements as user confirms/edits rows inside sheet
  flags: Flag[];                   // new flags raised in this batch
  rejected_photos: string[];       // blurry / unusable photos
  conflicts: string[];             // item_ids currently in status="conflict"
  progress_360?: { captured: ("front"|"right"|"back"|"left")[]; total: 4 };
  created_at: number;
}
```

### Stack Behavior Rules
1. **LIFO with Priority Surface:** New toasts push onto the top of the stack. Depth badge (`2`, `3`, …) appears on the top-left corner when `stack.length > 1`, with up to 2 card edges peeking behind.
2. **Never Auto-Interrupt Active Typing/Snapping:** A new toast *never* forcibly steals focus over the camera or an active input — it updates the stack cleanly in the bottom thumb zone.
3. **Expand / Compact Symmetry:**
   - **Tap top toast** → expands upward into its **Review Sheet** (`sheetTop` shows `⌄ Compact` handle).
   - **Tap `⌄ Compact` (or swipe down / tap backdrop / tap `📷`)** → folds the Review Sheet right back into the Toast Stack. Any individual rows already confirmed inside the sheet stay **Green ✓**; `unreviewed_count` updates (e.g. `Address · 3 left` → `Address · 1 left`).
4. **Clearing a Toast from the Stack:**
   - **`✓ Confirm All`** → sets remaining pre-selected items to `confirmed_by_user` (**Green ✓**) and removes the toast.
   - **`✕` (Keep as AI)** → removes the toast while keeping untouched items as `ai_estimate` (**Yellow ✓**).
   - **Retake resolved:** Submitting a sharp retake photo automatically replaces and clears the `! Blurry image` toast for that slot.
   - **Unresolved blockers stay parked:** A toast with an open **Conflict** or unacknowledged **High Flag** cannot be silently swept away as Green — if compacted (`⌄`), it remains visibly badged in the stack until resolved.

---

## 2. Checklist Visual States (Exact Mapping to `copilot/schema.py`)

| UI Visual | `status` | `review_state` | `source_agent` | Blocks Finish? |
|---|---|---|---|---|
| **Grey `○` Empty** | `"missing"` | `null` | `null` | **Yes** if `required=true` |
| **Yellow `✓` AI Autofill** | `"filled"` | `"ai_estimate"` | `"roof"` / `"electrical"` / `"site_geo"` / `"voice"` | **No** (allowed!) |
| **Green `✓` Confirmed** | `"filled"` | `"confirmed_by_user"` | `"user"` | **No** |
| **Green/Blue `✎✓` Edited** | `"filled"` | `"corrected_by_user"` | `"user"` | **No** |
| **Amber `!` Needs Human** | `"needs_human"` | `null` / `"ai_estimate"` | any | **Yes** |
| **Red `⚡` Conflict** | `"conflict"` | `null` | `"crosscheck"` / agent | **Yes** |

### Confidence Gate (`CONFIDENCE_GATE = 0.70`)
- Implemented centrally in `copilot/review.py::confidence_gate`.
- `confidence >= 0.70`: pre-selects value in UI, renders inline confidence pill directly inside the chip (e.g. `93%`), enables 1-tap `✓ Confirm`.
- `confidence < 0.70`: `value` is cleared to `None`, `status="needs_human"`, top-2 candidates highlighted as *"Unsure — please pick"*, 1-tap Confirm disabled until user taps an option.

### Human Confirmation vs. Later Contradicting Evidence
- Every human confirmation/edit stores `acknowledged_evidence_refs` (list of photo filenames & transcript segment refs seen at that time).
- **Re-running on the same evidence** (e.g. re-evaluating an OCR meter photo after user fixed digit `7 → 8`): human override strictly wins and is never clobbered.
- **Brand-new contradicting evidence** (e.g. uploading 20 photos at home where a photo contradicts an earlier confirmed spoken claim): the unseen evidence ref is NOT in `acknowledged_evidence_refs`, so the item **re-opens as `status="conflict"`** and surfaces in the batch toast!

---

## 3. "Finish Project" Gate (`copilot/review.py::finish_readiness`)

When the user taps **Finish** in the top header:
1. **Passes (`ready: true`)** when there are zero:
   - missing `required` fillable items (`Signature` items are excluded — signed on device at handover),
   - `needs_human` items,
   - `conflict` items,
   - unacknowledged `Flag(level="high")` flags.
   - **Yellow `ai_estimate` items are explicitly ALLOWED** — they do NOT block Finish, and are reported transparently in the Engineer Overview (`68% Human ✓ · 32% AI ✓`).
2. **Blocked (`ready: false`)**:
   - Returns `blocking_sections: [{ segment, item_ids, reasons }]`.
   - The mobile overview illuminates **red `!` badges** on every blocking section while leaving Green and Yellow sections clean.
   - Tapping a `!` section jumps directly to the missing/blocking item.
3. **On Success:** A **Green `✓`** locks permanently next to the project name (`Family Weber ✓`) and enables the **Engineer Handoff** view + Reonic JSON export.
