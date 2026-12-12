"""Extraction step: transcript + voice notes -> TranscriptFacts (one structured-output LLM call per chunk).

- Segments are numbered [0..n) over transcript segments first, then voice notes (one segment per note).
- Long conversations are cut into overlapping chunks that run in parallel; facts from the overlap are de-duplicated
  later by agent.decide().
- With COPILOT_CACHE=1, extraction results are reused from out/cache/voice. Offline mode only reads explicitly enabled cached results."""
from __future__ import annotations

import hashlib
import json
import os
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from pathlib import Path

from copilot.agents.voice.prompt import ITEMS, PROMPT_VERSION, SYSTEM, USER
from copilot.agents.voice.schema import TranscriptFact, TranscriptFacts
from copilot.checklist import FlatItem
from copilot.tracing import MODEL, observe

CACHE = Path("out/cache/voice")
CHUNK_SEGMENTS = int(os.getenv("VOICE_CHUNK_SEGMENTS", "60"))
OVERLAP = 4


@dataclass
class Segment:
    index: int            # global index shown to the model as [n]
    kind: str             # "transcript" | "voice_note"
    source_index: int     # index inside the transcript, or voice-note number
    speaker: str
    time_seconds: float | None
    text: str


def build_segments(transcript: dict | None, voice_notes: list[str]) -> list[Segment]:
    segs: list[Segment] = []
    for i, s in enumerate((transcript or {}).get("segments", []) or []):
        text = (s.get("text") or "").strip()
        if text:
            segs.append(Segment(len(segs), "transcript", i, str(s.get("speaker", "?")), s.get("timeSeconds"), text))
    for i, note in enumerate(voice_notes):
        if note.strip():
            segs.append(Segment(len(segs), "voice_note", i, "Consultant (voice note)", None, note.strip()))
    return segs


def _fmt(s: Segment) -> str:
    t = f"{int(s.time_seconds) // 60:02d}:{int(s.time_seconds) % 60:02d} " if s.time_seconds is not None else ""
    return f"[{s.index}] {t}{s.speaker}: {s.text}"


def catalogue(items: list[FlatItem]) -> str:
    lines = []
    titles = {i.title: i for i in items}
    for key, (title, hint) in ITEMS.items():
        it = titles.get(title)
        if it is None:
            continue
        opts = " / ".join(o for o in it.options if o) if it.type in ("Radio", "Checkbox") else f"free text ({it.type})"
        lines.append(f"- {key}: {title} | {opts} | {hint}")
    return "\n".join(lines)


def chunks(segs: list[Segment], size: int = CHUNK_SEGMENTS, overlap: int = OVERLAP) -> list[list[Segment]]:
    if len(segs) <= size:
        return [segs] if segs else []
    out, start = [], 0
    while start < len(segs):
        out.append(segs[start:start + size])
        if start + size >= len(segs):
            break
        start += size - overlap
    return out


@observe(name="voice.extract", as_type="generation")
def extract_chunk(system: str, user: str) -> TranscriptFacts:
    from copilot.tracing import openai

    client = openai.OpenAI()
    resp = client.chat.completions.parse(
        model=MODEL,
        messages=[{"role": "system", "content": system}, {"role": "user", "content": user}],
        response_format=TranscriptFacts,
    )
    return resp.choices[0].message.parsed or TranscriptFacts(facts=[])


def offline() -> bool:
    return os.getenv("VOICE_OFFLINE") == "1" or not os.getenv("OPENAI_API_KEY")


LANGFUSE_PROMPT = os.getenv("VOICE_PROMPT_NAME", "voice-extract")
LANGFUSE_LABEL = os.getenv("VOICE_PROMPT_LABEL", "production")


def system_prompt(items: list[FlatItem]) -> tuple[str, str]:
    """The extraction prompt is managed in Langfuse (name `voice-extract`, label `production`) so it can be edited,
    versioned and A/B-evaluated in the Langfuse UI. Falls back to the in-repo SYSTEM prompt (no keys / not pushed).
    Returns (prompt text, version tag used in traces, dataset runs and the cache key)."""
    cat = catalogue(items)
    if offline():
        return SYSTEM.format(catalogue=cat), f"local-{PROMPT_VERSION}"
    try:
        from copilot.tracing import get_client

        lf = get_client()
        if lf is not None:
            p = lf.get_prompt(LANGFUSE_PROMPT, label=LANGFUSE_LABEL, cache_ttl_seconds=300)
            return p.compile(catalogue=cat), f"langfuse-v{p.version}"
    except Exception:  # noqa: BLE001  prompt not pushed yet / Langfuse down -> local prompt
        pass
    return SYSTEM.format(catalogue=cat), f"local-{PROMPT_VERSION}"


def extract_all(segs: list[Segment], items: list[FlatItem], use_cache: bool | None = None) -> list[TranscriptFact]:
    if use_cache is None:
        use_cache = os.getenv("COPILOT_CACHE") == "1"
    system, _ = system_prompt(items)
    jobs = []
    for ch in chunks(segs):
        user = USER.format(first=ch[0].index, last=ch[-1].index, total=len(segs),
                           segments="\n".join(_fmt(s) for s in ch))
        key = hashlib.sha256(f"{MODEL}|{PROMPT_VERSION}|{system}|{user}".encode()).hexdigest()[:24]
        jobs.append((system, user, CACHE / f"{key}.json"))

    def one(job) -> list[TranscriptFact]:
        system_, user_, cache = job
        if use_cache and cache.exists():
            return TranscriptFacts(**json.loads(cache.read_text(encoding="utf-8"))).facts
        if offline():
            return []
        facts = extract_chunk(system_, user_)
        if use_cache:
            cache.parent.mkdir(parents=True, exist_ok=True)
            cache.write_text(facts.model_dump_json(indent=1), encoding="utf-8")
        return facts.facts

    with ThreadPoolExecutor(max_workers=6) as ex:
        return [f for fs in ex.map(one, jobs) for f in fs]
