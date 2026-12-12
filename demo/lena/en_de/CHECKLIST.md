# Lena EN/DE recording checklist

Fresh synthetic projects; English was recorded before German. Photo checks use the real app ingestion path in deterministic offline fixture mode. Live speech is from the configured ElevenLabs Lena agent and Roger customer voice. Times are seconds since recorder initialization, also used by the separate audio tracks. GIF timing starts when the browser page starts recording, a few seconds later.

Scope: the six-upload simulation, not completion of the full visit. Each run intentionally rejects one blurry roof photo, replaces it, and accepts five usable uploads. Remaining photo tasks and unreviewed answers stay open. No webcam, microphone input, private source photos or private transcripts were recorded.

## EN

| Step | What Lena said | Customer answer | Photo | Verdict | Language correct | Timing |
|---|---|---|---|---|---|---|
| Capture 1 | Hi, it's Lena. Let's make sure the engineer gets everything on the first visit — there are 13 photos to take. Ready when you are.<br>Please take a clear photo of the roof surfaces from the ground or a window, and make sure the full roof faces are visible, including any dormers, skylights, and the chimney.<br>Great, please capture the roof from the ground or a window, making sure each roof face is visible, including any dormers, skylights, and the chimney.<br>Thanks, I’m waiting for the photo result. | I'm ready, let's start.<br>Okay, taking the photo now. | `syn_roof_blurry.jpg` | ❌ intentional blur; replaced in step 2 | yes | 0.0–40.5s |
| Capture 2 | Please try again with the phone held steady and avoid glare, so the roof faces are clear.<br>Thanks, go ahead and take it now from the ground or a window, with the whole roof surface in view. | Okay, I'll take it again, better this time. | `syn_roof_side.jpg` | ✅ usable | yes | 40.5–56.1s |
| Capture 3 | Please take a close-up of one roof tile, sharp and clear, from a window or with a spare tile on the ground. | Okay, taking the photo now. | `syn_roof_tile.jpg` | ✅ usable | yes | 56.1–73.2s |
| Tile question | Please tell me the tile type, or say I do not know and we will follow up later. | Beaver tail | — | ✅ saved to canonical checklist value | yes | 74.9–91.9s |
| Capture 4 | Please take the whole cabinet with the door open, from about one metre, and avoid flash glare. | Okay, taking the photo now. | `syn_cabinet_old_metal_no_rcd.jpg` | ✅ usable | yes | 73.2–109.5s |
| Capture 5 | Please take a close-up of the meter so the number and reading are both readable, and hold the phone steady with no flash. | Okay, taking the photo now. | `syn_meter_digital_readable.jpg` | ✅ usable | yes | 109.5–126.3s |
| Capture 6 | Please send the close-up of the meter number and reading now, with the phone held steady and no flash.<br>Please take the close-up of the meter number and reading now, with the phone held steady and no flash. | Okay, taking the photo now. | `syn_meter_feed_in_2_8_0.jpg` | ✅ usable | yes | 126.3–142.0s |
| Budget reached / goodbye | Please take a clear photo of the house connection box and its label. If it is sealed or behind a cover, do not open it.<br>You are welcome, and goodbye. | That was everything, thanks for your help. Goodbye! | Next requested photo remains open | ✅ honest partial-visit completion | yes | 142.0–160.2s |

**EN: PASS** — six captures; one intentional blur rejection, successful replacement, five usable photos; customer question answered; goodbye received; no captured language leaks. Simulation duration: 140.7s.

## DE

| Step | What Lena said | Customer answer | Photo | Verdict | Language correct | Timing |
|---|---|---|---|---|---|---|
| Capture 1 | Hallo, hier ist Lena. Sorgen wir dafür, dass der Planer beim ersten Besuch alles hat — es fehlen noch 13 Fotos. Sagen Sie Bescheid, wenn Sie bereit sind.<br>Bitte machen Sie ein klares Foto der Dachflächen vom Boden oder aus dem Fenster, ohne aufs Dach zu steigen. Bitte achten Sie darauf, dass Gauben, Fenster und der Kamin mit drauf sind.<br>Gern, bitte machen Sie jetzt das nächste klare Foto von der Dachfläche vom Boden oder aus dem Fenster, mit Gauben, Fenstern und Kamin im Bild. | Ich bin bereit, fangen wir an.<br>Okay, ich mache das Foto jetzt. | `syn_roof_blurry.jpg` | ❌ intentional blur; replaced in step 2 | yes | 0.0–45.1s |
| Capture 2 | Perfekt, bitte jetzt aufnehmen und kurz warten, bis das nächste Bild verarbeitet ist.<br>Bitte nehmen Sie das Foto der Dachflächen noch einmal auf, weil es unscharf ist. Bitte fotografieren Sie wieder vom Boden oder aus dem Fenster, ohne aufs Dach zu steigen, und achten Sie darauf, dass Gauben, Fenster und der Kamin mit drauf sind.<br>Gut, bitte jetzt noch einmal klar und ruhig fotografieren, am besten vom Boden oder aus dem Fenster, damit die Dachflächen, Gauben, Fenster und der Kamin gut zu sehen sind. | Okay, ich mache es noch einmal, diesmal besser. | `syn_roof_side.jpg` | ✅ usable | yes | 45.1–57.1s |
| Capture 3 | Bitte machen Sie ein klares Nahfoto eines Dachziegels, scharf und gut erkennbar. Am besten vom Fenster aus oder von einem Ersatzziegel am Boden.<br>Bitte machen Sie das Foto jetzt, am besten als scharfe Nahaufnahme eines Dachziegels vom Fenster aus oder von einem Ersatzziegel am Boden. | Okay, ich mache das Foto jetzt. | `syn_roof_tile.jpg` | ✅ usable | yes | 57.1–66.9s |
| Tile question | Bitte nennen Sie den Ziegeltyp, falls Sie ihn kennen. Wenn Sie es nicht wissen, sagen Sie einfach, dass wir das später klären. | Biberschwanz | — | ✅ saved to canonical checklist value | yes | 67.7–78.4s |
| Capture 4 | Bitte machen Sie ein klares Foto des Zählerschranks mit offener Tür, aus etwa einem Meter Abstand und ohne Blitzreflexion. Bitte keine Abdeckungen abnehmen. | Okay, ich mache das Foto jetzt. | `syn_cabinet_old_metal_no_rcd.jpg` | ✅ usable | yes | 66.9–98.5s |
| Capture 5 | Bitte machen Sie jetzt das Foto des Zählerschranks mit offener Tür, aus etwa einem Meter Abstand und ohne Blitzreflexion. Bitte keine Abdeckungen abnehmen.<br>Bitte machen Sie jetzt eine Nahaufnahme des Zählers, damit Zählernummer und Stand gut lesbar sind. Bitte ruhig halten und keinen Blitz verwenden. | Okay, ich mache das Foto jetzt. | `syn_meter_digital_readable.jpg` | ✅ usable | yes | 98.5–116.3s |
| Capture 6 | Bitte machen Sie die Nahaufnahme des Zählers jetzt noch einmal, damit Zählernummer und Stand gut lesbar sind. Bitte ruhig halten und keinen Blitz verwenden.<br>Bitte machen Sie jetzt auch vom zweiten Zähler eine klare Nahaufnahme, damit Zählernummer und Stand lesbar sind. Bitte wie beim ersten Zähler ruhig halten. | Okay, ich mache das Foto jetzt. | `syn_meter_feed_in_2_8_0.jpg` | ✅ usable | yes | 116.3–134.7s |
| Budget reached / goodbye | Bitte machen Sie jetzt das Foto vom zweiten Zähler, damit Zählernummer und Stand gut lesbar sind.<br>Bitte machen Sie jetzt das Foto vom zweiten Zähler, damit Zählernummer und Stand gut lesbar sind.<br>Gern, auf Wiederhören! | Das war alles, danke für die Hilfe. Auf Wiederhören! | Next requested photo remains open | ✅ honest partial-visit completion | yes | 134.7–150.8s |

**DE: PASS** — six captures; one intentional blur rejection, successful replacement, five usable photos; customer question answered; goodbye received; no captured language leaks. Simulation duration: 131.6s.

## Build and review checks

- `npx tsc -b`: passed.
- `node tests/lena_guide.cjs`: passed, including quality-only retakes, API-valid follow-up key and German value preservation.
- Offline Python suite: 273 passed, 4 expected failures.
- Offline case runner: nine cases score 100%; unchanged hot-water case_09 scores 0% for values/status and 100% flags. Backend/eval sources were not changed by this patch.
- Capture assets use generated fixture photos only; the two fresh projects were checked for five usable remaining photo labels and no rejected label after replacement.
- German speech and Lena display text reviewed from captured events; every spoken line is retained in the transcripts. Provider drafts sharing an event ID are represented by their final text.
- Browser source audio was saved separately because system audio loopback was unavailable. Lena audio is reconstructed from live PCM packet arrival/playback order; customer audio uses the exact returned MP3 clips. The files are evidence tracks, not a sample-accurate recording of physical speakers.
- Capture-only CSS expands the existing Lena panel and hides every video element; app layout is unchanged by the recorder. Fake devices prevent acquisition of real webcam or microphone content.
