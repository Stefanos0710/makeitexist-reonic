"""Question bank for Mia: every checklist item a person can answer by talking (no photos, no signatures).

Keyed by checklist TITLE: the same question appears in several blocks (e.g. date of birth, meter number for PV and for
the heat pump) and is asked once; the answer is stored on every visible item with that title.

  QUESTIONS[title] -> Q(topic, kind, who, en, de)
  TOPICS           -> spoken order: customer wishes -> building -> roof -> heating/hot water -> electrical/meter -> outdoor
  bank_for(items)  -> the Q entries that exist in this checklist (works for any checklist built from the same titles;
                      unknown non-photo titles get a generic question so nothing is silently skipped)
"""
from __future__ import annotations

from dataclasses import dataclass

from copilot.checklist import FlatItem

TOPICS = ["Customer wishes", "Building", "Roof", "Heating + hot water", "Electrical + meter", "Outdoor"]
TOPICS_DE = {"Customer wishes": "Ihre Wünsche", "Building": "Das Gebäude", "Roof": "Das Dach",
             "Heating + hot water": "Heizung + Warmwasser", "Electrical + meter": "Strom + Zähler", "Outdoor": "Außenbereich"}


@dataclass(frozen=True)
class Q:
    topic: str
    kind: str      # yesno | one | several | number | date | text
    who: str       # homeowner | installer
    en: str
    de: str


QUESTIONS: dict[str, Q] = {
    # --- customer wishes
    "Desired system size in kWp": Q("Customer wishes", "one", "homeowner",
        "How big should the solar system be, roughly?", "Wie groß soll die Solaranlage ungefähr werden?"),
    "Does the customer want smart energy management?": Q("Customer wishes", "yesno", "homeowner",
        "Would you like smart energy management, so the house uses its own solar power cleverly?",
        "Möchten Sie ein intelligentes Energiemanagement, das den eigenen Solarstrom clever nutzt?"),
    "When should the project be carried out?": Q("Customer wishes", "one", "homeowner",
        "When would you like to get started?", "Wann möchten Sie loslegen?"),
    "Competing offer received?": Q("Customer wishes", "yesno", "homeowner",
        "Have you already got an offer from another company for this house?",
        "Haben Sie für dieses Haus schon ein Angebot von einer anderen Firma?"),
    "Other customer wishes": Q("Customer wishes", "text", "homeowner",
        "Anything else you'd like us to keep in mind?", "Gibt es sonst noch Wünsche, die wir beachten sollen?"),
    "Customer's date of birth": Q("Customer wishes", "date", "homeowner",
        "For the grid registration — what's your date of birth?", "Für die Netzanmeldung: Wie ist Ihr Geburtsdatum?"),
    # --- building
    "Is the building listed (heritage protection)?": Q("Building", "yesno", "homeowner",
        "Is the house a listed building, under heritage protection?", "Steht das Haus unter Denkmalschutz?"),
    "Ownership": Q("Building", "one", "homeowner",
        "Do you own the house, and do you live in it yourself?", "Gehört Ihnen das Haus, und wohnen Sie selbst darin?"),
    "Property type": Q("Building", "one", "homeowner",
        "What kind of building is it — a detached family house, semi-detached, multi-family…?",
        "Was für ein Gebäude ist es — Einfamilienhaus, Doppelhaushälfte, Mehrfamilienhaus …?"),
    "Can scaffolding be put up?": Q("Building", "yesno", "installer",
        "Can scaffolding go up around the house?", "Kann rund ums Haus ein Gerüst aufgestellt werden?"),
    "More information about the building": Q("Building", "text", "installer",
        "Anything else about the building we should know — access, floors, special features?",
        "Gibt es noch etwas zum Gebäude, das wir wissen sollten — Zugang, Stockwerke, Besonderheiten?"),
    # --- roof
    "Roof pitch": Q("Roof", "number", "installer",
        "Do you know roughly how steep the roof is, in degrees?", "Wissen Sie ungefähr, wie steil das Dach ist, in Grad?"),
    "Tile type": Q("Roof", "one", "installer",
        "What kind of roof tiles are on the house?", "Was für Dachziegel liegen auf dem Haus?"),
    # --- heating + hot water
    "How is hot water supplied?": Q("Heating + hot water", "several", "homeowner",
        "How do you get your hot water at the moment — a tank, a heater under the sink, or both?",
        "Wie bekommen Sie im Moment warmes Wasser — über einen Speicher, einen Durchlauferhitzer oder beides?"),
    "More information about the hot water": Q("Heating + hot water", "text", "homeowner",
        "Anything else about the hot water — how old it is, where it sits?",
        "Noch etwas zum Warmwasser — wie alt die Anlage ist, wo sie steht?"),
    "Is there a solar thermal system?": Q("Heating + hot water", "yesno", "homeowner",
        "Is there a solar thermal system on the roof, for hot water?",
        "Gibt es eine Solarthermieanlage auf dem Dach, für warmes Wasser?"),
    "What are the dimensions of the narrowest and lowest passage on the way to the room where the new heat pump's indoor unit will stand?":
        Q("Heating + hot water", "text", "installer",
          "How wide and how high is the narrowest door or passage on the way to the boiler room?",
          "Wie breit und wie hoch ist die engste Tür oder der engste Durchgang auf dem Weg zum Heizungsraum?"),
    "Anything else noticeable": Q("Heating + hot water", "text", "installer",
        "Anything else you noticed inside, around the heating?", "Ist Ihnen drinnen, rund um die Heizung, noch etwas aufgefallen?"),
    # --- electrical + meter
    "Existing PV system (incl. balcony solar)": Q("Electrical + meter", "yesno", "homeowner",
        "Is there already a solar system, or a balcony solar kit?", "Gibt es schon eine Solaranlage oder ein Balkonkraftwerk?"),
    "Details of the existing system (kWp, inverter type, year installed)": Q("Electrical + meter", "text", "homeowner",
        "What do you know about it — size, inverter, when it went in?",
        "Was wissen Sie darüber — Größe, Wechselrichter, wann sie installiert wurde?"),
    "Meter cabinet replacement": Q("Electrical + meter", "one", "installer",
        "Does the meter cabinet need replacing?", "Muss der Zählerschrank erneuert werden?"),
    "Meter cabinet number": Q("Electrical + meter", "text", "installer",
        "What's the number on the meter cabinet?", "Welche Nummer steht auf dem Zählerschrank?"),
    "Meter number": Q("Electrical + meter", "text", "installer",
        "What's the meter number?", "Wie lautet die Zählernummer?"),
    "Meter location": Q("Electrical + meter", "text", "homeowner",
        "Where is the electricity meter — basement, hallway, outside?", "Wo ist der Stromzähler — im Keller, im Flur, draußen?"),
    "Meters need merging?": Q("Electrical + meter", "yesno", "installer",
        "Are there two meters that should be merged into one?", "Gibt es zwei Zähler, die zusammengelegt werden sollen?"),
    "If meters are merged: both meter numbers": Q("Electrical + meter", "text", "installer",
        "Then I'll need both meter numbers — what are they?", "Dann brauche ich beide Zählernummern — wie lauten sie?"),
    "Meter change needed?": Q("Electrical + meter", "yesno", "installer",
        "Does the meter itself need to be changed?", "Muss der Zähler selbst getauscht werden?"),
    "Apply for a meter?": Q("Electrical + meter", "yesno", "installer",
        "Should we apply for a separate meter for the heat pump?", "Sollen wir einen eigenen Zähler für die Wärmepumpe beantragen?"),
    "Option for reduced grid fees (§ 14a EnWG)": Q("Electrical + meter", "one", "homeowner",
        "For the reduced grid fees, do you prefer module one or module two?",
        "Bei den reduzierten Netzentgelten — lieber Modul eins oder Modul zwei?"),
    "Connection to the control box": Q("Electrical + meter", "one", "installer",
        "Will the control box connect digitally via EEBUS, or with a relay contact?",
        "Wird die Steuerbox digital per EEBUS angeschlossen oder über einen Relaiskontakt?"),
    # --- outdoor
    "How far is the heat pump's location from neighbouring buildings?": Q("Outdoor", "one", "homeowner",
        "Where the heat pump would stand outside — how far is it to the neighbours' house?",
        "Wo die Wärmepumpe draußen stehen soll — wie weit ist es bis zum Nachbarhaus?"),
    "More information about the outdoor area": Q("Outdoor", "text", "homeowner",
        "Anything about the garden or outside area we should know — space, ground, access?",
        "Gibt es etwas zum Garten oder Außenbereich, das wir wissen sollten — Platz, Untergrund, Zugang?"),
}

NOT_SPOKEN = {"Photo quality check"}   # a tick list about the photos themselves: the installer ticks it, nobody says it


def spoken(item: FlatItem) -> bool:
    return item.type not in ("Image",) and item.title not in NOT_SPOKEN


def question(item: FlatItem) -> Q:
    """Known title -> curated question; unknown spoken item -> generic question in its block's topic."""
    if item.title in QUESTIONS:
        return QUESTIONS[item.title]
    kind = {"Radio": "one", "Checkbox": "several"}.get(item.type, "text")
    return Q("Building", kind, "homeowner", f"{item.title.rstrip('?')}?", f"{item.title.rstrip('?')}?")


def bank_for(items: list[FlatItem]) -> dict[str, Q]:
    """Spoken titles present in this checklist, in topic order."""
    titles = []
    for it in items:
        if spoken(it) and it.title not in titles:
            titles.append(it.title)
    return dict(sorted(((t, question(next(i for i in items if i.title == t))) for t in titles),
                       key=lambda kv: TOPICS.index(kv[1].topic)))
