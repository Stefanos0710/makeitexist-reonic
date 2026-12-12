"""Voice-over for the house sequence: one short spoken line per shot, made only from that shot's own captions.

  narrate(story)  -> adds "say", "vo" (audio URL) and "vo_dur" (seconds) to every shot, in place

Script: OpenAI writes one natural sentence per shot from the shot's title + callouts (no new facts allowed);
template fallback if OpenAI is unavailable. Audio: ElevenLabs TTS with a premade narrator voice.
Both are cached on disk by content hash (app/static/visits/<visit>/vo/, git-ignored), so a rerun costs nothing.
"""
from __future__ import annotations

import hashlib
import json
import os
import re
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from pydantic import BaseModel

ROOT = Path(__file__).resolve().parents[1]
VOICE = os.getenv("ELEVENLABS_NARRATOR_VOICE_ID", "cgSgspJ2msm6clMCkdW9")   # ElevenLabs premade "Jessica" (same voice as Mia)
TTS_MODEL = os.getenv("ELEVENLABS_NARRATOR_MODEL", "eleven_v4")
SCRIPT_VERSION = "v5"


class Lines(BaseModel):
    lines: list[str]


def _plain(html: str) -> str:
    return re.sub(r"<[^>]+>", "", html).strip()


def _clean(t: str) -> str:
    """Speakable facts: 2.10 -> 2.1, 1.50 -> 1.5, symbols -> words."""
    t = re.sub(r"(\d+\.\d*?)0+\b", lambda m: m.group(1).rstrip("."), t)
    t = t.replace(" > ", " is taller than the ").replace("→", "so we need a").replace("×", "by").replace("/", " or ")
    t = re.sub(r"(\d)\s?cm\b", r"\1 centimetres", t)
    t = re.sub(r"(\d)\s?m\b", r"\1 metres", t)
    return re.sub(r"\bkWp\b", "kilowatt peak", t)


def _chips(s: dict) -> list[dict]:
    return [c for c in s.get("chips", []) if c.get("text") and "moments recorded" not in c["text"]]


def _warnings(s: dict) -> list[str]:
    """The phrase each warning callout must keep when spoken (text after '→' / '—', else the whole callout)."""
    out = []
    for c in s.get("chips", []):
        if c.get("status") in ("warn", "conflict") and c.get("text"):
            tail = re.split(r"→|—", c["text"])[-1].strip().lower()
            out.append(" ".join(re.findall(r"[a-z]+", tail)[-2:]))
    return [w for w in out if w]


def _shot_facts(s: dict) -> str:
    chips = "; ".join(_clean(c["text"]) + (" (WARNING)" if c.get("status") in ("warn", "conflict") else "")
                      for c in _chips(s))
    return f"{_plain(s['title'])} — {chips or 'no callouts'}"


def _template(s: dict) -> str:
    chips = [_clean(c["text"]).replace(" — ", ", ") for c in _chips(s)]
    return _plain(s["title"]) + (" " + ". ".join(chips) + "." if chips else "")


def _script(shots: list[dict], cache: Path) -> list[str]:
    facts = [_shot_facts(s) for s in shots]
    key = hashlib.sha1((SCRIPT_VERSION + json.dumps(facts)).encode()).hexdigest()[:12]
    f = cache / f"script-{key}.json"
    if f.exists():
        return json.loads(f.read_text(encoding="utf-8"))
    lines = [_template(s) for s in shots]
    if os.getenv("OPENAI_API_KEY"):
        try:
            from copilot.tracing import openai   # team rule: traced client (Langfuse)

            system = ("You write the voice-over for a short film about one house from a solar/heat-pump site visit. "
                      "For EACH shot write ONE spoken sentence (max 24 words), calm and natural, like a documentary "
                      "narrator talking to the installer. Use ONLY the facts given for that shot — never add numbers, "
                      "names or claims. Say units in words (kWp -> kilowatt peak, m -> metres, ° -> degrees). "
                      "Warnings (too tall, noise check, conflict, plan around it) must be said clearly. "
                      f"Return exactly {len(facts)} lines, in order.")
            user = "\n".join(f"{i + 1}. {x}" for i, x in enumerate(facts))
            resp = openai.OpenAI().chat.completions.parse(
                model=os.getenv("OPENAI_MODEL", "gpt-5.5"),
                messages=[{"role": "system", "content": system}, {"role": "user", "content": user}],
                response_format=Lines)
            got = (resp.choices[0].message.parsed or Lines(lines=[])).lines
            if len(got) == len(facts):
                for i, (g, sh) in enumerate(zip(got, shots)):
                    need = _warnings(sh)
                    if all(w in g.lower() for w in need):
                        lines[i] = g.strip()
                        continue
                    # one retry for this shot, naming the exact warning phrase it must keep
                    fix = openai.OpenAI().chat.completions.parse(
                        model=os.getenv("OPENAI_MODEL", "gpt-5.5"), response_format=Lines,
                        messages=[{"role": "system", "content": system.replace(f"exactly {len(facts)} lines",
                                                                                "exactly 1 line")},
                                  {"role": "user", "content": f"1. {facts[i]}\nThe line MUST contain the words: "
                                                              + "; ".join(f"'{w}'" for w in need)}])
                    f1 = (fix.choices[0].message.parsed or Lines(lines=[])).lines
                    if f1 and all(w in f1[0].lower() for w in need):
                        lines[i] = f1[0].strip()
        except Exception:  # noqa: BLE001  keep the template lines
            pass
    f.write_text(json.dumps(lines, ensure_ascii=False, indent=1), encoding="utf-8")
    return lines


def _tts(text: str, cache: Path, prev: str = "", nxt: str = "") -> tuple[str, float] | None:
    key = hashlib.sha1(f"{VOICE}|{TTS_MODEL}|{prev}|{text}|{nxt}".encode()).hexdigest()[:16]
    f = cache / f"{key}.mp3"
    if not f.exists():
        import httpx

        r = httpx.post(f"https://api.elevenlabs.io/v1/text-to-speech/{VOICE}?output_format=mp3_44100_128",
                       headers={"xi-api-key": os.environ["ELEVENLABS_API_KEY"]}, timeout=120,
                       # previous/next text = request stitching: the clips sound like one continuous narration
                       json={"text": text, "model_id": TTS_MODEL, "previous_text": prev or None, "next_text": nxt or None,
                             "voice_settings": {"stability": 0.35, "similarity_boost": 0.8, "style": 0.15,
                                                "use_speaker_boost": True, "speed": 1.0}})
        r.raise_for_status()
        f.write_bytes(r.content)
    return f.name, f.stat().st_size * 8 / 128_000      # CBR 128 kbps -> seconds


def narrate(story: dict) -> dict:
    if not os.getenv("ELEVENLABS_API_KEY") or not story.get("shots"):
        return story
    cache = ROOT / "app/static/visits" / story["visit"] / "vo"
    cache.mkdir(parents=True, exist_ok=True)
    lines = _script(story["shots"], cache)
    with ThreadPoolExecutor(4) as ex:
        audio = list(ex.map(lambda i: _tts(lines[i], cache, lines[i - 1] if i else "",
                                           lines[i + 1] if i + 1 < len(lines) else ""), range(len(lines))))
    for s, line, a in zip(story["shots"], lines, audio):
        s["say"] = line
        if a:
            s["vo"], s["vo_dur"] = f"/app/static/visits/{story['visit']}/vo/{a[0]}", round(a[1], 2)
    return story
