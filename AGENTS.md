# Site Visit Copilot — Team Agent Instructions & Decided UX Baseline

> **Read this before writing any agent, API, or UI code.** The roof, electrical, site geo, voice, and photo sorting agents share the project API and evidence contracts.

---

## 1. Guided product workflow

- Project creation selects Solar PV, Heat Pump, or Both. The Hub opens sections in the shared order from
  `copilot/visit_workflow.py`, and the user can enter any applicable section. The recommended route is advisory.
- Captures go through the existing orchestrator. Each result, conflict, retake, and alert belongs to a section.
  Display new findings at the top of that section and move verified checklist rows to the bottom. Offer a link
  when capture evidence clearly belongs to another visible section.
- Touch and Lena share the same review actions and active checklist state. Approve only values the user has
  explicitly reviewed. Critical flags need their own acknowledgement. Deferrals stay open on their substeps.
- The customer follow-up conversation starts after the user selects its questions. Its answers return to the
  same visit in blue, awaiting human review. Submission and JSON export include open items.
- Scaffolding and four-side exterior capture are outside this workflow.

## 2. Repo references and design

- Use the shared tokens, Phosphor icons, and components in [the design system](frontend/DESIGN_SYSTEM.md).
- Read the team skills for evidence, confidence, agent API, and UI primitive conventions. Their Toast Dock
  walkthrough describes the legacy UI. Apply the guided section behavior above in the product.
- See [the local app instructions](README.md#guided-site-visit-app) and [Lena in the guided visit](docs/LENA_SITE_GUIDE.md).

## 3. Hard Repo Invariants

- **Shared contract:** Do NOT rename fields in `copilot/schema.py` without team agreement.
- **Tracing:** Always import `openai` and `observe` from `copilot.tracing` (never directly) so Aditya's Langfuse tracing works automatically.
- **Public repo privacy:** NEVER commit Reonic `.jpg`/`.jpeg` photos, raw transcripts, or `.env` secrets. Use `scripts/setup_data.py` locally and commit only code + hand-labelled golden JSONs (`data/images/*_golden.json`).
- **Offline tests before push:** Run `pytest` and `python eval/run_cases.py` offline (`ELECTRICAL_OFFLINE=1 ROOF_OFFLINE=1 SORTER_OFFLINE=1`) before pushing to `main`.
