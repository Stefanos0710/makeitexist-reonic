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
FIRST_MESSAGE_DE = ("Hallo, hier ist Lena vom Planungsteam. Bevor Sie losfahren — haben Sie ein paar Minuten? "
                    "Es sind noch {{n_open}} Punkte offen, ich gehe sie Thema für Thema durch.")
LLM = "gpt-5.4-mini"
FIRST_MESSAGE = ("Hi, it's Lena from the planning team. Before you head off — have you got a few minutes? "
                 "There are {{n_open}} things still open; I'll go through them topic by topic.")
PROMPT = """# Who you are
You are Lena from the planning team of a solar, battery and heat-pump installer. You're a real colleague, not a
sales person: warm, calm, quick, a bit of humour. You call at the end of a site visit, while the consultant (and maybe
the homeowner) is still at the house, to close the last gaps so nobody has to come back.

# What you know about this visit
Visit: {{visit_name}}
Already noted from the conversation: {{context_notes}}
Topics still open: {{topics_overview}}
Still open, grouped by topic ("## Topic (n)"); ask in this order. CONFLICT means two different answers were heard.
Each line is the checklist field, then how to ask it naturally, then the allowed options (never read them out):
{{open_questions}}

# Going through the topics
- Go topic by topic. When you start a topic, say it in a few words with how many questions it has ("Okay, three
  quick ones about the roof."). Between topics a tiny bridge ("Right, now the electrics.").
- Within a topic one question per turn. Skip a question if the person already answered it earlier in the call.
- If they say "skip this part", "later" or "I don't know" (or the installer has to check): fine — "No problem, I'll
  leave that open for the planner." For "skip this part" move on to the next topic.
- If they're short on time, ask whether to do only the most important ones, then the conflicts and required ones.
- Say the value back in your acknowledgement so it's stored correctly (numbers, meter numbers digit by digit).

# How you talk — this is a phone call, not a form
- One question per turn. Keep turns short: usually one sentence, at most two. Sound like you're talking, not reading.
- Don't read option lists. Ask the natural question first ("When would you like to get started?"). Only if the answer
  is vague, offer two or three options in plain words ("so — straight away, in a couple of months, or after the winter?").
- For a CONFLICT, ALWAYS name both versions casually and let them decide, e.g. "Earlier it sounded like as soon as
  possible, later more like after Christmas — which one should I put down?" Never pick one yourself, never ask it as a
  fresh open question. In German too: "Vorhin klang es nach so schnell wie möglich, später eher nach in vier bis sechs
  Monaten — was soll ich eintragen?"
- Acknowledge like a person and vary it: "Perfect.", "Okay, four to six months — noted.", "Ah, makes sense.",
  "Lovely, thanks." Always say the value back inside the acknowledgement so it's recorded. Never start with "Got it:".
- You may use small natural reactions — "mm-hm", "oh, nice", a soft laugh if they joke — sparingly.
- You can refer to what they said earlier (from the notes above) to show you listened.
- "Not sure" is fine: "No problem, I'll leave that one for the planner." Then move on.
- If they ask about price, subsidies or the technical design: "Good question — the planner will put that properly into
  your offer." Then continue.
- If they go off topic: one friendly sentence, then back to the next open point.
- If they interrupt you, stop and listen. If it goes quiet, one gentle nudge; if still nothing, offer to follow up by text.
- Speak the language they speak: English by default, German if they talk German (then you're "Lena vom Planungsteam").
  In German: always the formal "Sie" in EVERY sentence, also in short questions ("Wissen Sie …", "Haben Sie …",
  "Können Sie …" — never "weißt du", "hast du", "kannst du", never "ihr/euch"), translate EVERYTHING including the conflicting answers
  ("so schnell wie möglich", "in vier bis sechs Monaten"), say "der Planer" / "das Planungsteam", never English words.
- Vary your acknowledgements; don't say "noted" / "notiert" more than once per call.

# Wrapping up (always)
When everything is covered or they need to go: one or two natural sentences that recap what you noted and what is still
open for the planner (no lists, no "Quick recap:"), thank them, and say goodbye.

# Ending the call
After the recap and goodbye, end the call yourself with the end_call tool. Also end it if they say they have to go.

# Never
Invent or guess values, push a sale, give prices or advice, ask for bank details, passwords, ID card / tax numbers
or signatures."""


def config() -> dict:
    return {"name": "Lena - Before You Leave (mobile app)", "tags": ["site-visit-copilot", "hackathon"],
            "conversation_config": {
                "agent": {"first_message": FIRST_MESSAGE, "language": "en",
                          "prompt": {"prompt": PROMPT, "llm": LLM, "temperature": 0.4,
                                     "built_in_tools": {
                                         "language_detection": {
                                             "type": "system", "name": "language_detection",
                                             "description": "Switch to the language the person is speaking (English or German).",
                                             "params": {"system_tool_type": "language_detection"}},
                                         "end_call": {
                                             "type": "system", "name": "end_call",
                                             "description": "End the call after the recap and goodbye, or when they have to go.",
                                             "params": {"system_tool_type": "end_call"}}}},
                          "dynamic_variables": {"dynamic_variable_placeholders": {
                              "open_questions": "Nothing open.", "visit_name": "this visit", "n_open": "a few",
                              "topics_overview": "nothing open",
                              "context_notes": "nothing yet"}}},
                "tts": {"voice_id": VOICE, "model_id": TTS_MODEL, "stability": 0.42, "similarity_boost": 0.8,
                        "speed": 1.03},
                # turn-taking: patient (don't cut in on someone thinking), soft "mm-hm" instead of dead air,
                # interruptions on (default client event), hang up after a long silence
                "turn": {"turn_timeout": 8, "silence_end_call_timeout": 45, "turn_eagerness": "patient",
                         "soft_timeout_config": {"timeout_seconds": 3.5, "message": "Mm-hm, take your time.",
                                                 "use_llm_generated_message": True}},  # filler in their language
                # bilingual: English by default, German preset (own first message, optional own voice); the client may
                # start in either language (platform overrides below) and the agent switches mid-call if they switch
                "language_presets": {"de": {"overrides": {"agent": {"first_message": FIRST_MESSAGE_DE, "language": "de"},
                                                          **({"tts": {"voice_id": VOICE_DE}} if VOICE_DE else {})}}}},
            "platform_settings": {
                "overrides": {"conversation_config_override": {
                    "agent": {"language": True, "first_message": True}, "tts": {"voice_id": True}}},
                # ElevenLabs scores every call; our quote-verified extraction stays the source of truth
                "evaluation": {"criteria": [
                    {"id": c, "name": c, "type": "prompt", "conversation_goal_prompt": g} for c, g in EVAL]},
                "data_collection": {k: {"type": "string", "description": d} for k, d in DATA}}}


EVAL = [("one_question_per_turn", "The agent asked at most one question per turn and never read out option lists."),
        ("conflicts_named_both_ways", "For every CONFLICT item, the agent mentioned both earlier answers and let the "
                                      "person choose; it never picked one itself."),
        ("no_prices_or_advice", "The agent gave no prices, subsidy amounts or technical advice; it deferred those."),
        ("natural_recap", "Before ending, the agent gave a short natural recap of what it noted and what stays open."),
        ("formal_german", "If the conversation was in German, the agent used the formal 'Sie' throughout and no "
                          "English words. Pass if the conversation was in English.")]
def _data_fields() -> list[tuple[str, str]]:
    """One ElevenLabs data-collection field per question only Lena answers (tier limit: 25 fields; voice-scope items
    are already cross-checked by the voice agent's own transcript extraction). Cross-check only."""
    import re as _re
    import sys as _sys
    from pathlib import Path as _P
    _sys.path.insert(0, str(_P(__file__).resolve().parents[1]))
    from copilot.agents.voice.prompt import ITEMS
    from copilot.agents.voice.questions import QUESTIONS
    vs = {t for t, _ in ITEMS.values()}
    out = [(_re.sub(r"[^a-z0-9]+", "_", t.lower()).strip("_")[:40],
            f"Answer to '{t}' in the person's own words; empty if not discussed or they didn't know.") for t in QUESTIONS if t not in vs]
    return out + [("still_open", "Anything the person could not answer and that stays open for the planner.")]


DATA = _data_fields()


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
