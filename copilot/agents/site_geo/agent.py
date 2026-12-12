"""Site/geo agent (owner: Stefano): the address -> maps_agent pre-visit dossier -> ItemResults with evidence type "geo".

The dossier already applies the "never guess" rules (filled only on settled evidence, otherwise needs_human/missing);
this module only converts its ItemAnswers to the shared contract. not_applicable has no counterpart in Status and is
dropped (the item simply stays untouched for the human)."""
import asyncio

from copilot.agents.base import AgentOutput, VisitContext
from copilot.schema import Evidence, Flag, ItemResult
from copilot.tracing import observe
from maps_agent.dossier import build_dossier


def to_results(dossier, known_ids=None):
    out = []
    for a in dossier["items"]:
        if a["status"] == "not_applicable" or (known_ids is not None and a["item_id"] not in known_ids):
            continue
        v = a["value"]
        out.append(ItemResult(
            item_id=a["item_id"], value=v.get("text") if isinstance(v, dict) else v, status=a["status"],
            confidence=a["confidence"] or 0.0, note=a["note"] or None, source_agent="site_geo",
            evidence=[Evidence(type="geo", quote=f"{e['ref']}: {e['quote']}" if e.get("quote") else e["ref"], source_agent="site_geo")
                      for e in a["evidence"]]))
    return out


@observe(name="site_geo")
def run(ctx: VisitContext) -> AgentOutput:
    if not ctx.address:
        return AgentOutput()
    d = asyncio.run(build_dossier(ctx.address))
    flags = [Flag(level="low", text=f"Maps lookup: {err}") for name, err in d["raw"].get("errors", {}).items()
             if name not in ("model3d", "lod2_3d")]  # 3D extras are not checklist data
    return AgentOutput(items=to_results(d, {i.id for i in ctx.checklist_items}), flags=flags)
