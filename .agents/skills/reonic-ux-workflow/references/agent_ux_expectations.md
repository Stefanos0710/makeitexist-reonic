# Per-Agent UX Contracts & Expectations

Each teammate's coding agent should read **its own section below** so its Python output (`AgentOutput(items, flags)`) triggers the exact mobile UX moments shown in `docs/demo_walkthrough_deck.html`.

All agents implement `@observe(name="<agent>") def run(ctx: VisitContext) -> AgentOutput` using `copilot/schema.py` and `copilot/tracing.py`.

---

## 1. Roof Agent — Benno (`copilot/agents/roof/`) + 3D Angle (Harismitha)
**Storyboard Frames:** 16–31

- **Checklist items owned (matched by title):**
  - `Tile type` (`Radio`): exact values `"Beaver tail" | "Flat tile" | "Pantile" | "Frankfurt pan tile" | "Other"`
  - `Photo of a roof tile` (`Image`): close-up tile photos
  - `Photos of the roof surfaces` (`Image`): `Roof surfaces to cover` / `not to cover`
  - `Roof pitch` (`Freetext`): populated from 360° 3D reconstruction (`e.g. "28°"`)
  - `Is there a solar thermal system?` (`Radio`) + `Photos of the solar thermal system` (`Image`)
  - `Existing PV system (incl. balcony solar)` (`Radio`)
  - `More information about the building` (`Freetext`): synthesized mossiness, condition, defects, asbestos warning
- **Hero UI expectations:**
  - **Duolingo SVG Chips** for `Tile type` (5 SVGs w/ edge profiles), `Mossiness` (`Clean | Light moss | Heavy moss`), `Roof condition` (`Excellent | Good | Mediocre | Poor`) — confidence rendered cleanly inside the chip (`93%`), details hidden under `▸ Details` unless uncertain or flagged.
  - **Asbestos High-Alert Callout:** When corrugated fibre-cement (`Wellasbest`) is detected, emit:
    - `Tile type = "Other"`, `Roof condition = "Poor"`
    - `Flag(level="high", code="asbestos_roof", text="Possible asbestos roof detected", explanation="Weathered corrugated fibre-cement sheets (Wellasbest)...", append_note=NoteSuggestion(item_id=<building_notes_id>, text=...))`
  - **360° Exterior Capture Helper (Frames 23–31):** When `photo_sorter` / `roof` recognizes a wide outside house photo (`whole_roof` / exterior facade), return facade coverage metadata so the UI shows the sky-blue toast `🧭 Outside view (1/4 angles) · Build 3D?` and guides Front → Right → Back → Left capture. Once 4/4 sides exist, compute 3D `Roof pitch`, populate `Scaffolding area` (all 4 sides), and tick `"Important areas photographed from different angles"` in `Photo quality check`.

---

## 2. Electrical Agent & Photo Sorter — Donghyun (`copilot/agents/electrical/`, `copilot/agents/photo_sorter/`)
**Storyboard Frames:** 32–48 (already aligned in `f86111a`!)

- **Checklist items owned:**
  - `Meter cabinet replacement` (`Radio`), `Meter change needed?` (`Radio`), `Meters need merging?` (`Radio`)
  - `Meter number` (`Freetext` — OCR!), `Meter cabinet number` (`Freetext`), `Meter location` (`Freetext`)
  - `Photos of the meter cabinet`, `Photo of meter 1.8.0`, `Photo of meter 2.8.0`, `Photo of the service connection box`, `Photo quality check`
- **Hero UI expectations:**
  - **Beat 4 — Blurry / Glare Photo (`retake_photo`):** Emit `Flag(level="high", code="retake_photo", text="Too much glare/blur to read meter number — please retake.", evidence=[Evidence(type="photo", file=..., region="glare", box=[...])])` and set `Meter number` to `status="needs_human"` (never guess digits!). Triggers the pulsing Amber `! Blurry image` toast → 1-tap `📷 Retake Photo`.
  - **Beat 4b — Sharp Retake OCR:** Return readable `Meter number` string in `ItemResult.value` (`confidence >= 0.70`, `review_state="ai_estimate"`) so the mobile OCR dialog opens an editable text field where the consultant fixes 1 digit (`7 → 8`) and taps `✓ Confirm Edit`.
  - **Beat 5 — Outdated Cabinet Callout (`outdated_cabinet`):** Emit ONE high flag:
    - `code="outdated_cabinet"`
    - `text="Energy system appears to be heavily outdated and incompatible"`
    - `explanation` = concise rule reasons (wooden board, ceramic screw-in fuses, no RCD, no free slot) rendered when user taps **`?`**
    - `append_note=NoteSuggestion(item_id=<notes_item_id>, text=...)` rendered as the 1-tap **`+ Add to further notes`** button!
  - **Bounding Boxes:** Keep attaching `Evidence.region` + `Evidence.box` so `copilot/annotate.py` highlights exact defects in the review sheet and Engineer Overview.

---

## 3. Site Geo / Google Maps Agent — Stefano (`copilot/agents/site_geo/`)
**Storyboard Frames:** 8–15

- **Trigger:** `ctx.address` set in Project Settings (or `POST /api/projects/{id}/ingest` with `address`).
- **Checklist items & enrichments owned:**
  - `How far is the heat pump's location from neighbouring buildings?` (`Radio`: `"Detached (> 50 m)" | "20-50 m" | "10-20 m" | "5-10 m" | "< 5 m"`)
  - `Property type` (`Radio` fallback if not manually tapped)
  - `Roof pitch` / `Usable roof area` / `Orientation` / `Solar irradiation` / **Regional Subsidies** (e.g. Munich FES + KfW 458) → mapped into `More information about the building` or dedicated geo metadata payload for the UI.
- **Hero UI expectations:**
  - Runs asynchronously so the mobile UI shows `⏳ Analyzing address details…` in Toast #1 and streams preliminary **Yellow ✓** checkmarks across checklist sections as results arrive.
  - Every `ItemResult` carries `Evidence(type="geo", quote="Google Solar API / Maps: 14.2m to nearest building, 68m² S roof", source_agent="site_geo")`.
  - If roof area from Maps disagrees sharply with photo/3D estimates later, emit a `Flag(level="medium", code="roof_area_mismatch", ...)` for planner awareness.

---

## 4. Voice & Transcript Agent — Harismitha (`copilot/agents/voice/`)
**Storyboard Frames:** 49–53 (plus consultant mic voice notes!)

- **Trigger:** `ctx.transcript` (Reonic `{meetingName, segments: [{timeSeconds, speaker, text}]}`) and/or `ctx.voice_notes` (short consultant memos like `"Note to myself: this roof is definitely a Frankfurt pan"`).
- **Checklist items owned:**
  - Customer wishes & basics: `Desired system size in kWp`, `Does the customer want smart energy management?`, `When should the project be carried out?`, `Competing offer received?`, `Other customer wishes`
  - Building & HP basics: `Is the building listed (heritage protection)?`, `Ownership`, `How is hot water supplied?`, `Is there a solar thermal system?`, `Existing PV system (incl. balcony solar)`, `What are the dimensions of the narrowest and lowest passage...?`
  - Grid reg: `Customer's date of birth`, `Option for reduced grid fees (§ 14a EnWG)`
  - Roof mentions (e.g. homeowner guessing `"beaver tails"`) → return with `source_agent="voice"` so `crosscheck.py` automatically flags photo-vs-transcript conflicts!
- **Hero UI expectations:**
  - **Every single extracted fact MUST include verbatim evidence:** `Evidence(type="transcript", segment=<int>, quote="<exact quote>", source_agent="voice")` (or `type="voice_note"`).
  - Never invent unmentioned facts; leave unmentioned fields omitted so `crosscheck.py` marks them `missing`.
  - Watch for speaker corrections within the same transcript (e.g. homeowner guesses beaver tails, consultant corrects to Frankfurt pan) vs. single-speaker guesses!

---

## 5. Tracing & Evaluation — Aditya (`copilot/tracing.py`, `eval/`)
**Storyboard Frame:** 58 + Demo Beat 4 ("How you know it works")

- Every agent wraps `run()` in `@observe(name="<agent>")` and imports `openai` from `copilot.tracing`.
- Eval visits in `eval/cases/` should cover:
  - Blurry/glare photo rejection (`case_04_gaps_and_bad_photos`)
  - Outdated cabinet + asbestos roof (`case_02_old_house_electrical`)
  - Damaged roof + solar thermal + bad photo (`case_08_roof_tiles_and_damage`)
  - End-to-end bulk visit with a real **Photo vs. Transcript Conflict** (e.g. hot water tank photo vs. under-sink heater quote, or Frankfurt pan photo vs. beaver tail quote) so Beat 4 of Reonic's judging rubric shows live scorecards + failure modes!
