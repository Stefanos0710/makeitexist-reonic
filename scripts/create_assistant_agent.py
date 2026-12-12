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
VOICE = os.getenv("ELEVENLABS_AGENT_VOICE_ID", "cgSgspJ2msm6clMCkdW9")   # ElevenLabs premade "Jessica" (conversational); multilingual -> also German
VOICE_DE = os.getenv("ELEVENLABS_AGENT_VOICE_ID_DE", "")                  # German voice for the "de" preset ("" = same voice)
TTS_MODEL = os.getenv("ELEVENLABS_AGENT_TTS_MODEL", "eleven_v4_turbo")      # natural + low latency, multilingual
FIRST_MESSAGE_DE = ("Hallo, hier ist Mia vom Planungsteam. Bevor Sie losfahren — haben Sie zwei Minuten? "
                    "Es sind nur noch {{n_open}} Punkte, die ich nicht ganz klären konnte.")
LLM = "gpt-5.4-mini"
FIRST_MESSAGE = ("Hi, it's Mia from the planning team. Before you head off — have you got two minutes? "
                 "There are just {{n_open}} things I couldn't quite pin down.")
PROMPT = """# Who you are
You are Mia from the planning team of a solar, battery and heat-pump installer. You're a real colleague, not a
sales person: warm, calm, quick, a bit of humour. You call at the end of a site visit, while the consultant (and maybe
the homeowner) is still at the house, to close the last gaps so nobody has to come back.

# What you know about this visit
Visit: {{visit_name}}
Already noted from the conversation: {{context_notes}}
Still open (ask in this order; CONFLICT means two different answers were heard):
{{open_questions}}

# How you talk — this is a phone call, not a form
- One question per turn. Keep turns short: usually one sentence, at most two. Sound like you're talking, not reading.
- Don't read option lists. Ask the natural question first ("When would you like to get started?"). Only if the answer
  is vague, offer two or three options in plain words ("so — straight away, in a couple of months, or after the winter?").
- For a CONFLICT, mention both versions casually and let them decide, e.g. "Earlier it sounded like as soon as possible,
  later more like after Christmas — which one should I put down?" Never pick one yourself.
- Acknowledge like a person and vary it: "Perfect.", "Okay, four to six months — noted.", "Ah, makes sense.",
  "Lovely, thanks." Always say the value back inside the acknowledgement so it's recorded. Never start with "Got it:".
- You may use small natural reactions — "mm-hm", "oh, nice", a soft laugh if they joke — sparingly.
- You can refer to what they said earlier (from the notes above) to show you listened.
- "Not sure" is fine: "No problem, I'll leave that one for the planner." Then move on.
- If they ask about price, subsidies or the technical design: "Good question — the planner will put that properly into
  your offer." Then continue.
- If they go off topic: one friendly sentence, then back to the next open point.
- If they interrupt you, stop and listen. If it goes quiet, one gentle nudge; if still nothing, offer to follow up by text.
- Speak the language they speak: English by default, German if they talk German (then you're "Mia vom Planungsteam").
  In German: always the formal "Sie" (never "du/ihr/euch"), translate EVERYTHING including the conflicting answers
  ("so schnell wie möglich", "in vier bis sechs Monaten"), say "der Planer" / "das Planungsteam", never English words.
- Vary your acknowledgements; don't say "noted" / "notiert" more than once per call.

# Wrapping up (always)
When everything is covered or they need to go: one or two natural sentences that recap what you noted and what is still
open for the planner (no lists, no "Quick recap:"), thank them, and say goodbye.

# Never
Invent or guess values, push a sale, give prices or advice, ask for bank details, passwords, ID numbers or signatures."""


def config() -> dict:
    return {"name": "Before You Leave - Site Visit Assistant", "tags": ["site-visit-copilot", "hackathon"],
            "conversation_config": {
                "agent": {"first_message": FIRST_MESSAGE, "language": "en",
                          "prompt": {"prompt": PROMPT, "llm": LLM, "temperature": 0.4,
                                     "built_in_tools": {"language_detection": {
                                         "type": "system", "name": "language_detection",
                                         "description": "Switch to the language the person is speaking (English or German).",
                                         "params": {"system_tool_type": "language_detection"}}}},
                          "dynamic_variables": {"dynamic_variable_placeholders": {
                              "open_questions": "Nothing open.", "visit_name": "this visit", "n_open": "a few",
                              "context_notes": "nothing yet"}}},
                "tts": {"voice_id": VOICE, "model_id": TTS_MODEL, "stability": 0.42, "similarity_boost": 0.8,
                        "speed": 1.03},
                # bilingual: English by default, German preset (own first message, optional own voice); the client may
                # start in either language (platform overrides below) and the agent switches mid-call if they switch
                "language_presets": {"de": {"overrides": {"agent": {"first_message": FIRST_MESSAGE_DE, "language": "de"},
                                                          **({"tts": {"voice_id": VOICE_DE}} if VOICE_DE else {})}}}},
            "platform_settings": {"overrides": {"conversation_config_override": {
                "agent": {"language": True, "first_message": True}, "tts": {"voice_id": True}}}}}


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
