"""Voice / transcript agent (owner: Harismitha).

Pipeline (each step testable, no giant prompt):
  1. sources      transcript segments + voice-note strings -> numbered sources
  2. extract      LLM (structured output), per chunk of segments: item, values, source index, VERBATIM quote, confidence.
                  Cached in out/cache/voice/. VOICE_OFFLINE=1 (or no API key) reads copilot/agents/voice/fixtures/.
  3. validate     pure Python: quote really occurs in the cited source (else needs_human), option text valid,
                  confidence gate 0.70 (below: value None, needs_human, note names candidates)
  4. flags        listed_building (high), competing_offer (medium)
Never invents: item not mentioned -> no ItemResult. Same answer fills EVERY checklist id that shares the title.
Regenerate fixtures (live model): python -m copilot.agents.voice.agent <transcript.json | case dir> ...
"""
from __future__ import annotations

import hashlib
import json
import os
import re
import sys
from pathlib import Path

from pydantic import BaseModel

from copilot.agents.base import AgentOutput, VisitContext
from copilot.checklist import FlatItem
from copilot.schema import CONFIDENCE_GATE, Evidence, Flag, ItemResult
from copilot.tracing import MODEL, observe

CACHE = Path("out/cache/voice")
FIXTURES = Path(__file__).parent / "fixtures"
CHUNK, OVERLAP = 120, 10   # segments per LLM call / shared context between calls

# conversation-owned checklist items (by title; titles repeat across blocks -> every id gets the answer)
TITLES = [
    "Desired system size in kWp", "Does the customer want smart energy management?", "When should the project be carried out?",
    "Competing offer received?", "Other customer wishes", "Is the building listed (heritage protection)?", "Ownership",
    "Can scaffolding be put up?", "More information about the building", "Property type",
    "How is hot water supplied?", "Is there a solar thermal system?", "More information about the hot water",
    "What are the dimensions of the narrowest and lowest passage on the way to the room where the new heat pump's indoor unit will stand?",
    "Existing PV system (incl. balcony solar)", "Details of the existing system (kWp, inverter type, year installed)",
    "Customer's date of birth",
]

SYSTEM = """You fill an installer's site-visit checklist (PV + heat pump) from a conversation between a consultant and a homeowner.
The transcript is speaker-diarised without roles (English or German); infer who is the homeowner. Lines look like "[12] Speaker 1: text".
For every checklist item below that the conversation ACTUALLY answers, return one extraction:
- item: the exact item title.
- values: Radio -> exactly one option, copied character for character from the option list. Checkbox -> one or more options, copied exactly.
  Freetext -> one short string (dates of birth as spoken, e.g. 14.03.1971; other free text: a faithful short summary, no extra facts).
- segment: the number in [ ] of the ONE line that best supports the answer.
- quote: an EXACT contiguous substring of that line (copy, do not paraphrase, do not translate, do not fix typos), max ~200 chars.
- confidence 0-1: >=0.9 explicit statement; 0.7-0.9 clear but indirect; <0.7 hedged, ambiguous or the speakers disagree.
- candidates: if unsure, the other plausible option texts (else empty).
Rules: never guess or use outside knowledge; small talk, the consultant's own suggestions and hypotheticals are not answers
(only what the homeowner confirms). If the homeowner corrects himself, use the final statement. If an item is not discussed, omit it.
If an item has several valid answers over the conversation, return only the best-supported one."""


class Extraction(BaseModel):
    item: str
    values: list[str]
    segment: int
    quote: str
    confidence: float
    candidates: list[str]


class Extractions(BaseModel):
    extractions: list[Extraction]


# ---------------------------------------------------------------- step 1: sources
def build_sources(ctx: VisitContext) -> list[dict]:
    """Transcript segments first (index = segment index), voice notes after. {kind, idx, speaker, text}"""
    src = [{"kind": "transcript", "idx": i, "speaker": s.get("speaker", ""), "text": s.get("text", "")}
           for i, s in enumerate((ctx.transcript or {}).get("segments", []))]
    src += [{"kind": "voice_note", "idx": j, "speaker": "Consultant voice note", "text": t}
            for j, t in enumerate(ctx.voice_notes) if t and t.strip()]
    return src


def source_key(sources: list[dict]) -> str:
    return hashlib.sha1(json.dumps([[s["kind"], s["speaker"], s["text"]] for s in sources], ensure_ascii=False).encode()).hexdigest()[:12]


# ---------------------------------------------------------------- step 2: LLM extraction
def items_spec(items: list[FlatItem]) -> str:
    seen, lines = set(), []
    for it in items:
        if it.title in TITLES and it.title not in seen:
            seen.add(it.title)
            opts = f"; options: {' | '.join(it.options)}" if it.type != "Freetext" else ""
            lines.append(f'- "{it.title}" ({it.type}{opts})')
    return "\n".join(lines)


def offline() -> bool:
    return os.getenv("VOICE_OFFLINE") == "1" or not os.getenv("OPENAI_API_KEY")


def _call_llm(sources: list[dict], lo: int, hi: int, spec: str) -> list[Extraction]:
    from copilot.tracing import openai
    text = "\n".join(f"[{i}] {s['speaker']}: {s['text']}" for i, s in enumerate(sources[lo:hi], lo))
    effort = os.getenv("OPENAI_VOICE_EFFORT") or None
    resp = openai.OpenAI().responses.parse(
        model=MODEL, instructions=SYSTEM + "\n\nChecklist items:\n" + spec,
        input=[{"role": "user", "content": "Conversation:\n" + text}], text_format=Extractions,
        **({"reasoning": {"effort": effort}} if effort else {}))
    if resp.output_parsed is None:
        raise ValueError(f"no parsed output (status={getattr(resp, 'status', '?')})")
    return resp.output_parsed.extractions


def merge_chunks(all_ex: list[Extraction]) -> list[Extraction]:
    """Same item from overlapping/other chunks: keep the most confident, later segment wins ties (people correct themselves)."""
    best: dict[str, Extraction] = {}
    for e in all_ex:
        cur = best.get(e.item)
        if cur is None or (e.confidence, e.segment) >= (cur.confidence, cur.segment):
            best[e.item] = e
    return list(best.values())


@observe(name="voice.extract", as_type="generation")
def extract(sources: list[dict], items: list[FlatItem], use_cache: bool = True) -> list[Extraction]:
    key = source_key(sources)
    if offline():
        f = FIXTURES / f"{key}.json"
        return [Extraction(**e) for e in json.loads(f.read_text("utf-8"))["extractions"]] if f.exists() else []
    cache = CACHE / f"{MODEL}-{hashlib.sha1((SYSTEM + items_spec(items)).encode()).hexdigest()[:8]}" / f"{key}.json"
    if use_cache and cache.exists():
        return [Extraction(**e) for e in json.loads(cache.read_text("utf-8"))["extractions"]]
    spec, step, out, lo = items_spec(items), CHUNK - OVERLAP, [], 0
    while lo < len(sources):
        out += _call_llm(sources, lo, min(lo + CHUNK, len(sources)), spec)
        if lo + CHUNK >= len(sources):
            break
        lo += step
    out = merge_chunks(out)
    cache.parent.mkdir(parents=True, exist_ok=True)
    cache.write_text(json.dumps({"extractions": [e.model_dump() for e in out]}, indent=1, ensure_ascii=False), "utf-8")
    return out


# ---------------------------------------------------------------- step 3: pure-Python validation
def _norm(s: str) -> str:
    return re.sub(r"\s+", " ", s.replace("’", "'").replace("“", '"').replace("”", '"')).strip().lower()


def quote_in(quote: str, text: str) -> bool:
    return bool(quote.strip()) and _norm(quote) in _norm(text)


def valid_values(item: FlatItem, values: list[str]) -> list[str] | str | None:
    """Option-text validation. Radio -> str, Checkbox -> list[str] (invalid parts dropped), Freetext -> str. None = unusable."""
    values = [v.strip() for v in values if v and v.strip()]
    if item.type == "Freetext":
        return " ".join(values) or None
    canon = {_norm(o): o for o in item.options}
    ok = list(dict.fromkeys(canon[_norm(v)] for v in values if _norm(v) in canon))
    if item.type == "Radio":
        return ok[0] if len(ok) == 1 and len(values) == 1 else None
    return ok or None


def validate(extractions: list[Extraction], sources: list[dict], items: list[FlatItem]) -> list[ItemResult]:
    by_title: dict[str, list[FlatItem]] = {}
    for it in items:
        by_title.setdefault(it.title, []).append(it)
    out: list[ItemResult] = []
    for e in extractions:
        group = by_title.get(e.item)
        if e.item not in TITLES or not group:
            continue
        src = sources[e.segment] if 0 <= e.segment < len(sources) else None
        cands = ", ".join(dict.fromkeys([*e.values, *e.candidates]))
        conf = max(0.0, min(1.0, e.confidence))
        ev, value, status, note = [], None, "needs_human", None
        if src is None or not quote_in(e.quote, src["text"]):
            note = f"Quote not found in the cited conversation line, not trusted. Candidates: {cands or 'none'}. Ask the customer."
            conf = 0.0
        else:
            ev = [Evidence(type=src["kind"], segment=src["idx"] if src["kind"] == "transcript" else None,
                           quote=e.quote.strip(), source_agent="voice")]
            value = valid_values(group[0], e.values)
            if value is None:
                note = f"Answer does not match the checklist options. Candidates: {cands or 'none'}."
            elif conf < CONFIDENCE_GATE:
                note, value = f"Unsure ({conf:.2f} < {CONFIDENCE_GATE}). Candidates: {cands}.", None
            else:
                status = "filled"
        for it in group:
            out.append(ItemResult(item_id=it.id, value=value, status=status, confidence=conf, evidence=ev,
                                  note=note, source_agent="voice"))
    return out


# ---------------------------------------------------------------- step 4: flags
FLAGS = [  # (title, answer, level, code, text, explanation)
    ("Is the building listed (heritage protection)?", "Yes", "high", "listed_building",
     "Listed building: heritage authority approval is needed before any PV / heat pump work.",
     "The customer says the building is protected. Roof and facade changes usually need approval from the monument "
     "authority (Denkmalschutzbehoerde); this can delay or change the plan."),
    ("Competing offer received?", "Yes", "medium", "competing_offer",
     "Customer already has a competing offer.",
     "Ask who offered what and when the customer wants to decide: it affects pricing and follow-up timing."),
]


def make_flags(results: list[ItemResult], items: list[FlatItem]) -> list[Flag]:
    flags = []
    for title, answer, level, code, text, expl in FLAGS:
        ids = {i.id for i in items if i.title == title}
        hit = [r for r in results if r.item_id in ids and r.status == "filled" and r.value == answer]
        if hit:
            flags.append(Flag(level=level, code=code, text=text, explanation=expl, item_ids=sorted(ids), evidence=hit[0].evidence))
    return flags


@observe(name="voice")
def run(ctx: VisitContext) -> AgentOutput:
    sources = build_sources(ctx)
    if not sources:
        return AgentOutput()
    results = validate(extract(sources, ctx.checklist_items), sources, ctx.checklist_items)
    return AgentOutput(items=results, flags=make_flags(results, ctx.checklist_items))


@observe(name="voice")
def transcribe(audio_path: str) -> str:
    """Audio file -> text. OPENAI_STT_MODEL (default gpt-4o-transcribe), falls back to whisper-1."""
    from copilot.tracing import openai
    client = openai.OpenAI()
    models = [os.getenv("OPENAI_STT_MODEL", "gpt-4o-transcribe"), "whisper-1"]
    err = None
    for m in dict.fromkeys(models):
        try:
            with open(audio_path, "rb") as f:
                return client.audio.transcriptions.create(model=m, file=f).text
        except Exception as e:  # noqa: BLE001
            err = e
    raise err


def write_fixture(path: Path) -> Path:
    """Live extraction for a transcript.json / case dir -> fixtures/<key>.json (golden file for offline runs)."""
    from copilot.checklist import flatten, load_checklist
    from copilot.orchestrator import load_case
    path = Path(path)
    ctx = load_case(path) if path.is_dir() else VisitContext(
        checklist_items=flatten(load_checklist("data/checklist.example.en.json")), transcript=json.loads(path.read_text("utf-8")))
    sources = build_sources(ctx)
    os.environ["VOICE_OFFLINE"] = "0"
    ex = extract(sources, ctx.checklist_items)
    FIXTURES.mkdir(exist_ok=True)
    f = FIXTURES / f"{source_key(sources)}.json"
    f.write_text(json.dumps({"name": str(path).replace("\\", "/"), "model": MODEL,
                             "extractions": [e.model_dump() for e in ex]}, indent=1, ensure_ascii=False), "utf-8")
    return f


if __name__ == "__main__":
    for p in sys.argv[1:]:
        print(p, "->", write_fixture(Path(p)))
