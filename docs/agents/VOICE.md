# Voice agent

Voice handles two related jobs. It extracts checklist evidence from the site visit's conversation, and it helps prepare and import follow-up answers through Mia or Lena. A transcript or voice note feeds the same project as the photos and address, so a spoken claim can agree with or challenge another source. [Voice agent](../../copilot/agents/voice/agent.py) · [Project API](../../copilot/api/app.py) · [Architecture](../ARCHITECTURE.md)

## From conversation to checklist

<picture>
  <source media="(max-width: 600px)" srcset="../media/voice-decision-mobile.svg">
  <img src="../media/voice-decision.svg" alt="Two statements from a scripted visit. The homeowner says no other offer has arrived at 00:45, so the checklist proposes No with the transcript as evidence. At 01:00 the homeowner is unsure whether the building is listed, so that answer stays open for verification.">
</picture>

The excerpts are English translations from the scripted test transcript. The competing-offer answer can fill with a quote. The homeowner's uncertainty about heritage protection leaves that field open for human review. [Scripted transcript and decision tests](../../tests/test_voice.py#L18)

## Entry points

| Entry point | What happens |
| --- | --- |
| `POST /api/projects/{pid}/ingest` | Accepts a Reonic transcript JSON file in an ordinary upload batch and can take a transcript preset, transcript JSON, or a text note as form data. The file path validates a non-empty `segments` list with text in each segment. |
| `POST /api/projects/{pid}/voice` | Accepts multipart audio, a text note, a preset, or transcript JSON. The API saves uploaded audio under `out/projects/<pid>/`, transcribes it, and appends the resulting text to the notes. |
| `GET /api/projects/{pid}/mia` or `/lena/session` | Builds open questions and context from the active checklist. |
| `POST /api/projects/{pid}/lena/pull` | Imports an ElevenLabs conversation ID, supplied turns, or in-app question and answer pairs. An unfinished conversation returns HTTP 202 for polling. A completed import can be reused by conversation ID within the same project. |
| `POST /api/projects/{pid}/mia/answer` | Adds one question and answer to the voice notes or imports an existing conversation, then runs the visit again. |

A Reonic transcript object contains `meetingName` and `segments`. Each segment has `text` and can include `speaker` and `timeSeconds`. Replacing the transcript updates the current transcript. Additional notes append to the visit. [API implementation](../../copilot/api/app.py) · [Frontend client](../../frontend/src/api/copilotApi.ts)

## Transcript and note pipeline

1. `build_segments` skips empty text, lists transcript clips first, then adds one segment per nonempty note. The prompt index refers to this combined list. Evidence carries the original index within the transcript or the notes.
2. `catalogue` builds a field catalogue from the configured voice item keys, checklist titles, and current options. The scope includes system size, smart energy management, timeline, competing offers, wishes, ownership and heritage, hot water, solar thermal, existing PV and its details, date of birth, and roof pitch.
3. `extract_all` sends overlapping chunks to OpenAI Chat Completions as structured `TranscriptFacts`. The default chunk is 60 segments with 4 repeated at the boundary, with up to six chunk requests in parallel. Each fact carries a field key, values, certainty, source segment indices, quote, and explicit-revision marker.
4. `decide` verifies the quote, translates the proposed value to the checklist type, and emits one candidate per applicable item ID. The orchestrator then merges those candidates with other agents.

[Extraction](../../copilot/agents/voice/extract.py) · [Field catalogue and prompt](../../copilot/agents/voice/prompt.py) · [Fact schema](../../copilot/agents/voice/schema.py)

### Quote and value checks

The verifier compares normalized text with the cited segments first, then searches other segments to recover from a wrong citation. If an exact normalized match is unavailable, a quote of at least four words can pass when at least 85% of its words appear in the cited segments. The evidence keeps the model-supplied quote and references the selected source index. Facts without usable support are dropped and counted in a low flag.

For example, the quote-recovery test supplies segment 6 for the competing-offer answer. The verifier finds the quote in segment 3 and cites that segment in the checklist. [Quote recovery tests](../../tests/test_voice.py#L54)

| Field or statement | Result |
| --- | --- |
| Explicit answer | Candidate confidence 0.90. |
| Implied answer | Candidate confidence 0.70. |
| Hedged answer or unmatched option | Human check when the conversation supplied no accepted answer for that field. |
| Radio | Requires exactly one matching option after case and punctuation normalization. |
| Checkbox | Combines compatible mentions into a list of distinct option texts. A different list from another agent can still conflict. |
| Freetext | Joins distinct observations. Date of birth and roof pitch are treated as single-value fields. |
| Two answers for a single-value field | Emits separate candidates unless the extractor marked an explicit revision. An explicit revision trims earlier statements and can retain their history in the note. |

The agent can flag an ownership or heritage concern, an existing system with missing details, a competing offer, or an answer to confirm before leaving. A storage tank seen in a photo can conflict with a spoken instantaneous-heater claim. The field stays open until someone reviews the evidence. [Decision layer](../../copilot/agents/voice/agent.py) · [Hot-water case](../../eval/cases/case_03_hot_water_conflict/)

## Mia and Lena follow-up

The question bank groups spoken fields into customer wishes, building, roof, heating and hot water, electrical and meter, and outdoor work. The assistant assembles conflicts first and puts required questions first within a matching state and topic. It deduplicates repeated titles, skips photo requests in the spoken list, and can omit a follow-up when a parent answer makes it inapplicable. The configurable session variables include questions, a topic overview, visit name, the number open, and a short history of filled values.

For a live call, the UI connects the configured ElevenLabs agent and passes the session variables. The project imports completed turns as voice notes. `call_answers` handles spoken checklist titles outside the core transcript scope and checks the returned quote against the person's turns. The interactive path can also accept a targeted `item_id` and an answer. The project stores these direct follow-up fills as AI estimates and reapplies them after the orchestrator result for items without a human override. A conflicting item is best checked against the subsequent project state and the specific import path that supplied the answer.

[Question bank](../../copilot/agents/voice/questions.py) · [Session variables](../../copilot/agents/voice/assistant.py) · [Call extraction](../../copilot/agents/voice/call_answers.py) · [React call sheet](../../frontend/src/components/SendLenaSheet.tsx) · [Voice demo guide](../DEMO_GUIDE_HARISMITHA.md)

## Configuration and cache

| Setting | Effect |
| --- | --- |
| `OPENAI_MODEL` | Structured transcript extraction model. |
| `VOICE_CHUNK_SEGMENTS` | Maximum segments per prompt chunk before overlap. |
| `VOICE_OFFLINE=1` or no `OPENAI_API_KEY` | The transcript extractor reads matching cache entries. Uncached chunks contribute no extracted facts. |
| `VOICE_PROMPT_NAME`, `VOICE_PROMPT_LABEL` | Langfuse prompt selection in live extraction, with the local prompt as fallback. Offline extraction uses the local prompt. |
| `ELEVENLABS_API_KEY`, `ELEVENLABS_STT_MODEL` | Enable Scribe for uploaded audio. The Scribe model defaults to `scribe_v1`. |
| `VOICE_STT=openai`, `OPENAI_STT_MODEL` | Use OpenAI for audio transcription. With no ElevenLabs key this is also the default path. |
| `ELEVENLABS_AGENT_ID` | Hosted agent identifier for live follow-up calls, used with the ElevenLabs key. |

Chunk results are cached in `out/cache/voice/` using the model, prompt, and rendered chunk text. Changing any of those can make a prior chunk unavailable offline. Audio transcription and live follow-up have their own provider paths. To stay offline, use text inputs with matching cache entries, fixture-based tests, or in-app answers in an environment without live provider keys. Keep audio, transcripts, cached results, and trace credentials local. [Extraction cache](../../copilot/agents/voice/extract.py) · [Audio transcription](../../copilot/agents/voice/agent.py) · [Data guide](../../data/README.md)

## Verify and debug

```bash
python -X utf8 -m pytest tests/test_voice.py tests/test_mia_checklist.py
node tests/voice_page.cjs
```

The Python tests cover quote recovery, discarded facts, choice matching, uncertainty, conflicts, and the follow-up question bank. The Node test exercises the voice page lifecycle with mocked browser and SDK objects. The transcript evaluation compares extraction with expected answers and needs the transcript files plus a provider key or a warm cache. The persona suite can simulate live calls. Use `--recheck` to rescore a saved suite report. To trace a missing answer, check its source text, effective prompt catalogue, cache key, matched option, and whether a later source or direct follow-up changed the item. [Voice tests](../../tests/test_voice.py) · [Question tests](../../tests/test_mia_checklist.py) · [Transcript evaluation](../../eval/voice_eval.py) · [Persona suite](../../eval/voice_persona_suite.py)
