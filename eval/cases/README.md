# Test cases (our own site visits)

One folder per synthetic visit. We decide the right answers *before* running the pipeline.

```
case_XX_<story>/
  photos.txt         repo-relative paths to photos in data/images (preferred, no copies)
  photos/            or: extra generated photos (small JPGs)
  transcript.json    Reonic format {meetingName, segments:[{timeSeconds, speaker, text}]}
  voice_note.m4a     optional
  expected.json      {"items": {item_id: {"title": ..., "value": ..., "status": ...}}, "must_flag": [...]}
  STORY.md           1 paragraph: what is special (asbestos, conflict, blurry photo, missing fuse photo...)
```

Cases (see project plan) - done: 02, 03 (transcript + voice), 04, 07 (electrical), 08 (roof), 09 (hot water). Open: 01, 05, 06 + transcripts for all.
1. happy path – modern house, everything consistent
2. asbestos fibre-cement roof + old meter cabinet with screw fuses (the "visibly right" demo)   [electrical done]
3. conflict – homeowner says instantaneous heater, photo shows tank (flagged, not resolved)        [transcript done; needs a photo-side hot water answer]
4. gaps + bad photos – fuse rating unreadable, glare on meter, two meters                    [electrical done]
5. bad photos – blurry / finger / reflection -> quality flags
6. heat pump not relevant – conditional block hidden
7. modern house – no replacement, 3 x 35 A main fuse, existing wallbox                           [electrical done]
9. hot water – instantaneous heater, no tank -> 'new hot water tank' flag (photo side of case 3)       [done]

Held-out cases on our own generated photos (eval/synthetic, never used to tune prompts; offline mode uses the
checked labels in eval/synthetic/spec.yaml, live mode is the real test):
10. readable meter number (beat 4b OCR) + modern cabinet + 3 x 63 A                                    [done]
11. outdated metal cabinet without RCD + 3 x 25 A main fuse + Ferraris meter number                     [done]
12. two meters (WP tariff) + thumb over the display + dark cabinet photo -> retakes, nothing guessed   [done]
13. existing PV (2.8.0) + heat pump with hot water tank + wallbox, no cabinet photo                    [done]
