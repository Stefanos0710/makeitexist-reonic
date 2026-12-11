"""Voice / transcript agent (owner: Harismitha).
1) STT: consultant voice notes (OPENAI_STT_MODEL) -> text segments.
2) Fact extraction: transcript -> ItemResult for conversation items (wishes, timeline, competing offer,
   ownership, listed building, hot water, existing PV, date of birth...). EVERY answer cites segment index + quote.
Tip: chunk the ~30 min transcript, ask per segment group, merge; ignore small talk."""
from copilot.agents.base import AgentOutput, VisitContext
from copilot.tracing import observe


@observe(name="voice")
def transcribe(audio_path: str) -> str:
    raise NotImplementedError


@observe(name="voice")
def run(ctx: VisitContext) -> AgentOutput:
    raise NotImplementedError
