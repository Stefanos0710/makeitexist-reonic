# Simulated customers (fact sheets)

One file per visit (`<visit>.md`, e.g. `transcript-1.md`): what the simulated household knows when the
"Before You Leave" assistant calls. Used by `copilot/agents/voice/simulate.py` (ElevenLabs simulate-conversation).
Consistent with the transcript; anything the transcript left open is decided here (fictional) so we know the
right answer in advance and can check that the checklist ends up with it.
