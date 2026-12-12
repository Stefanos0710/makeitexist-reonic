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

---

## Maps-Agent (Site Visit Copilot, Reonic Hackathon)

### Projekt
Hackathon-Projekt (München, 11. bis 13. Dez 2026, Reonic-Track "Site Visit Copilot"). Fotos, Transkripte und Adressdaten werden zu einer ausgefüllten Installer-Checklist mit Evidenz, Confidence und Flags. Dieser Teil ist der **Maps-Agent**: aus einer Adresse in Bayern ein Pre-Visit-Dossier, das Items vorab füllt.

### Leitprinzipien
- **Nie raten.** Kein Treffer, Fehler oder Timeout gibt Status `missing` mit `note`, nie einen erfundenen Wert.
- **Flaggen statt erfinden.** Unsichere Werte (Denkmal, Vision, Priors) sind `needs_human` mit niedriger Confidence.
- **Gemessen schlägt geschätzt.** Pre-Fill-Werte verlieren gegen Messwerte vom Besuch. Widerspruch bleibt `conflict`.
- Der Agent schreibt **nie direkt in die Checklist**, nur Vorschläge an den Orchestrator.

### Vertrag pro Item
`{item_id, value, status, confidence, evidence:[{type: maps|derived, ref}], note}`, `stage: "pre_visit"`.
- Status: filled, missing, conflict, needs_human, not_applicable.
- Evidence-Ref: `solar_api:<feld>`, `lod2:<feld>`, `rule:<id>`.
- Typen und Schema: `visit-result.types.ts` und `visit-result.schema.json` (im Repo oder unter `/mnt/project-files/output-spec/`). Immer nach **Item-ID** arbeiten, nie nach Titel (Titel sind doppelt).
- Fakten für PV- und HP-Netzblock einmal ermitteln, auf beide IDs mappen.

### Quellen und Module
Details, Endpoints und Item-Zuordnung: https://claude.ai/artifact/NA66uXwcMG89R8bwSZZRtR
Module (je eine Funktion, 8 s Timeout, Mock-Fixture): `geocode`, `solar`, `buildings` (LoD2-BY, Hausumringe), `grid_operator`, `heritage` (Denkmal-WMS), `priors` (Zensus, Energie-Atlas), Bonus `vision` (DOP20, Street View).
Reihenfolge: geocode + solar, dann buildings, grid_operator, heritage, dann priors und Bonus.

### Regeln
- Quellen wurden nur aus Dokumentation gelesen. **Jeden Endpoint vor dem Einbau einmal live testen** und im README vermerken, was live und was gemockt ist.
- Solar-API-Daten höchstens 30 Tage cachen. Keine Satellitenbilder von Static Maps oder Map Tiles (EEA-Falle), stattdessen Solar Data Layers oder DOP20.
- Lizenzen im Output nennen: Bayern Open Data CC BY 4.0 (LDBV, LfU), Denkmal BLfD CC BY-ND.
- Denkmal ist nicht amtlich: immer `needs_human` mit Hinweis.
- Street-View-Auswertung nur als Bonus, Nutzungsbedingungen vorher prüfen.
- Keine Secrets im Code. Keys per Umgebungsvariable (`GOOGLE_MAPS_API_KEY`), Muster in `.env.example`.
- Keine personenbezogenen Daten in Logs oder externen Requests über die Adresse hinaus.

### Tests
- Ausgabe gegen `visit-result.schema.json` validieren (`jsonschema`).
- Pro Modul: Test mit Fixture, Test mit Timeout und leerer Antwort (muss `missing` liefern).
- Gate Samstag 14:00: `POST /maps/dossier {address}` liefert für 3 gecachte öffentliche Demo-Adressen gültige Items.

### Arbeitsweise
- Kleine Schritte, nach jedem Modul laufen lassen. Nach Änderungen nur die betroffenen Tests erneut ausführen.
- Offene Fragen an Reonic: Bedeutung von "Meter cabinet number" (`adf45a2f`), Abgabefrist (Sa 12. Dez 23:59 oder So 13. Dez).
