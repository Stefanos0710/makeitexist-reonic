# case_09_hot_water_no_tank

Heat pump visit: wall-hung gas boiler in a cluttered basement (no hot water tank visible), an instantaneous water
heater under the kitchen sink, the garden for the outdoor unit and a basement room for the indoor unit.
Expected: "How is hot water supplied?" = Instantaneous water heater (from the photos, rules/heating.yaml) and a flag
that a heat pump usually needs a new hot water tank, with a 1-tap note for "More information about the hot water".
If the transcript later says "we have a tank", crosscheck shows a conflict instead (spec beat 6), never a silent pick.
