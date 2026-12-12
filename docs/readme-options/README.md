# README feature-section options

Eight ways to present the app's features in the README. Options 1–5 are the first round. Options 6–8 combine what worked and fix what did not. Pick one and the README gets it, with the paths adjusted.

Every option links to [feature/app.md](../../feature/app.md), the screen-by-screen tour. Open any `.md` below in a Markdown preview to see it as it would render.

## Round 1: five different bets

| # | Option | The bet |
|:--|:--|:--|
| 1 | [Phone wall](v1-phone-wall.md) | Real screens fanned like a product launch, with a label on each feature |
| 2 | [The visit in 4 steps](v2-journey.md) | Explain the workflow in order: pin, capture, review, hand off |
| 3 | [Bento board](v3-bento.md) | Everything on one dense board of tiles |
| 4 | [Pipeline poster](v4-pipeline.md) | Show what goes in, who reads it, and what comes out |
| 5 | [Text-first cards](v5-text-first.md) | No hero image: icons, tables and a status legend |

## What worked and what did not

I rendered each option the way GitHub would, at README width (about 920 px) and at phone width (about 360 px), and judged what I saw. Scores are 1 (weak) to 5 (strong).

| | Wow | Gets it in 5 s | Legible at README width | Shows the real app | Feature coverage | Phone width | Upkeep when the UI changes |
|:--|:-:|:-:|:-:|:-:|:-:|:-:|:-:|
| **1 Phone wall** | 5 | 3 | 3 | 5 | 2 | 2 | 2 |
| **2 Journey** | 3 | 5 | 4 | 4 | 4 | 3 | 2 |
| **3 Bento** | 4 | 4 | 3 | 3 | 5 | 1 | 3 |
| **4 Pipeline** | 3 | 5 | 4 | 2 | 3 | 3 | 4 |
| **5 Text-first** | 1 | 4 | 5 | 1 | 5 | 4 | 5 |

**Option 1, phone wall.**
- *Worked:* the red outdated-cabinet callout and the amber retake card read at a glance. They prove this is a real mobile app that catches problems. A short label on each phone carries the feature name.
- *Did not:* it never says what happens in what order. Text inside the phones is unreadable at README width, so the labels carry all the meaning. In my first draft two phones showed the same callout, and a label covered the Retake button.

**Option 2, journey.**
- *Worked:* the clearest answer to "how does a visit go", and three bullets per step give good coverage.
- *Did not:* four equal phones give no focal point, so it looks like an app-store carousel and is the least memorable. My first draft left about 230 px of dead space under the bullets.

**Option 3, bento.**
- *Worked:* the most coverage in one image. The "one status language" and "sources disagree" tiles teach the product's logic, and the numbers add credibility.
- *Did not:* it is the busiest option, with body text near 10 px at README width. My first draft clipped two screenshot crops and left empty tiles. Two tiles are drawn (conflict, status), not screenshots, so they promise a little more than a screenshot would. On a phone it is unreadable.

**Option 4, pipeline.**
- *Worked:* the fastest answer to "what does it do and how". It is the only option that shows the inputs. Each input connects to the agents that read it: address to Site and Maps, photos to the sorter, Electrical and Roof, voice to Voice. The text stays legible.
- *Did not:* one phone gives little app feel. It leaves out Lena, the 3D view, the handoff and pairing. It also overlaps the existing Architecture diagram lower in the README.

**Option 5, text-first.**
- *Worked:* accessible, searchable, perfect on a phone, and nearly free to maintain. The status legend explains the colour language in one strip.
- *Did not:* no screens and no wow. A README that is already mostly text gains little from more text.

**Findings that apply to every option**
- There are two kinds of wow: "I recognise a real product" (Option 1) and "I understand the system" (Option 4). No single round-1 image did both.
- At README width the text inside phone screenshots is unreadable. The labels around the phones are the real copy, so keep them large.
- A three-column HTML grid collapses into skinny, very tall columns on a phone. Icon-and-text rows hold up, and the repo's existing `<picture>` mobile-source convention fixes the hero images.
- Markdown tables with an empty header row show a blank bar. Header-less HTML tables avoid it, but they need `<b>` instead of `**`.
- Real screenshots go stale as the UI changes. Drawn tiles built from the design tokens last longer.
- All options use opaque light backgrounds, so on GitHub's dark theme they appear as light panels.

## Round 2: three combinations

| # | Option | Built from | What it changes |
|:--|:--|:--|:--|
| 6 | [Showpiece, revised](v6-showpiece.md) | 1 + 2 + 5 | Overlapping iPhone 14 Pro previews with colored badges, a four-step visit guide and a 12-feature grid with centered icons. Each image has light and dark versions. |
| 7 | [Board](v7-board.md) | 3 + 4 + 5 | Option 3's board with Option 4's pipeline as a "how it works" header tile. Crops are fixed and empty space is gone. The status legend lives in a tile. Phones get a 4-tile column. |
| 8 | [Living demo](v8-living-demo.md) | 1 + 2 + 5 | A 16-second looping tour of eight real screens, each with a label chip (Option 1), in story order (Option 2), above real Markdown text and an icon list (Option 5). Stacked so it works on a phone. |

**My pick: Option 6 (revised).** It is the only one that delivers both kinds of wow. The phone wall shows the real app, and the ribbon says in four cards how a visit goes. The icon list covers every feature in plain text, and the phone layout stays clean. Choose 8 if motion matters more than a still image: it is the least layout work and its text is fully real Markdown. Choose 7 if the numbers and the status logic matter most. Options 1–5, 7 and 8 are still light-only. If you pick one of those, I will give it the same light and dark treatment.

## Putting one in the README

1. Copy the body of the chosen file, from `## Features`, into `README.md`, probably just after the intro.
2. Move its images out of `docs/readme-options/assets/` into `docs/media/readme/`, then change `assets/` to `docs/media/readme/` (Option 6 uses `assets/v6/`).
3. Change `../agents/` to `docs/agents/` and `../../feature/app.md` to `feature/app.md`.
4. Delete this folder.

## How the images were made

Screens are real captures of the running app in offline demo mode: generated meter, cabinet and roof photos, the example house, and no customer data. Heroes are HTML and CSS rendered with the app's own design tokens and Phosphor icons. The conflict tile uses the real homeowner quote from [eval case 03](../../eval/cases/case_03_hot_water_conflict/). Re-capture the screens whenever the UI changes noticeably.

Option 6 renders the phones with the app's own frame, [phone-preview.css](../../frontend/src/phone-preview.css), an iPhone 14 Pro frame adapted from [devices.css](https://github.com/picturepan2/devices.css) (MIT, © 2017 Yan Zhu). Its screens were captured at that frame's 392 × 750 viewport, so they look like the desktop preview. The images have transparent backgrounds, so they blend into GitHub's light, dark and dimmed themes. Light and dark versions of the badges, cards and tiles are chosen with `<picture>` and `prefers-color-scheme`.
