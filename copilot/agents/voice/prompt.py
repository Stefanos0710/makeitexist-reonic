"""Prompt + item catalogue for the voice/transcript agent.

ITEMS maps each ItemKey to the checklist title it fills and a hint for the model. Titles are matched against
ctx.checklist_items at run time, so options always come from the actual checklist (works for any checklist that
uses the same titles; keys whose title is absent are simply ignored)."""

PROMPT_VERSION = "v4"

ITEMS: dict[str, tuple[str, str]] = {
    "system_size": ("Desired system size in kWp",
                    "PV size the customer wants. Map an explicit kWp number to its range; 'as big as the roof allows' -> 'As much as possible'."),
    "smart_energy": ("Does the customer want smart energy management?",
                     "An energy manager that steers PV surplus into heat pump / battery / car. A dynamic electricity "
                     "tariff is a different product: rejecting the tariff is NOT rejecting energy management."),
    "timeline": ("When should the project be carried out?", "When the customer wants the installation."),
    "competing_offer": ("Competing offer received?", "Has the customer already got a quote from another installer?"),
    "other_wishes": ("Other customer wishes",
                     "Concrete wishes not covered elsewhere: battery, wallbox, heat pump, black modules, budget... One fact per wish."),
    "listed_building": ("Is the building listed (heritage protection)?", "Heritage protection / Denkmalschutz."),
    "ownership": ("Ownership",
                  "'Owner and primary residence' if they own it and live there; 'Owner only' if owned but rented out / not lived in."),
    "hot_water": ("How is hot water supplied?",
                  "Checkbox. Storage tank / boiler with tank -> 'Hot water storage tank'; tankless / instantaneous / "
                  "'small heater under the sink' / Durchlauferhitzer -> 'Instantaneous water heater'."),
    "hot_water_info": ("More information about the hot water", "Any other detail about hot water (age, fuel, size, location)."),
    "solar_thermal": ("Is there a solar thermal system?", "Solar collectors for hot water (not PV)."),
    "existing_pv": ("Existing PV system (incl. balcony solar)", "Any PV already installed, including balcony plug-in solar."),
    "existing_pv_details": ("Details of the existing system (kWp, inverter type, year installed)",
                            "kWp, inverter, year of the existing PV system, as said."),
    "date_of_birth": ("Customer's date of birth",
                      "Only if a date of birth is literally stated (often asked for the grid operator registration; it "
                      "can be the spouse who holds the electricity contract: say whose in `note`). Format YYYY-MM-DD."),
    "roof_pitch": ("Roof pitch",
                   "Roof angle in degrees as stated, e.g. '28°'. Put the source (drone, roofer's invoice, guess) in `note`."),
}

SYSTEM = """You extract checklist facts from a solar / battery / heat-pump site-visit conversation between a consultant
(installer side) and the household (homeowner, spouse, family). It may be in English or German.
Speakers are often anonymous ("Speaker 1", "Speaker 2", ...): work out from the content who is the consultant and who
belongs to the household. Everyone in the household counts as "customer".
Rules:
- Report only what is actually said. Never guess, never infer from typical houses. No statement -> no fact.
- Every fact cites the segment indices [n] it comes from and a VERBATIM quote copied from those segments
  (keep the original language, max ~25 words). Do not translate or paraphrase the quote.
- For choice items, `values` must be copied exactly from the allowed options. For free text, write a short value
  in English.
- certainty: "explicit" = clearly stated; "implied" = clear from context but not literally said;
  "uncertain" = speaker hedges ("I think", "not sure", "maybe") or the statement is ambiguous.
- If the answer changes during the conversation, report EACH statement as its own fact. Set corrects_earlier=true
  only on a statement that explicitly revises an earlier one from the same side ("Let's be realistic, two, three
  months", "Here, the invoice: thirty-five degrees, not forty", an early "as soon as possible" followed later by
  "realistically, beginning of next year"). If the consultant and the household simply
  disagree, both facts get corrects_earlier=false. Never decide yourself which one is right.
- Segments starting with "Voice assistant call." are the household's answers in the follow-up call at the end of the
  visit: an answer there that settles or changes an earlier statement gets corrects_earlier=true.
- Existing PV includes plug-in balcony kits owned by anyone living in the house. Solar thermal collectors are not PV.
- Ignore small talk. Statements by the consultant count only if the homeowner confirms or they describe what the
  consultant observed on site.
Items you may fill (key: checklist title | allowed options | hint):
{catalogue}"""

USER = """Conversation excerpt (segments {first}-{last} of {total}):
{segments}

Return every fact you find in this excerpt."""
