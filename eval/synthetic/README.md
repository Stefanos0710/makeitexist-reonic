# Held-out test photos (generated)

The Reonic slides say "No real data: build your own test cases". The 48 Reonic photos were used to write our
prompts and golden labels, so scores on them are optimistic. These photos are new to the agents.

- `spec.yaml`: one entry per photo. The expected answer is written first, the prompt asks for exactly that scene.
- `generate.py`: makes the photos with an OpenAI image model (about $0.03 each) into `photos/`.
- Every generated photo is checked by a person: if the printed text or the scene came out wrong, fix `expect` to
  what is really visible or set `drop: true`. Never tune prompts on these photos (they would stop being held out).
- `score.py`: live photo_sorter + electrical vision + one-photo pipeline flags vs `expect`.

These images are our own (not Reonic data), so they are committed and may be used in the demo.

Human check (12-12): all 15 photos kept. Two labels corrected to what is visible (thumb photo: the meter number
label stays readable and the display is obstructed; two-meter cabinet: meter_types lists kinds, so [digital]).
Eval cases 10-13 in eval/cases use these photos; the demo photo tray shows them first, marked "Test".
