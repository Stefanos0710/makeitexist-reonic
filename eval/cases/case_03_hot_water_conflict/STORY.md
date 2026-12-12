# case_03_hot_water_conflict

Homeowner (Herr Berger, Freising) says hot water comes from "a small instantaneous heater under the kitchen sink"
(segment 11), but the basement photo shows a gas boiler with a hot water storage tank.
Expected: "How is hot water supplied?" = **conflict**, value empty, both the transcript quote and the photo shown,
flag raised; nobody picks a winner. All other conversation items are clearly stated and should be filled
(7-10 kWp, smart energy Yes, 2-3 months, competing offer Yes, not listed, owner + primary residence, no PV,
no solar thermal). Date of birth is never mentioned -> missing, not guessed.

Known gap (Fri night): no agent reads the hot water answer from heating photos yet, so until the photo side
exists the item comes out `filled` with the transcript value and this case scores the conflict as a miss.
