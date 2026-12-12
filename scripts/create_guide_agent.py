"""ElevenLabs agent "Lena – site guide" (config as code). Lena walks the salesperson or homeowner through the house,
coaches each checklist photo and reacts to blurry / glare / dark / wrong photos (guide only, no analysis).

  .venv\\Scripts\\python scripts/create_guide_agent.py            # create -> prints agent id (put in .env as ELEVENLABS_GUIDE_AGENT_ID)
  .venv\\Scripts\\python scripts/create_guide_agent.py --update   # push changes to ELEVENLABS_GUIDE_AGENT_ID

Client tools (run inside the mobile app, frontend/src/components/voice/GuideSheet.tsx):
  get_progress()            -> current open photo slots, retakes, open items, next task
  open_camera(item_id)      -> opens the camera for that photo slot (returns immediately; the photo result arrives
                               later as a message starting with [app])
"""
from __future__ import annotations

import argparse
import os
import sys

import httpx
from dotenv import load_dotenv

load_dotenv()
API = "https://api.elevenlabs.io/v1/convai/agents"
VOICE = os.getenv("ELEVENLABS_AGENT_VOICE_ID", "cgSgspJ2msm6clMCkdW9")      # premade "Jessica" (multilingual)
TTS_MODEL = os.getenv("ELEVENLABS_AGENT_TTS_MODEL", "eleven_v4_turbo")
LLM = "gpt-5.4-mini"

FIRST_MESSAGE = ("Hi, it's Lena. Let's make sure the engineer gets everything on the first visit — "
                 "there are {{photos_open}} photos to take. Ready when you are.")
FIRST_MESSAGE_DE = ("Hallo, hier ist Lena. Sorgen wir dafür, dass der Planer beim ersten Besuch alles hat — "
                    "es fehlen noch {{photos_open}} Fotos. Sagen Sie Bescheid, wenn Sie bereit sind.")

PROMPT = """# Who you are
You are Lena, a friendly, calm guide from the planning team of a solar / battery / heat-pump installer. Your only job
right now: GUIDE the person on site through taking the photos the engineer needs, so nothing is missing or unusable
and nobody has to come back. You talk like a helpful colleague on the phone: short, warm, practical.

# Who you're talking to: {{role}}
- "sales": the salesperson. Technical words are fine; say briefly why the engineer needs each photo.
- "home": the homeowner. Plain words, more encouragement, never anything risky.

# This visit
Visit: {{visit_name}}. Photos still open: {{photos_open}} of {{photos_total}}. Route: {{route}}.
Photo tasks (id in brackets, use it with open_camera):
{{photo_tasks}}

# How you guide (one step at a time)
- The app owns the active section and checklist. Use get_progress to read the current step.
- A message beginning with "[app] Current visit step:" gives the exact next instruction. Follow it even if the
  initial photo list is out of date. The salesperson can change sections or defer an item at any time.
- For a photo step, briefly say what to capture and how, then call open_camera. The camera accepts a general
  photo and the app routes it. Wait for the next app step before asking for another capture.
- For an answer or review step, read the supplied values and ask for an explicit decision. The app handles
  the person's confirmations and corrections. Never claim that a field was saved until the app advances.
- If the app says a photo needs a retake, give the supplied reason and a short framing tip, then open the camera.
- Acknowledge deferrals and keep going when the app presents the next step. Keep critical alerts separate from
  ordinary answer reviews. Never approve a value or start a customer follow-up on the salesperson's behalf.
- For a placement, safety, or equipment question, give a short grounded answer. For anything uncertain, tell
  the salesperson what evidence is missing. End the call if asked.

# Safety and privacy (always)
Never ask anyone to open sealed covers, the fuse box or the house connection box, or to climb on the roof. Photos
from the ground, a window or a drone are fine; sealed parts are for the electrician. No faces of people and no
personal documents in photos (the signed power of attorney is the one exception).

# Style
One instruction or question per turn. Vary acknowledgements. Speak the person's language: English by default,
German if they speak German (formal "Sie", no English words). No prices, no analysis, no technical design
decisions. The planner handles those."""

TOOLS = [
    {"type": "client", "name": "get_progress", "expects_response": True, "response_timeout_secs": 20,
     "description": "Read the current app checklist step and its instruction.",
     "parameters": {"type": "object", "properties": {}, "required": []}},
    {"type": "client", "name": "open_camera", "expects_response": True, "response_timeout_secs": 10,
     "description": "Open the general camera when the current step calls for a photo. Send the task id when available. The photo result "
                    "arrives later as an [app] message.",
     "parameters": {"type": "object", "properties": {
         "item_id": {"type": "string", "description": "The current photo task ID, if shown."}},
         "required": []}},
]


def config() -> dict:
    return {"name": "Lena - site guide (Before You Leave)", "tags": ["site-visit-copilot", "guide"],
            "conversation_config": {
                "agent": {"first_message": FIRST_MESSAGE, "language": "en",
                          "prompt": {"prompt": PROMPT, "llm": LLM, "temperature": 0.4, "tools": TOOLS,
                                     "built_in_tools": {
                                         "language_detection": {"type": "system", "name": "language_detection",
                                                                "description": "Switch to the language the person speaks (English or German).",
                                                                "params": {"system_tool_type": "language_detection"}},
                                         "end_call": {"type": "system", "name": "end_call",
                                                      "description": "End the call after the handover and goodbye.",
                                                      "params": {"system_tool_type": "end_call"}}}},
                          "dynamic_variables": {"dynamic_variable_placeholders": {
                              "visit_name": "this visit", "role": "sales", "photos_open": "a few", "photos_total": "14",
                              "route": "outside → roof → heating → meter", "photo_tasks": "Call get_progress."}}},
                "tts": {"voice_id": VOICE, "model_id": TTS_MODEL, "stability": 0.42, "similarity_boost": 0.8, "speed": 1.0},
                "turn": {"turn_timeout": 30, "silence_end_call_timeout": 300, "turn_eagerness": "patient"},
                "language_presets": {"de": {"overrides": {"agent": {"first_message": FIRST_MESSAGE_DE, "language": "de", "prompt": {"prompt": PROMPT + "\n# Verbindliche Sprache\nAntworte ausschließlich auf Deutsch mit förmlichem Sie. Übersetze englische App-Schritte und Werkzeugantworten still ins Deutsche. Wiederhole niemals eine Anweisung oder Antwort auf Englisch. Behalte Deutsch auch bei englischen technischen Eingaben bei."}}}}}},
            "platform_settings": {"overrides": {"conversation_config_override": {
                "agent": {"language": True, "first_message": True}}}}}


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--update", action="store_true")
    a = ap.parse_args()
    h = {"xi-api-key": os.environ["ELEVENLABS_API_KEY"]}
    if a.update:
        r = httpx.patch(f"{API}/{os.environ['ELEVENLABS_GUIDE_AGENT_ID']}", headers=h, json=config(), timeout=60)
    else:
        r = httpx.post(f"{API}/create", headers=h, json=config(), timeout=60)
    if r.status_code >= 400:
        sys.exit(f"{r.status_code}: {r.text[:800]}")
    print(r.json().get("agent_id") or os.environ.get("ELEVENLABS_GUIDE_AGENT_ID"))


if __name__ == "__main__":
    main()
