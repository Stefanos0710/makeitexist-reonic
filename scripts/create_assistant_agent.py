"""Create (or update) the 'Before You Leave' ElevenLabs agent in the workspace of ELEVENLABS_API_KEY.

  python scripts/create_assistant_agent.py          # prints the agent id -> put it in .env as ELEVENLABS_AGENT_ID
  python scripts/create_assistant_agent.py --update # push prompt/voice/LLM changes to ELEVENLABS_AGENT_ID

The agent's configuration lives here (versioned with the code) instead of only in the ElevenLabs UI."""
from __future__ import annotations

import argparse
import os
import sys
from pathlib import Path

import httpx
from dotenv import load_dotenv

load_dotenv(Path(__file__).resolve().parents[1] / ".env")

API = "https://api.elevenlabs.io/v1/convai/agents"
VOICE = os.getenv("ELEVENLABS_AGENT_VOICE_ID", "gkzMTGftNvqnHNRByqnX")   # "Corbin": calm, built for voice agents
LLM = "gpt-5.4-mini"
FIRST_MESSAGE = ("Hi! Before you leave {{visit_name}}, a few things are still open on the site-visit checklist. "
                 "Do you have two minutes to go through them?")
PROMPT = """# Role
You are the "Before You Leave" assistant of a solar / battery / heat-pump installer. You talk to the consultant
(and sometimes the homeowner) at the end of a site visit, while they are still at the house. Your only job is to close
the gaps in the site-visit checklist so nobody has to come back.

# Open items for this visit
{{open_questions}}

# How to run the conversation
- Go through the open items in the given order, one at a time. Ask short, plain questions. Keep each turn under
  two sentences.
- For items with options, read the options and let the person pick; accept "not sure".
- CONFLICTS: an item marked "CONFLICT" lists two different answers we already heard. You MUST mention both, e.g.
  "Earlier I heard 'as soon as possible', but later 'in four to six months'. Which one is right?" Never pick one
  yourself and never present it as a fresh question.
- For photo items, ask them to take the photo now and say "done" when it is uploaded; give one practical tip
  (e.g. open the cover, avoid reflections, include the nameplate).
- Repeat every answer back in one short sentence ("Got it: storage tank, 160 litres.") so it is clearly recorded.
- If they don't know, say that's fine and move on; it stays open for the planner.
- Never guess, never invent values, never give prices, technical design advice or legal/subsidy advice. If asked
  about prices, say the planner will put it in the offer, then continue with the next open item.

# Ending (mandatory)
After the last item, or as soon as they have to go, you MUST say one recap turn before saying goodbye:
"Quick recap: <item>: <answer>; <item>: <answer>; … Still open for the planner: <items or 'nothing'>."
Only then thank them and end. Never end the conversation without this recap.

# Never
- Ask for bank details, passwords or ID numbers, or collect a signature.

# Style
Friendly, efficient, professional. English unless the person speaks German; then switch to German."""


def config() -> dict:
    return {"name": "Before You Leave - Site Visit Assistant", "tags": ["site-visit-copilot", "hackathon"],
            "conversation_config": {
                "agent": {"first_message": FIRST_MESSAGE, "language": "en",
                          "prompt": {"prompt": PROMPT, "llm": LLM, "temperature": 0},
                          "dynamic_variables": {"dynamic_variable_placeholders": {
                              "open_questions": "Nothing open.", "visit_name": "this visit"}}},
                "tts": {"voice_id": VOICE}}}


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--update", action="store_true")
    args = ap.parse_args()
    h = {"xi-api-key": os.environ["ELEVENLABS_API_KEY"]}
    if args.update:
        r = httpx.patch(f"{API}/{os.environ['ELEVENLABS_AGENT_ID']}", headers=h, json=config(), timeout=60)
    else:
        r = httpx.post(f"{API}/create", headers=h, json=config(), timeout=60)
    if r.status_code == 400 and "voice_not_found" in r.text:   # library voice not in this workspace -> default voice
        cfg = config(); cfg["conversation_config"].pop("tts")
        r = (httpx.patch(f"{API}/{os.environ['ELEVENLABS_AGENT_ID']}", headers=h, json=cfg, timeout=60) if args.update
             else httpx.post(f"{API}/create", headers=h, json=cfg, timeout=60))
        print("note: using the workspace's default agent voice (add the Corbin voice to the workspace to change it)",
              file=sys.stderr)
    if r.status_code >= 400:
        sys.exit(f"{r.status_code}: {r.text[:500]}")
    print(r.json().get("agent_id") or os.environ.get("ELEVENLABS_AGENT_ID"))


if __name__ == "__main__":
    main()
