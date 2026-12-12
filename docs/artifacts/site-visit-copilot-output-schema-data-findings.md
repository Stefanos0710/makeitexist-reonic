# Site Visit Copilot: required output, schema and data findings

2026-12-11 · Stefanos Koufogazos Loukianov

There is no fixed output format: CONTEXT.md calls its JSON "suggested, not mandatory". What is fixed is the content (value, status, evidence, confidence per item, plus a flags list) and the shape of Reonic's checklist, which the output must be writable back into. The schema below meets both and stays compatible with our shared agent contract.

## Key findings

- **Check the deadline today.** The deck (slide 11) says submission is **Saturday 12 Dec, 23:59** ("Your demo video"), with the winner picked Sunday. CONTEXT.md and the one-pager say Sunday 13 Dec. Ask the organisers which one counts.
- **Status needs a fifth value.** CONTEXT lists filled, missing, conflict, needs human. Reonic's types also let every task be marked "not applicable", and conditional items get hidden. Add `not_applicable`.
- **Values must be written as part ids, not text.** Radio = one part id, Checkbox = a set of part ids, Image = files per slot (part) id. Titles repeat (for example 7 signatures, 2 identical grid-operator blocks), so key everything by UUID.
- **8 facts appear twice.** The PV and heat pump grid-operator blocks both ask date of birth, § 14a module, control box, meter number, meter location, 1.8.0 photo, power of attorney and photo quality. Extract each fact once, then map it to both item ids.
- **Nobody owns the heating and heat pump photo items** in the team plan: heating system and nameplate photos, indoor and outdoor unit locations, wall penetrations, hot water and solar thermal. That is 8 items. Suggest Benno's photo agent takes all photo slotting, not only the roof.
- **The transcripts are full of traps** that are the real test: late corrections ("as soon as possible" becomes "4 to 6 months"; 40° becomes 35° from an invoice), homeowner guesses overruled by measurements (6 m becomes 3.60 m), a forgotten balcony PV kit, a forgotten second meter, third-party offers that are not the customer's, and a video testimonial voice counted as Speaker 4.
- **No photo shows a readable meter number or a boiler nameplate.** The 1.8.0 slot asks for "readable meter number and reading", so it can only ever be partially satisfied from this data.
- **Photos and transcripts are not linked.** Any photo vs transcript conflict in the demo has to come from a test visit we assemble ourselves (pairing suggestions at the end).

## Required output

CONTEXT.md section 6 fixes what each item must carry; the format itself is free. The minimum goals and the demo add three behaviours the output must support.

| Requirement | Source | Mandatory? |
|---|---|---|
| Value per item: option(s), text or assigned photos | CONTEXT §6 | Yes |
| Status per item: filled, missing, conflict, needs human | CONTEXT §6 | Yes |
| Evidence per item: which photo or transcript segment | CONTEXT §6, goal 2 | Yes |
| Confidence per item | CONTEXT §6 | Recommended |
| Short flags list for the planner ("meter cabinet likely needs replacement", "possible asbestos roof") | CONTEXT §6, goal 3 | Yes |
| Photos sorted into the right image slots | goal 1, deck | Yes |
| Signatures left empty | one-pager, deck, CONTEXT §5 | Yes |
| User corrects a field or adds a photo, checklist updates | goal 4, demo step 3 | Yes |
| Photo quality check (blur, reflections, fingers) | stretch; the checklist has an item for it | Stretch |
| Works for other checklists built from the same blocks | stretch | Stretch |

### What the checklist format forces

These come from `checklist.types.ts` and the example checklist (type `h360Offer`, 4 blocks, 76 items). They decide how values must be written.

| Item type | Count | How to write the value | Rule from the types |
|---|---|---|---|
| Radio | 20 | One part id | One option selected, or the item marked not applicable. All 20 are single choice, even where reality is mixed (two tile types on one roof). |
| Checkbox | 3 | List of checked part ids | Every checkbox is its own task, ticked independently. |
| Image | 16 items, 18 slots | Files per slot (part) id | Every slot is its own task. Max 10 files per slot here; slots allow `Image` or `Both` (image + PDF). One photo may go into several slots. |
| Freetext | 16 | Short Markdown text | All are multi-line. 3 are required: meter cabinet number, hot water info, narrowest passage. |
| Signature | 7 | Always empty | "Never derived from collected data." 6 by the consultant, 1 by the customer (indoor feasibility). |
| Title, Description | 12 + 2 | Nothing | Display only; leave out of the output. |

- **Conditional items.** The example uses no `conditionalAction`, but the type allows show or hide by whether a Radio or Checkbox part is filled. A hidden item is not filled out. The pipeline must evaluate conditions after filling Radios and Checkboxes, and mark hidden items `not_applicable`.
- **Logical dependencies without conditions.** Solar thermal photos only make sense if solar thermal = Yes; existing PV details only if existing PV = Yes; merged meter numbers only if merging = Yes; 2.8.0 photo only if something is fed in. The template does not encode these, so we decide them.
- **Option text differs from CONTEXT.md.** CONTEXT says "hollow pan tile"; the checklist says "Pantile". Always take labels from the checklist.
- **One unclear required field.** "Meter cabinet number" (`adf45a2f`) is required, but it is not clear whether it differs from the meter number. Ask a Reonic expert on site.

## Proposed output schema

One `VisitResult` JSON per visit, with one `ItemAnswer` per fillable item keyed by item UUID. Each `ItemAnswer` is our shared contract `{ item_id, value, status, confidence, evidence:[{type, ref}], note }` with a typed value and optional per-part answers. Files are in the project folder: visit-result.types.ts, visit-result.schema.json and example.visit-T1.json. The example covers all 62 fillable items for transcript 1 and validates against the schema.

### Changes to the shared contract

| Field | Today | Change | Why |
|---|---|---|---|
| `item_id` | free | Checklist item UUID only | Titles repeat; conditions and write-back use ids |
| `value` | any | Typed: `{kind:"radio",partId,text}`, `{kind:"checkbox",checkedPartIds}`, `{kind:"freetext",text}`, `{kind:"image",slots:{partId:[files]}}`, or `null` | Reonic stores part ids, not labels |
| `status` | 4 values | Add `not_applicable` | Reonic tasks can be marked not applicable; hidden items |
| `parts` | none | Optional per-part answer for Image slots and Checkbox parts | Each slot and checkbox is its own task |
| `evidence.type` | photo, transcript, maps | Add `voice_note`, `user`, `derived` | Corrections and rule-engine results need a source |
| `evidence.ref` | free | Fixed formats: photo = file name; transcript = `transcript-1#153` (0-based segment index); maps = `solar_api:field`; derived = `rule:id` | Clickable evidence in the UI |
| `evidence` extras | none | Optional `quote`, `timeSeconds`, `speaker`, `speakerRole`, `bbox`, `supports:false` | Show both sides of a conflict; highlight a photo region |
| `reason` | none | Optional code: `not_mentioned`, `sources_disagree`, `no_matching_option`, `bad_photo_quality`, `signature_required`, … | UI filters and eval counts |
| `note` | optional | Required when status is not `filled` | "Flag, don't invent" needs a sentence for the planner |
| `agent`, `locked` | none | Which sub-agent won; `locked` after a user correction | Langfuse tracing; re-runs must not overwrite users |

Sub-agents keep emitting claims in this shape; the orchestrator picks one claim per item, sets `conflict` when claims disagree, and writes the final `ItemAnswer`.

### Top level

```
type VisitResult = {
  schemaVersion: "1.0";
  visitId: string;
  checklistType: ChecklistParentType;   // "h360Offer"
  revision: number;                     // +1 per correction or new input
  generatedAt: string;
  inputs: { photos: {file}[]; transcripts: {id, segmentCount}[]; voiceNotes?; address? };
  items: Record<itemId, ItemAnswer>;    // fillable items only, no Title/Description
  flags: Flag[];                        // { id, level: high|medium|low, category: missing|conflict|risk|quality|overlooked, text, itemIds, evidence, action? }
  photos: PhotoAnalysis[];              // every photo, incl. unused: category, slots, quality issues, OCR facts
  corrections: Correction[];            // { itemId, partId?, before, after, addedPhotos?, at }
};
```

### Worked example (from the T1 example file)

A conflict on an image slot: the 1.8.0 photo shows a different reading than the consultant read aloud.

```
"2541a74d-…": {
  "item_id": "2541a74d-…", "item_type": "Image",
  "value": { "kind": "image", "slots": { "99f5a523-…": ["Gemini_Generated_Image_r6syotr6syotr6sy.jpeg"] } },
  "status": "conflict", "confidence": 0.4,
  "evidence": [
    { "type": "photo", "ref": "Gemini_Generated_Image_r6syotr6syotr6sy.jpeg", "quote": "1.8.0 = 48312.7 kWh, no meter number visible" },
    { "type": "transcript", "ref": "transcript-1#153", "timeSeconds": 762.81, "speaker": "Speaker 1", "speakerRole": "consultant",
      "quote": "Display says one point eight point zero, thirty-seven thousand nine hundred six. …", "supports": false }
  ],
  "note": "Photo shows 48,312.7 kWh but the consultant read 37,906: probably a photo of another meter. Meter number not visible.",
  "agent": "electrical"
}
```

A checkbox with both parts ticked, and a signature:

```
"b4da743f-…": { "item_type": "Checkbox", "value": { "kind": "checkbox", "checkedPartIds": ["9bf40ee2-…", "827fc899-…"] },
  "status": "filled", "confidence": 0.9, "evidence": [ {"type":"transcript","ref":"transcript-1#114"}, {"type":"transcript","ref":"transcript-1#116"}, … ] },
"e0d8bd3b-…": { "item_type": "Signature", "value": null, "status": "needs_human", "confidence": null,
  "evidence": [], "reason": "signature_required", "note": "Signed by the consultant." }
```

### Rules the orchestrator applies

1. Extract facts once (canonical keys such as `meter.number`), then map them to every item id that asks for them. This fills the duplicated grid-operator items and makes "any checklist" a mapping problem.
1. Fill Radios and Checkboxes, evaluate `conditionalAction`, then mark hidden or dependent items `not_applicable`.
1. Later and more precise statements win over earlier guesses (measured beats estimated, document beats memory). Keep the overruled source as evidence with `supports: false`.
1. A photo beats a spoken guess, but disagreement between two credible sources stays `conflict` with a note; never silently pick.
1. Signatures are always `null` / `needs_human`. Documents the customer must supply (power of attorney) are `needs_human` with `document_required`.
1. A correction sets `locked: true` and adds a `Correction`; the re-run recomputes flags and dependent items but never overwrites a locked item.

## Item ownership

The 62 fillable items split into 15 voice, 14 electrical, 5 roof/photo, 8 heating photo items nobody owns yet, 4 joint (voice or electrical with maps), 1 maps (roof pitch), 4 orchestrator summaries, 2 photo-quality checks and 9 human-only (7 signatures, 2 powers of attorney). Maps is the best cross-check for listed status, neighbour distance, property type, existing PV and usable roof area. # is the position in the template (1 to 76, counting titles); Id is the first 8 characters of the UUID.

| # | Item | Id | Type | Primary source | Cross-check | Owner | Note |
|---|---|---|---|---|---|---|---|
| 2 | PV: Desired system size in kWp | `6c27d96c` | Radio | Transcript | Maps (usable roof area caps size) | Voice |  |
| 3 | PV: Does the customer want smart energy management? | `b5e75f13` | Radio | Transcript |  | Voice | Energy manager is not the dynamic tariff |
| 4 | PV: When should the project be carried out? | `9e6950c6` | Radio | Transcript |  | Voice | Latest statement wins |
| 5 | PV: Competing offer received? | `b9ff8b42` | Radio | Transcript |  | Voice | Only offers the customer holds |
| 6 | PV: Other customer wishes | `3a610b58` | Freetext | Transcript |  | Voice + orchestrator summary |  |
| 8 | PV: Is the building listed (heritage protection)? | `e38f2040` | Radio | Transcript | Maps/registry (monument list); photo hint (half-timbered) | Voice + Maps | Rarely said aloud |
| 9 | PV: Ownership | `f2e029d6` | Radio | Transcript |  | Voice | Usually implicit: needs_human if not said |
| 11 | PV: Can scaffolding be put up? | `bd6aa2b7` | Radio | Photo + transcript | Maps (gaps to neighbours) | Roof/photo |  |
| 12 | PV: Scaffolding area | `b3d365c5` | Image | Photo |  | Roof/photo |  |
| 13 | PV: More information about the building | `c492d8da` | Freetext | Derived | Transcript facts (year, floors, insulation) | Orchestrator |  |
| 14 | PV: Consultant's signature | `e0d8bd3b` | Signature | Human |  | Human | Consultant signs; leave empty |
| 16 | PV: Photos of the roof surfaces | `1aa2942f` | Image | Photo | Maps (which faces, orientation); transcript (faces left out) | Roof/photo | Cover vs not-cover is a planning call |
| 17 | PV: Roof pitch | `faf31360` | Freetext | Maps + transcript | Photo (weak) | Maps | Solar API pitch vs drone/invoice |
| 18 | PV: Tile type | `d9a11fbf` | Radio | Photo | Transcript | Roof/photo | Single choice; mixed roofs exist |
| 19 | PV: Photo of a roof tile | `8386b490` | Image | Photo |  | Roof/photo |  |
| 20 | PV: Consultant's signature | `b14c6c6c` | Signature | Human |  | Human | Consultant signs; leave empty |
| 21 | PV: Photos of the meter cabinet | `9b1143a1` | Image | Photo |  | Electrical |  |
| 22 | PV: Meter cabinet replacement | `9e18fc3f` | Radio | Derived from photo | Transcript | Electrical | Rule engine: screw fuses, wood board, no space |
| 23 | PV: Meter cabinet number | `adf45a2f` | Freetext | Transcript / photo label |  | Electrical | Meaning unclear: ask Reonic |
| 24 | PV: Consultant's signature | `68c09b71` | Signature | Human |  | Human | Consultant signs; leave empty |
| 25 | HP: How is hot water supplied? | `b4da743f` | Checkbox | Photo + transcript |  | Heating (unowned) | Classic conflict item |
| 26 | HP: Is there a solar thermal system? | `1de0a7b5` | Radio | Photo + transcript | Maps (roof imagery) | Heating (unowned) |  |
| 27 | HP: Photos of the solar thermal system | `4a8e978c` | Image | Photo |  | Heating (unowned) | N/A if no solar thermal |
| 28 | HP: More information about the hot water | `aeea755f` | Freetext | Derived | Transcript (tank size, heaters) | Orchestrator | Required |
| 29 | HP: Signature | `b410e00a` | Signature | Human |  | Human | Consultant signs; leave empty |
| 31 | HP: Photos of the current heating system | `1c1070c9` | Image | Photo | Transcript (model, year, kW) | Heating (unowned) | No nameplate photos in data |
| 33 | HP: Dimensions of the narrowest and lowest passage to the indoor unit room | `4de79312` | Freetext | Transcript |  | Voice | Measurements are only spoken; required |
| 34 | HP: Location of the new heat pump's indoor unit | `7715652d` | Image | Photo | Transcript | Heating (unowned) |  |
| 35 | HP: Wall penetration, inside | `409f7ad8` | Image | Photo | Transcript | Heating (unowned) |  |
| 36 | HP: Anything else noticeable | `f2efc498` | Freetext | Derived | Transcript | Orchestrator |  |
| 37 | HP: Signature | `44085697` | Signature | Human |  | Human | Customer signs; leave empty |
| 38 | HP: Signature | `11344ad3` | Signature | Human |  | Human | Consultant signs; leave empty |
| 39 | HP: Heat pump location outdoors | `aaa8f15f` | Image | Photo | Transcript | Heating (unowned) |  |
| 40 | HP: Wall penetration, outside | `5dd345d5` | Image | Photo | Transcript | Heating (unowned) |  |
| 41 | HP: How far is the heat pump's location from neighbouring buildings? | `a2aa5384` | Radio | Transcript (measured) | Maps (footprint distances); photo (weak) | Voice + Maps | Bucket the number |
| 42 | HP: More information about the outdoor area | `ba7ef50f` | Freetext | Derived | Transcript | Orchestrator |  |
| 43 | HP: Consultant's signature | `a49dbd1c` | Signature | Human |  | Human | Consultant signs; leave empty |
| 45 | Grid PV: Customer's date of birth | `04111cdb` | Freetext | Transcript |  | Voice | Contract holder, not the speaker; PII |
| 46 | Grid PV: Option for reduced grid fees (§ 14a EnWG) | `5b22bc4f` | Radio | Transcript |  | Voice |  |
| 47 | Grid PV: Connection to the control box | `f44ea8c2` | Radio | Transcript |  | Voice | Often deferred to electrician |
| 48 | Grid PV: Existing PV system (incl. balcony solar) | `0c08e347` | Radio | Transcript + photo | Maps (Solar API panel detection); 2.8.0 reading | Electrical + Maps | Balcony kits get forgotten |
| 49 | Grid PV: Details of the existing system (kWp, inverter type, year installed) | `f730f804` | Freetext | Transcript | Photo | Voice | N/A if no existing PV |
| 51 | Grid PV: Meter number | `02312763` | Freetext | Photo (OCR) + transcript |  | Electrical | Spoken numbers vs OCR |
| 52 | Grid PV: Meter location | `28e68255` | Freetext | Transcript | Photo context | Electrical |  |
| 53 | Grid PV: If meters are merged: both meter numbers | `4e92c68d` | Freetext | Transcript + photo |  | Electrical | N/A unless merging |
| 54 | Grid PV: Property type | `95a7efc3` | Radio | Transcript | Maps (footprint, LoD2); photo | Maps + Voice | No option for terraced house |
| 55 | Grid PV: Meters need merging? | `bbb6898c` | Radio | Transcript + photo (meter count) |  | Electrical |  |
| 56 | Grid PV: Meter change needed? | `c72e7218` | Radio | Derived | Photo (Ferraris meter); transcript | Electrical | Rule: PV or Ferraris means change |
| 59 | Grid PV: Photo of meter 1.8.0 (readable meter number and reading) | `2541a74d` | Image | Photo | Transcript (spoken reading) | Electrical | Needs number AND reading readable |
| 60 | Grid PV: Photo of meter 2.8.0 | `05b94107` | Image | Photo |  | Electrical | N/A without feed-in |
| 61 | Grid PV: Photo of the service connection box | `2dd18f63` | Image | Photo |  | Electrical | Closed box with PV sticker |
| 62 | Grid PV: Photo or file of the power of attorney | `c53e0089` | Image | Customer document |  | Human | Follow-up after the visit |
| 63 | Grid PV: Photo quality check | `148134d0` | Checkbox | Derived from all photos |  | Photo quality step |  |
| 65 | Grid HP: Customer's date of birth | `6e3005da` | Freetext | Transcript |  | Voice | Same fact as PV block |
| 66 | Grid HP: Option for reduced grid fees (§ 14a EnWG) | `493519fa` | Radio | Transcript |  | Voice | Same fact as PV block |
| 67 | Grid HP: Connection to the control box | `562091a5` | Radio | Transcript |  | Voice | Same fact as PV block |
| 69 | Grid HP: Meter number | `8d990f28` | Freetext | Photo (OCR) + transcript |  | Electrical | Same fact as PV block |
| 70 | Grid HP: Meter location | `56a5c6e3` | Freetext | Transcript | Photo context | Electrical | Same fact as PV block |
| 71 | Grid HP: Apply for a meter? | `3f99f655` | Radio | Transcript |  | Voice | Yes only with § 14a Module 2 |
| 74 | Grid HP: Photo of meter 1.8.0 (readable meter number and reading) | `8725cdfd` | Image | Photo | Transcript | Electrical | Same photo as PV block |
| 75 | Grid HP: Photo or file of the power of attorney | `ddae4772` | Image | Customer document |  | Human | Same as PV block |
| 76 | Grid HP: Photo quality check | `025b3032` | Checkbox | Derived from all photos |  | Photo quality step | Same as PV block |

## Expected answers per transcript

This is a test key for the voice and orchestrator steps, read by hand from the three transcripts (numbers in brackets are 0-based segment indexes). It covers only what the conversation says; photo slots are not included because no photos belong to these visits. Bold marks a trap where a naive extractor gets it wrong.

| Item | T1: Becker, gas, heat pump + PV | T2: Fischer, oil, PV + battery + heat pump | T3: Hoffmann, oil, heat pump only |
|---|---|---|---|
| Speakers | 1 consultant, 2 Mr. Becker (Peter), 3 wife (joins at 1395 s) | 1 consultant Tom Berger, 2 Rolf Fischer, 3 Mrs. Fischer, **4 = customer in a reference video (167 to 179), not a participant** | 1 consultant, 2 Mr. Hoffmann |
| Desired system size | 10-15 kWp (10.8 kWp planned; "ten, eleven is plenty" 225) | As much as possible (wife: "whole roof" 77, 270; 18 kWp planned 267) | **No PV now** ("maybe next year, maybe not at all" 57): needs_human |
| Smart energy management | Yes to energy manager (237); **no to dynamic tariff** (38, 41) | Yes ("one system, one app" 276) | Not discussed: missing |
| Timeline | **In 4-6 months** (294); earlier "as soon as possible" (12) | **In 2-3 months** (315); earlier "as soon as possible" (312) | Undecided; end of August offered (11, 276): needs_human |
| Competing offer received | **No / unclear**: brother's offer (268) is not theirs; "getting more offers" (290) | Not mentioned: missing | **Unclear**: a neighbour friend has an offer (246) |
| Listed building | Not mentioned: missing | No (17) | Not mentioned: missing |
| Ownership | Owner and primary residence, inferred (81, 145) | Owner and primary residence, inferred (38) | Owner and primary residence, inferred (212) |
| Scaffolding possible | Yes: hedge side 1.50 m, terrace (189, 192) | Yes: pavement 2 m front, paving garden side (93, 95) | Yes: front garden and patio, used for the roof job (191) |
| Roof pitch | **28°** by drone (210); earlier ~25° (208) | ~40° main roof, dormers flatter (62) | **35°** from roofer's invoice (285); earlier ~40° (187) |
| Tile type | **Frankfurt pan tile**; homeowner said beaver tail (211, 212) | Frankfurt pan tile on main roof, **beaver tail on dormers** (64): single choice, note the mix | Pantile, red clay (189) |
| Meter cabinet replacement | Yes: old fuses, no room (156) | No: from 2000, free meter space (110, 111) | **Not sure**: original 1980, electrician to check (119) |
| Hot water | Tank 160 l **and** instantaneous heater in attic (114, 116) | Tank: solar tank 300 l + boiler 200 l (154) | Tank 300 l solar **and** instantaneous heater under attic sink (80, 142) |
| Solar thermal | No, inferred (23) | Yes: 9 m², 2 broken, west face, to be removed (13, 71) | Yes: **3 flat collectors** (consultant guessed 4), new last year (32, 183) |
| Heating system | Vaillant gas, 2004, 24 kW (112) | Oil low-temperature, 1997, 35 kW (142, 144) | Viessmann Vitola 200 oil, 2005, 22 kW (77) |
| Narrowest passage | Door 72 × 192 cm; stairs 85; room ceiling 2.02 m, low tank needed (99-105) | Door 76 cm clear (80 with frame) × 185 cm under the vault (169, 170) | Beam 185 cm high; door **71** × 198 cm (homeowner guessed 80) (63, 68) |
| Distance to neighbours | 10-20 m (14 m paced, 180) | **5-10 m** (7.40 m measured, 202; homeowner guessed 10-12) | **< 5 m** (3.60 m measured, 169; homeowner guessed 6) |
| Date of birth | **1966-03-17 of the wife**, the contract holder (314-317) | Not given; form follows (319-321): missing | 1946-02-11 (253) |
| § 14a EnWG | Module 1 (166) | Module 1 (135) | Module 1 (258) |
| Control box connection | Not discussed: missing | Electrician decides on site (136): needs_human | EEBUS (digital) (259) |
| Existing PV | No; **17 and 83 kWp systems are at his company** (229-231) | **Yes: son's balcony kit**, 2 × 400 W, 800 W micro-inverter, 2024; wife first said no (82-90) | No (57) |
| Meter number | 1ESY1161204937 (151) | 1ESY1161842907 (118) | 1ITR0057214869 (126) |
| Meter location | Hallway, under the basement stairs (136) | Basement, middle, next to the boiler room (106, 107) | Hall by the stairs, cellar (113, 254) |
| Readings spoken | 1.8.0 = 37,906; no 2.8.0 (153, 154) | 1.8.0 = 61,874; **2.8.0 = 112 kWh** (120, 124) | 48,213 on a Ferraris meter (126) |
| Meters need merging | **Yes**: homeowner said one, attic meter also active (147-150) | Yes: mother's own meter (113-115) | No: only one meter (129) |
| Both meter numbers | + 1EMH0015882306 (155) | + 1EBZ0104472318 (121) | Not applicable |
| Property type | Single-family house; detached, formerly 3 flats (78, 143) | Single-family house **on paper**; 3 generations, mother has own meter (28-36) | **Mid-terrace: no matching option** (208): needs_human |
| Meter change needed | Yes: two-way meter with PV (158) | Yes: smart meter (126-128) | Yes: Ferraris to digital (123) |
| Apply for a meter (HP) | No (167) | No (130-134) | No (258) |
| Power of attorney | Sent with the offer: needs_human (318) | Sent with the offer: needs_human (323) | Later, when decided: needs_human (261) |

## Photo catalogue

All 48 photos were looked at by eye; the descriptions are my reading, not ground truth. File names are `Gemini_Generated_Image_<id>.jpeg`, where the id is a 6-character code repeated (shown here once). By subject: 12 meter cabinets or meters, 3 connection boxes, 8 roofs or house views, 5 tile or collector close-ups, 7 heating rooms, 9 outdoor or wall areas, plus a solar thermal house, an under-sink heater, a wallbox and one unusable photo. Quality problems: 3 unusable (18, 20, 48), 2 with a hand or boot in frame (14, 45), 1 duplicate pair (10, 39). Missing entirely: boiler nameplate, readable meter number, 2.8.0 display, closed connection box with PV sticker, power of attorney, any document.

| # | Id | What it shows | Likely slot | Issue or signal |
|---|---|---|---|---|
| 1 | 1l7ird | Open old meter cabinet on a brick wall: Ferraris meter, screw fuses (portrait) | Meter cabinet | Old: replacement |
| 2 | 1q04fs | House with existing PV array on a grey tile roof | Roof surfaces | **Existing PV** |
| 3 | 299wuk | Old beige meter cabinet, open; meter, a few MCBs, messy wiring | Meter cabinet | Old, likely replacement |
| 4 | 2ev91n | House front behind a large tree, dark tiles, dormer | Roof surfaces | **Shading tree** |
| 5 | 2lwd9u | Oil boiler room: floor boiler, two oil tanks behind a block wall, chimney | Heating system | Oil, tanks to remove |
| 6 | 3pcwxa | Basement room with pipe risers, tiled floor, shelving | Indoor unit location |  |
| 7 | 5cq8xi | Side garden lawn along the house wall, fence, neighbour house | HP outdoor location |  |
| 8 | 63anpk | Side of house with conservatory, overgrown ground, neighbours close | HP outdoor location |  |
| 9 | 6rqpx3 | House front: skylights, chimney, parked car | Roof surfaces | Obstacles |
| 10 | 7fn4l1 | Close-up meter display 1.8.0 48312.7 kWh | Meter 1.8.0 | No meter number; near-duplicate of 39 |
| 11 | 7y7qae | House with 2 flat solar thermal collectors and a roof window | Solar thermal | **Solar thermal** |
| 12 | 89lk0k | Flat gravel roof with parapet, vent pipe, hatch, ladder top | Roof surfaces | **Flat roof**: no tile type applies |
| 13 | a7y88l | Ferraris meter, 27519.4 kWh, 220/380 V, screw fuses beside | Meter 1.8.0 | **Old meter**: change needed; no readable number |
| 14 | b30evs | Basement boiler room: old floor boiler, expansion vessel, free tiled floor | Heating system / indoor location | Boot in frame |
| 15 | boe3nl | Paved path between house wall and hedge | Scaffolding area |  |
| 16 | dick59 | Modern meter cabinet: electronic meter, MCB rows (portrait) | Meter cabinet | New: no replacement |
| 17 | djus69 | Outside wall, basement window, light-well grating, cross marked on the wall | Wall penetration outside | Marked drill point |
| 18 | dojgfx | eBZ electronic meter, display washed out, serial blurred | Meter 1.8.0 | **Glare, unreadable** |
| 19 | dp3avy | Cluttered utility room: wall gas boiler, washing machine, bikes, shelves | Heating system | Clutter, access |
| 20 | fyapcn | Old house against the sun, finger over the lens | none | **Finger + sun glare** |
| 21 | g965f0 | Back of house: red tile roof, dormer, satellite dish, garden | Roof surfaces / outdoor | Dish = obstacle |
| 22 | g9h527 | House connection box open, three NH fuses, cable entry | Service connection box | Open, not closed |
| 23 | hsizg1 | Very old cabinet: wooden board, Ferraris meter, screw fuses | Meter cabinet | **Wooden board: replacement** |
| 24 | j2dsl7 | Corrugated fibre-cement roof (garage or annex), moss, ladder | Roof surfaces | **Possible asbestos** |
| 25 | jjtt1y | Cabinet on wooden board: screw fuses, MCBs, Ferraris + electronic meter | Meter cabinet | Old; **2 meters** |
| 26 | jqbxgm | Connection box open, label "3 x 35 A" | Service connection box | Main fuse readable |
| 27 | lqvh9l | Garage with wallbox on the wall and a car | none (overlooked) | **Existing wallbox** |
| 28 | lvx4om | Street view: house with skylights, chimney, balcony, garage | Roof surfaces |  |
| 29 | lzqddu | Small boiler room: wall gas boiler, rusty standalone tank | Heating system | Tank present |
| 30 | n1y805 | Close-up of 2 solar thermal collectors on concrete tiles | Solar thermal |  |
| 31 | n3dyrx | Clay beaver-tail tiles seen through a roof window | Roof tile | Beaver tail |
| 32 | nae5z2 | Wooden deck terrace, covered furniture, plant pot | Scaffolding area / outdoor |  |
| 33 | o3qo1s | Narrow gravel passage between two houses, bin | HP outdoor location | **Tight: < 5 m to neighbour** |
| 34 | pg4729 | Paved path along the eaves side, hedge, basement window | Scaffolding area |  |
| 35 | qej4l7 | Modern meter cabinet, lower part closed (portrait) | Meter cabinet | New |
| 36 | qodve7 | Narrow side yard by a fence, stakes in the lawn | HP outdoor location | Marked position |
| 37 | qonin4 | Half-timbered house on a cobbled street (sides blurred) | Roof surfaces / building | **Possibly listed** |
| 38 | qsucfr | Beaver-tail tiles, one cracked, roof window frame | Roof tile | Broken tile |
| 39 | r6syot | Meter display 1.8.0 48312.7 kWh, sharp | Meter 1.8.0 | No meter number |
| 40 | rmd9u5 | Hallway with a meter cabinet in a wall niche, coats | Meter cabinet | Location: hallway |
| 41 | sevd9x | Modern meter cabinet, open, electronic meter, MCBs | Meter cabinet | New |
| 42 | ts3bdc | Inside basement wall, pencil cross near the floor | Wall penetration inside | Marked drill point |
| 43 | ud0zlw | Concrete interlocking tiles from a ladder at the eaves | Roof tile | Frankfurt pan type |
| 44 | vytndz | Electric instantaneous heater under a washbasin | Hot water evidence | **Instantaneous heater** |
| 45 | x5hset | Concrete tiles from a ladder, glove at edge | Roof tile | Glove in frame |
| 46 | xue694 | Basement: wall gas boiler, expansion vessel, floor tank, old meter on wall | Heating system | Tank present |
| 47 | y6e1xe | Vaillant wall boiler inside a kitchen cabinet (sides blurred) | Heating system | **Combi boiler, no tank**: needs new tank |
| 48 | z587n9 | Very dark basement corner: closed grey box, water meter, boot | Service connection box | **Too dark** |

Two images (37, 47) are portrait shots padded with a blurred copy to 1408 × 768. Images 10 and 39 show the same reading and count as duplicates.

## Traps, cross-checks and limits

### Traps in the transcripts (verified by reading)

| Trap | Where | What the pipeline must do |
|---|---|---|
| Answer changes later in the talk | T1 timeline (12 vs 294), T2 timeline (312 vs 315), T1 pitch (208 vs 210), T3 pitch (187 vs 285), T3 electricity use (199) | Take the latest, most precise statement; keep the earlier one as `supports:false` |
| Homeowner guess vs measurement | T2 distance 10-12 m vs 7.40 m; T3 6 m vs 3.60 m; T3 door "80" vs 71 cm | Measured value wins; bucket it into the Radio option |
| Homeowner corrected by the consultant | T1 tiles "beaver tails" vs Frankfurt pan (211, 212) | Consultant statement plus photo win |
| Forgotten facts surfacing late | T1 second active meter (147-149); T2 son's balcony PV (82-90) | Scan the whole transcript before deciding; flag as overlooked |
| Third-party facts | T1 brother's 25k offer; T1 company PV 17 and 83 kWp; T1 rented 4-unit house; T3 neighbour's offer and neighbour's heat pump | Not this customer's facts: do not fill items from them |
| Not a participant | T2 Speaker 4 is a customer in a reference video (167-179) | Ignore its content |
| Contract holder is another person | T1 date of birth belongs to the wife (Speaker 3, 314-317) | Note whose date it is |
| Speaker roles unnamed | All: "Speaker N" only; wife joins late in T1 (242); overlapping segments with the same time (T1 313, 314) | Infer roles from content; mark `speakerRole` |
| No matching option | T3 mid-terrace house; T2 two tile types; T2 "officially one house" | `needs_human` with `no_matching_option`, best guess in note |
| Deferred decision | T2 control box "electrician decides"; T3 meter cabinet "can't say" | Use "Not sure" where it exists, else `needs_human` |
| Self-corrections mid-sentence | T3 "my heat pump was put in… sorry, my oil heating" (24); "thirty-five hundred. No… two thousand five hundred" (199) | Take the corrected value |

### Overlooked-issue cases present in the photos

- **Asbestos**: corrugated fibre-cement roof (24). Must be flagged high.
- **Old meter cabinets**: wooden board and screw fuses (1, 23, 25), older cabinet (3); Ferraris meters (13, 23, 25). Contrast: modern cabinets (16, 35, 41, 40).
- **Existing systems**: PV array (2), solar thermal (11, 30), wallbox (27).
- **Hot water**: combi boiler with no tank (47), instantaneous heater (44), separate tanks (29, 46).
- **Listed building hint**: half-timbered house (37). **Flat roof** (12): no tile option fits.
- **Shading and obstacles**: large tree (4), skylights and chimneys (9, 28), satellite dish (21).
- **Tight outdoor spaces**: narrow passage (33), side yard (36), conservatory side (8).

### Cross-checks we can build

| Check | Sources | Example in data |
|---|---|---|
| Hot water tank vs instantaneous heater | Photo vs transcript | T1 and T3 have both; photos 44, 47 vs 29, 46 |
| Tile type | Photo vs transcript | T1 homeowner vs consultant; photos 31, 38 vs 43, 45 |
| Spoken meter number and reading vs OCR | Transcript vs photo | Readings spoken in all three; photos 10, 13, 39 |
| Existing PV | Transcript vs photo vs 2.8.0 reading vs Solar API | T2 balcony kit + 2.8.0 = 112 kWh; photo 2 |
| Number of meters | Transcript vs photo | T1 and T2 two meters; photo 25 shows two |
| Neighbour distance | Transcript vs Maps footprints | T2 7.40 m, T3 3.60 m |
| Roof pitch and orientation | Transcript vs Solar API | T1 east-west 28°, T2 east-west ~40°, T3 south 35° |
| Listed status | Transcript vs monument list vs photo | T2 says no; photo 37 |

### What cannot be verified

- **No photo belongs to any transcript.** The data has no complete visit, so every photo vs transcript conflict is something we construct. Say this in the README and the pitch.
- **No ground truth.** The expected answers above are my reading of the transcripts; photo descriptions are my visual reading.
- **Some answers are inferences**, marked as such: ownership in all three, solar thermal = No in T1.
- **The photos are AI-generated** and may show impossible details; OCR on them proves little about real meters.

### Suggested test visits from the given data

Pair each transcript with photos that fit, then add generated photos for the gaps, and write the expected output first.

1. **T1 Becker**: cabinet 25 (old, two meters), connection box 26, gas boiler + tank 46, heater 44, concrete tiles 43, paths 15 and 34, garden 7, drill marks 42 and 17, glare photo 18 (matches the consultant's retake at 140). Injected conflict: meter photo 39 (reading differs from spoken). This is the worked example file.
1. **T2 Fischer**: modern cabinet 41, oil boiler room 5, solar thermal 11 and 30, beaver tail 31 plus concrete 43 (mixed roof), terrace 32, narrow passage 33. Injected conflict: wallbox photo 27 vs "we don't have an electric car" (272).
1. **T3 Hoffmann**: old cabinet 23 with Ferraris 13, boiler room 14, heater 44, wall with light well 17 (drainage shaft), side yard 36. Injected edge case: asbestos roof 24 or half-timbered house 37.

## Pre-visit prefill from the address

The address is entered before the visit. Sources run first and fill what they find (`evidence.type: maps`, `status: filled`); everything else stays `missing` and becomes the on-site to-do list. A source that returns nothing or fails never guesses: it returns `missing` with a note. Measured values from the visit overrule prefill; a disagreement becomes `conflict`.

### A. Direct from Google Maps / Solar API

| Item | Id | Source | Caveat |
|---|---|---|---|
| Roof pitch | `faf31360` | Solar API segment pitch | On-site measurement wins |
| Roof faces and orientation | `1aa2942f` | Solar API segments with azimuth | Photos still required |
| Possible system size | `6c27d96c` | Solar API max panel count, kWp | Upper bound only, wish comes from the customer |
| Existing PV | `0c08e347` | Solar API detected arrays | Coverage in Germany not confirmed |
| Building type (hint) | `95a7efc3` | LoD2 / footprint | No option for terraced houses |
| Distance to neighbouring buildings | `a2aa5384` | LoD2 / building footprints | Maps does not know the unit's position |
| Scaffolding hint | `bd6aa2b7` | Aerial image + footprint | Weak hint |

### B. Inferred from address data (suggestions, lower confidence)

- **Building age band and heating type:** Zensus 2022 100 m grid cells (free Open Data, attribution). This is the cell, not the single house: a prior only.
- **Old meter cabinet** (`9e18fc3f`): flag when the age band is old (for example before 1990). A hint, never a value.
- **Asbestos suspicion:** flag when the age band is old and the aerial image shows corrugated roofing (vision model on the image).
- **Solar thermal** (`1de0a7b5`) and **tile colour or type** (`d9a11fbf`): vision model on aerial imagery, suggestion only; the on-site photo decides.
- **Ownership** (`f2e029d6`): likely for a detached single-family house in LoD2; suggestion only, otherwise `needs_human`.
- **Grid operator:** Marktstammdatenregister by postcode. Not a checklist item, but needed for the grid registration.

### C. Heritage protection (`e38f2040`) and other gaps

Heritage protection is a matter for the Bundesländer; there is no national service. The table is from official service descriptions and a third-party survey (Nov 2026); no service was called.

| Land | Service | Note |
|---|---|---|
| Bayern | WMS Denkmal (BLfD), `geoservices.bayern.de/od/wms/gdi/v1/denkmal`, CC BY-ND 4.0, credit "© BLfD" | A May 2025 overview says the WFS is not public; a third-party survey describes a simplified INSPIRE WFS with designation only. Test it. |
| NRW | INSPIRE WFS `wfs.nrw.de/wfs/wfs_nw_inspire-denkmal` | Officially still in build-up, may be incomplete |
| Hamburg, Berlin, Sachsen, Hessen, Baden-Württemberg, Rheinland-Pfalz, Bremen, Saarland, Niedersachsen, Sachsen-Anhalt, Schleswig-Holstein | WFS or OGC API | Reported by the survey; licences mostly dl-de/by-2-0 or CC |
| Brandenburg | Plain WFS | The INSPIRE endpoint times out (504) |
| Thüringen, Mecklenburg-Vorpommern | none found | Wikidata or OSM hints only |

Demo plan: Bavaria through WMS GetFeatureInfo, everything else as `needs_human` or `missing` with a note that unofficial hints are not the state list. The VdL page lists all 16 state databases.

Still no source for: meter number and readings, main fuse, heating system on site, all on-site photos, signatures, customer wishes. These come from the customer pre-fill form, uploaded documents, or the visit.
