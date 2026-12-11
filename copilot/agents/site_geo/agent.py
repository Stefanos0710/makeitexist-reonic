"""Site/geo agent (owner: Stefano). From the address: roof area, orientation, irradiation (Google Solar API),
property type, distance to neighbouring buildings (HP outdoor item), scaffolding hints, subsidy notes.
Output must still be ItemResult/Flag with evidence type "geo". Cross-check vs. transcript/photos."""
from copilot.agents.base import AgentOutput, VisitContext
from copilot.tracing import observe


@observe(name="site_geo")
def run(ctx: VisitContext) -> AgentOutput:
    raise NotImplementedError
