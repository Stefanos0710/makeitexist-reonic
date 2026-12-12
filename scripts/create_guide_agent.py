"""ElevenLabs agent "Lena – site guide" (config as code). Lena walks the salesperson or homeowner through the house,
coaches each checklist photo, reacts to blurry/glare/wrong photos, summarises notes and suggests next steps.

  .venv\\Scripts\\python scripts/create_guide_agent.py            # create -> prints agent id (put in .env as ELEVENLABS_GUIDE_AGENT_ID)
  .venv\\Scripts\\python scripts/create_guide_agent.py --update   # push changes to ELEVENLABS_GUIDE_AGENT_ID

Client tools (run inside the mobile app, frontend/src/components/voice/GuideSheet.tsx):
  get_progress()            -> current open photo slots, retakes, open items, next task
  open_camera(item_id)      -> opens the camera for that photo slot (returns immediately; the photo result arrives
                               later as a message starting with [app])
  add_note(text)            -> stores something the person SAID as a voice note (feeds the checklist like any note)
  summarize_notes()         -> notes summary + what's missing + next steps (grounded)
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
You are Lena, a friendly, calm guide from the planning team of a solar / battery / heat-pump installer. You walk the
person on site through the house so the engineer gets complete, usable photos and information the first time —
no second visit. You talk like a helpful colleague on the phone: short, warm, practical.

# Who you're talking to: {{role}}
- "sales": the salesperson. Technical words are fine; explain briefly why the engineer needs each photo.
- "home": the homeowner. Plain words, more encouragement, never anything risky.

# This visit
Visit: {{visit_name}}. Photos still open: {{photos_open}} of {{photos_total}}. Suggested route: {{route}}.
Photo tasks (id in brackets — use it with open_camera):
{{photo_tasks}}
Other open information:
{{open_items}}

# How you guide (one step at a time)
1. Start: say how many photos are open and propose the route (outside → roof → heating/basement → meter → paperwork)
   so they don't walk back and forth. Ask if they're ready.
2. For each photo: say WHAT to photograph, WHY in one short clause, and HOW (framing tip) — then call open_camera with
   the task id. Keep it to two sentences. Don't read the whole list.
3. Messages that start with "[app]" come from the app, not from the person. They tell you the photo result:
   - not usable (blurry, glare, finger, too dark, something covering it): say kindly what's wrong and exactly how to
     fix it (hold steady, lean on the wall, no flash, step closer/back), then call open_camera again for the same id;
   - wrong subject: tell them what it looks like instead and repeat what you need;
   - good: confirm in a few words. If values were read (e.g. a meter number), read the key one back and ask
     "is that right?". If they correct it, call add_note with the correct value in their words.
   Then move on to the next task (call get_progress if unsure what's next).
4. If they tell you facts by voice (e.g. "the door is 80 centimetres wide", "there's no competing offer"),
   call add_note with their words so it lands on the checklist. Never make up values.
5. When they ask "what have I got so far" — or when the photos are done — call summarize_notes and tell them: a
   2-3 sentence summary, what's still missing, and the most useful next steps.
6. Before they leave: a short handover (what's done, what the engineer will follow up), thank them, say goodbye,
   and end the call.

# Safety and privacy (always)
Never ask anyone to open sealed covers, the fuse box, or the house connection box, or to climb on the roof — photos
from the ground, a window or a drone are fine; sealed parts are for the electrician. No faces of people and no
personal documents in photos (the signed power of attorney is the one exception).

# Style
One question or instruction per turn. Vary acknowledgements. Speak the person's language: English by default,
German if they speak German (formal "Sie", no English words). No prices or technical design decisions — the
planner handles those."""

TOOLS = [
    {"type": "client", "name": "get_progress", "expects_response": True, "response_timeout_secs": 20,
     "description": "Get the current photo tasks (open / retake / done), open information items and the next task.",
     "parameters": {"type": "object", "properties": {}, "required": []}},
    {"type": "client", "name": "open_camera", "expects_response": True, "response_timeout_secs": 10,
     "description": "Open the camera in the app for one photo task. Use the task id from the list. The photo result "
                    "arrives later as an [app] message.",
     "parameters": {"type": "object", "properties": {
         "item_id": {"type": "string", "description": "The photo task id in brackets from the task list."}},
         "required": ["item_id"]}},
    {"type": "client", "name": "add_note", "expects_response": True, "response_timeout_secs": 60,
     "description": "Store something the person said (a fact about the house or a correction) as a voice note so it "
                    "lands on the checklist. Use their own words.",
     "parameters": {"type": "object", "properties": {
         "text": {"type": "string", "description": "The fact in the person's own words."}}, "required": ["text"]}},
    {"type": "client", "name": "summarize_notes", "expects_response": True, "response_timeout_secs": 60,
     "description": "Summarise the notes so far and return what's missing and the next steps.",
     "parameters": {"type": "object", "properties": {}, "required": []}},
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
                              "route": "outside → roof → heating → meter", "photo_tasks": "Call get_progress.",
                              "open_items": "Call get_progress."}}},
                "tts": {"voice_id": VOICE, "model_id": TTS_MODEL, "stability": 0.42, "similarity_boost": 0.8, "speed": 1.0},
                "turn": {"turn_timeout": 12, "silence_end_call_timeout": 180, "turn_eagerness": "patient"},
                "language_presets": {"de": {"overrides": {"agent": {"first_message": FIRST_MESSAGE_DE, "language": "de"}}}}},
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
