"""Simulated customer for testing / demoing the 'Before You Leave' assistant without a human on the call.

ElevenLabs plays both sides: our agent (ELEVENLABS_AGENT_ID) with this visit's open questions, and a simulated
homeowner whose knowledge comes from a persona fact sheet (eval/personas/<visit>.md). The resulting conversation
goes through the same path as a real call (turns -> voice notes -> quote-checked extraction -> crosscheck), and can
be rendered to audio with two ElevenLabs voices for the demo / pitch video.

  turns = simulate_call(dynamic_variables, persona)       # ElevenLabs simulate-conversation API
  notes = turns_to_notes(turns)                           # -> ctx.voice_notes
  mp3   = render_audio(turns, "out/media/calls/t1.mp3")   # optional: both voices, one file

Needs an ElevenLabs key with the 'ElevenLabs Agents: write' (convai_write) and 'Text to Speech' permissions."""
from __future__ import annotations

import os
from pathlib import Path

from copilot.tracing import observe

API = "https://api.elevenlabs.io/v1"
PERSONAS = Path("eval/personas")
CUSTOMER_VOICE = os.getenv("ELEVENLABS_CUSTOMER_VOICE_ID", "IuCRvtQGUPyX9oc1FcS8")  # "Olivia", warm + natural
AGENT_VOICE = os.getenv("ELEVENLABS_AGENT_VOICE_ID", "gkzMTGftNvqnHNRByqnX")        # "Corbin", the agent's voice

PERSONA_RULES = """You are role-playing the household at the end of a solar / heat-pump site visit; the consultant has
handed you a tablet with the installer's checklist assistant. Speak naturally and briefly, like a real person
(short sentences, sometimes a filler like "hm" or "well"). Answer ONLY from your fact sheet below. If something is not
in it, say you are not sure. Do not volunteer information before you are asked. Once, at a natural moment, ask what the
whole thing will cost. End politely when the assistant is done.

# Your fact sheet
{facts}"""

GENERIC_FACTS = "You are the homeowner. You know the house well but not technical details; if unsure, say so."


def _key() -> dict:
    return {"xi-api-key": os.environ["ELEVENLABS_API_KEY"]}


def load_persona(visit: str) -> str:
    """eval/personas/<visit>.md (e.g. transcript-1.md) or a generic homeowner."""
    p = PERSONAS / f"{visit}.md"
    return p.read_text(encoding="utf-8") if p.exists() else GENERIC_FACTS


@observe(name="voice.simulated_call")
def simulate_call(dynamic_variables: dict, facts: str, agent_id: str | None = None,
                  max_turns: int = 24, timeout_s: int = 240) -> list[dict]:
    """Run one full simulated call via ElevenLabs agent testing (the old simulate-conversation endpoint was
    removed on 31 Oct 2026): create a simulation test with the homeowner persona + this visit's dynamic variables,
    run it against our agent, poll until done, return [{'role': 'agent'|'user', 'message': str}, ...]."""
    import time

    import httpx

    agent_id = agent_id or os.environ["ELEVENLABS_AGENT_ID"]
    t = httpx.post(f"{API}/convai/agent-testing/create", headers=_key(), timeout=60, json={
        "type": "simulation", "name": f"simulated homeowner · {dynamic_variables.get('visit_name', 'visit')}"[:200],
        "simulation_scenario": PERSONA_RULES.format(facts=facts), "simulation_max_turns": max_turns,
        "success_conditions": ["The assistant asks about the open items and recaps the answers."],
        "dynamic_variables": dynamic_variables, "conversation_initiation_source": "widget"})
    t.raise_for_status()
    run = httpx.post(f"{API}/convai/agents/{agent_id}/run-tests", headers=_key(), timeout=60,
                     json={"tests": [{"test_id": t.json()["id"]}]})
    run.raise_for_status()
    inv = run.json()["id"]
    deadline = time.time() + timeout_s
    while time.time() < deadline:
        r = httpx.get(f"{API}/convai/test-invocations/{inv}", headers=_key(), timeout=60)
        r.raise_for_status()
        tr = (r.json().get("test_runs") or [{}])[0]
        if tr.get("status") not in (None, "pending", "running"):
            return [{"role": "agent" if m.get("role") == "agent" else "user", "message": (m.get("message") or "").strip()}
                    for m in tr.get("agent_responses", []) if (m.get("message") or "").strip()]
        time.sleep(4)
    raise TimeoutError("simulated call did not finish in time")


def turns_to_notes(turns: list[dict]) -> list[str]:
    """Same format as assistant.fetch_conversation: one 'Q: … A: …' voice note per household answer."""
    notes, question = [], ""
    for t in turns:
        if t["role"] == "agent":
            question = t["message"]
        else:
            notes.append(f"Voice assistant call. Q: {question} A: {t['message']}" if question
                         else f"Voice assistant call: {t['message']}")
    return notes


def _strip_id3(mp3: bytes) -> bytes:
    """Drop a leading ID3v2 tag so concatenated TTS clips play back-to-back in every browser."""
    if mp3[:3] == b"ID3" and len(mp3) > 10:
        size = (mp3[6] << 21) | (mp3[7] << 14) | (mp3[8] << 7) | mp3[9]
        return mp3[10 + size:]
    return mp3


@observe(name="voice.render_call_audio")
def render_audio(turns: list[dict], out_path: str | Path, model_id: str = "eleven_multilingual_v2") -> Path:
    """Text-to-speech every turn with the agent's / customer's voice -> one MP3 + <name>.json with the start time
    and duration of every turn (128 kbit/s CBR, so duration = bytes * 8 / 128000), for the synced call player."""
    import json as _json

    import httpx

    out = Path(out_path)
    out.parent.mkdir(parents=True, exist_ok=True)
    chunks, timeline, t = [], [], 0.0
    for turn in turns:
        voice = AGENT_VOICE if turn["role"] == "agent" else CUSTOMER_VOICE
        r = httpx.post(f"{API}/text-to-speech/{voice}", headers=_key(), timeout=120,
                       params={"output_format": "mp3_44100_128"},
                       json={"text": turn["message"], "model_id": model_id})
        r.raise_for_status()
        clip = _strip_id3(r.content)
        dur = len(clip) * 8 / 128000
        chunks.append(clip)
        timeline.append({**turn, "start": round(t, 2), "dur": round(dur, 2)})
        t += dur
    out.write_bytes(b"".join(chunks))
    out.with_suffix(".json").write_text(_json.dumps(timeline, indent=1), encoding="utf-8")
    return out
