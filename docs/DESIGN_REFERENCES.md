# Design references — Awwwards (moodboard v1, awaiting approval)

Source: awwwards.com "Mobile UI" collection (169 items) and Sites of the Day (Dec 2026), browsed 12-12.
Patterns only — no layouts, assets, logos or text copied.

| # | Reference | What we take |
|---|---|---|
| 1 | **PDA Architecture** (SOTD 5 Dec 2026, architecture/renovation studio) | Palette of 2: warm off-white #ECEAE5 + near-black. Their **before/after drag component** for buildings, a **KPI widget that counts up** ("-63 %"), project "switch view" (grid ↔ list) animation, full-screen menu opening. → house before/after slider, numbers that count up, our off-white tuned to #ECEAE5. |
| 2 | **Mobile – Talent & Menu** (Petra Garmon, Mobile UI) | Giant type list as navigation; list items dim except the active one; blurred-image menu background. → checklist sections as a big type list, active section full ink, others 30 %. |
| 3 | **Hervé Baillargeon** (Mobile UI) | Ultra-condensed display letters split to the corners ("HE … R / V É"), tiny mono labels, lots of air. → hero "BEFORE / YOU LEAVE." split across the screen, mono micro-labels for statuses. |
| 4 | **Phil's "Phuck Plastic."** (Mobile UI) | Calm card on a cinematic photo, one pill CTA, horizontal media strip. → start screen: video behind, one mint pill CTA, horizontal strip of the visit's photos. |
| 5 | **Akaru** (Mobile UI) | Heavy condensed headline + thin rules + small caps link row. → section headers with hairline rules, "edge" metadata rows. |
| 6 | **Bromley & Co / workspace** (Mobile UI, dark) | Black canvas, oversized cropped serif type behind a photo, masonry of thumbnails. → dark call / voice mode: oversized "Mia" behind the orb; photo masonry in "evidence". |
| 7 | **Monument / Serious Business** (SOTD) | Cinematic full-bleed video with an editorial serif statement on a colour slab. → website hero: our film + Instrument Serif statement on a coral slab. |
| 8 | **Emotion Agency "Designed already / Now make it (move)"** (SOTD) | Two-column split headline, scattered cards drifting on scroll. → website "how it works": checklist cards drifting into place as you scroll. |

Identity kept: Anton (display) · Inter (UI) · Instrument Serif (accent), ink #111, mint #A8EFC8 (filled/OK),
coral #FF9473 (conflict), amber #FFD66B (missing/needs human); off-white moves #F3F1EC → #ECEAE5.

Motion system: ease-out `cubic-bezier(.16,1,.3,1)` (enter), ease-in-out `cubic-bezier(.65,0,.35,1)` (move),
durations 160 / 320 / 640 ms, stagger 40 ms, everything off under `prefers-reduced-motion`.
