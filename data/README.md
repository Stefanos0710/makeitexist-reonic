# Data

Committed (needed by code and tests):
- `checklist.example.en.json` / `checklist.types.ts` – Reonic's example checklist + format
- `images/LABELS.csv` – our first-pass category label for each of the 48 photos (please review)
- `images/electrical_golden.json` – our detailed ground truth for the 16 electrical photos

Not committed (Reonic's data, hackathon use only; the repo is public). Run once:

```bash
python scripts/setup_data.py ~/Desktop/CSEEHackathon/OneDrive_1_11-12-2026   # or the .zip
```

which creates `images/img_<id>.jpg` (48 photos, max 1280 px, names match the label files),
`transcripts/transcript-{1,2,3}.json` and `../docs/CONTEXT.md` (the challenge brief).
Photo file names are random Gemini ids, so the label files are the only way to know what each shows.
