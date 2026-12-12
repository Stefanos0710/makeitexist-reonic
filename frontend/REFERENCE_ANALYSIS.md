# Reference analysis for the Site Visit Copilot redesign

Four supplied Reonic concept frames, inspected before implementation. The screenshots are visual references. Their German captions, sample people, technical values, product controls, and operating-system chrome describe what is pictured. The Copilot has its own English checklist and tasks.

## What appears in each frame

| Frame | Composition and visual hierarchy | Interface details |
| --- | --- | --- |
| 1 · Field overview | White-to-neutral-gray presentation backdrop. Oversized black brand and title on the left with six generously spaced black icon rows. A tall tablet fills the center-right, with three white cards layered over or beside it. | Inside the tablet, a muted greeting sits above a bold name and circular avatar. Agenda, tasks and time entries have separate heading rows. Agenda cards use a narrow indigo rail, tabular times and gray metadata. Task rows use square rounded checkboxes. Time entries share a bordered list with hairline dividers, colored dots and trailing durations. The white bottom pill has an icon above each label, a blue-on-pale-blue active tab and a circular blue action above it. The floating report pairs notes in a soft-gray field with two dashed upload slots. |
| 2 · Workbook | Large black left caption and a close crop of the tablet on the right. Centered title, leading back chevron and consistent content gutters inside the screen. | Muted uppercase section labels, a prominent configuration title and four equal tinted metrics in one strip. The strip colors identify solar, storage, charging and heat. Large white plan rows pair rounded-square gray icon tiles with bold labels, counts and chevrons. The primary row is solid blue with white foreground. Component groups place separators inside a single white rounded outline. |
| 3 · Meeting assistant | Same split presentation and centered in-app title. The player is a single low, pale-gray block. Summary and transcript follow in a long, open column. | Graphite circular playback button, lavender waveform with rounded vertical strokes, large trailing duration. Hierarchy comes from bold black headings, comfortable line height and white space. Transcription link and timestamps are indigo. A pink sparkle identifies the summary, solution icons use their category colors, and a single fine divider separates the transcript. |
| 4 · Voice notes | Tablet and title remain, with a charcoal scrim over the app. A white sheet rises from the bottom. Two white cards float above it with soft gray shadows. | Short gray grabber centered above the sheet title. A bordered note field with light toolbar and hint text. Recording uses a red dot, red elapsed time and a salmon waveform. The saved note uses a teal circular initials avatar, muted date, graphite play button, slim gray playback rail and an italic transcript. |

## Color and type

These are sampled raster values. Anti-aliasing, shadows and gradients produce nearby values. A screenshot cannot identify the exact font family. The letterforms look like a neutral UI sans serif, with tight, heavy headings, compact medium-weight labels, and ordinary-weight readable body copy.

| Reference role | Sample |
| --- | --- |
| White interface and floating cards | `#FFFFFF` |
| Neutral presentation background | white to approximately `#F3F3F3` |
| Interface text and graphite playback control | `#1C1D21`, `#4C5564` |
| Metadata and muted decoration | `#727181`, `#9CA2AE` |
| Gray controls, fields, and fine outlines | `#F3F4F6`, approximately `#E1E1E5` |
| Primary action and floating action | `#1C71EE`, `#1F64F0` |
| Inline action, active tab, waveform | `#374CE7`, `#EAF0FE`, `#919CEE` |
| Solar | `#FEF3D7`, `#FFC044` |
| Storage | `#E6F8EC`, `#1B7F37` |
| Charging | `#E7EFFC`, `#1C71EE` |
| Heat | `#FEECEA`, `#C4341C` |
| Voice | `#BA1C1D`, `#F69697`, `#0D9388` |

## Scale and feel

The frames have a restrained, work-focused feel. In app proportions, the section content gutters, card corner radii and separation between major groups read as roughly 16–24 px. Icon plates and inputs use 10–14 px radii. Status pills, avatars, playback controls and the primary floating action are fully round. Borders and dividers read as hairlines. Most large surfaces are flat, with visible elevation reserved for overlapping notification, navigation and recording surfaces. Icons use a consistent rounded outline, with dots and selected controls filled as needed.

The Copilot translates this into white and quiet gray surfaces, a system sans stack, indigo inline controls, cobalt primary actions, and small semantic tints. Use a single readable checklist column with a dedicated visit-action rail at wide widths. Use a mobile stack with a reachable camera and review queue. Carry the workbook row hierarchy into projects and checklist sections. Carry the recording and transcript styling into the existing voice tools, and preserve distinct capture, finish, and evidence workflows.
