"""Roof agent (owner: Benno; 3D roof / angle part: Harismitha). Checklist items: Tile type (Radio), Roof pitch (Freetext), roof surface photos
(to cover / not to cover), roof tile photo. Flags: asbestos (corrugated fibre cement!), obstacles (chimney,
skylight, dormer, dish), existing PV / solar thermal on the roof.
3D / angle estimation (Harismitha) fills Roof pitch - first make Tile type + asbestos flag work."""
from copilot.agents.base import AgentOutput, VisitContext
from copilot.tracing import observe


@observe(name="roof")
def run(ctx: VisitContext) -> AgentOutput:
    raise NotImplementedError
