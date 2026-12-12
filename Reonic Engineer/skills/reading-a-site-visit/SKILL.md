---
name: reading-a-site-visit
description: How to tell which spoken number or remark answers which checklist question in a solar site-visit conversation. Use when extracting facts from a consultant and homeowner transcript.
---

# Reading a site visit

A visit is full of numbers. Decide what each number measures before filling a field.

## Units and plausible ranges
- pitch_deg is the slope of the roof, in degrees, normally 0 to 60. Only take it from talk about the roof's slope. Door, stair, ceiling, cabinet and cable measurements (usually centimetres or metres) are never a pitch.
- active_meters is a small whole number.
- reading_1_8_0 and reading_2_8_0 are meter register readings in kWh. meter_number is printed on the meter and often contains letters.
- If a number falls outside the plausible range for a field, do not use it for that field.

## Context
- Read the sentences around a number to see what is being measured. If it is unclear, emit nothing for that field.
- A correction is the same thing restated: the same surface, the same meter. Only then does the later value replace the earlier one.
- A roof can have several surfaces (main roof, dormer, garage). tile and pitch_deg describe the main roof. Do not report a dormer or outbuilding value for them, even if it is mentioned later.
- An estimate ("about", "I think", "the roofer said") is hedged, not stated.
