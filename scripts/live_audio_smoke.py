"""Opt-in REAL audio smoke test, using synthetic customer speech instead of a microphone.

python scripts/live_audio_smoke.py
Consumes ElevenLabs TTS + agent credits. Sends PCM audio over the production agent WebSocket;
does NOT inject user text or claim to test Chrome's microphone/device permissions.
Artifacts (transcript, input WAVs, returned agent WAV) stay in ignored out/live-audio/.
"""
from __future__ import annotations

import asyncio
import base64
import json
import os
import re
import sys
import time
import wave
from collections import Counter
from pathlib import Path

import httpx
import websockets
from dotenv import load_dotenv

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
load_dotenv(ROOT / '.env')
API = 'https://api.elevenlabs.io/v1'
OUT = ROOT / 'out/live-audio' / time.strftime('%Y%m%d-%H%M%S')
VARIABLES = {'visit_name': 'synthetic audio acceptance test', 'n_open': 'two', 'context_notes': 'nothing yet', 'topics_overview': 'Customer wishes 1 · Building 1 · Electrical + meter 1', 'open_questions':
    '1. CONFLICT — we heard as soon as possible and in four to six months. Ask which is right: '
    'When should the project be carried out?\n'
    '2. Is the building listed (heritage protection)? (options: Yes, No)\n'
    '3. Existing PV system (incl. balcony solar) (options: Yes, No)'}


def wav(path, pcm, rate):
    with wave.open(str(path), 'wb') as f:
        f.setnchannels(1)
        f.setsampwidth(2)
        f.setframerate(rate)
        f.writeframes(pcm)


async def main():
    OUT.mkdir(parents=True, exist_ok=True)
    headers = {'xi-api-key': os.environ['ELEVENLABS_API_KEY']}
    agent_id = os.environ['ELEVENLABS_AGENT_ID']
    events, counts, agent_audio, sent_texts = [], Counter(), [], []
    state = {'rate': 16000, 'out_rate': 16000, 'play_until': 0.0, 'last_audio': 0.0,
             'pending': None, 'sending': False, 'done': False, 'conversation_id': None}
    queue = asyncio.Queue()
    started = time.monotonic()
    async with httpx.AsyncClient(headers=headers, timeout=45) as client:
        info = await client.get(f'{API}/convai/agents/{agent_id}')
        info.raise_for_status()
        voice = info.json()['conversation_config']['tts']['voice_id']
        signed = await client.get(f'{API}/convai/conversation/get-signed-url', params={'agent_id': agent_id})
        signed.raise_for_status()
        async with websockets.connect(signed.json()['signed_url'], max_size=8_000_000) as ws:
            await ws.send(json.dumps({'type': 'conversation_initiation_client_data', 'dynamic_variables': VARIABLES}))

            async def receive():
                async for raw in ws:
                    event = json.loads(raw)
                    kind = event.get('type', 'unknown')
                    counts[kind] += 1
                    if kind == 'ping':
                        await ws.send(json.dumps({'type': 'pong', 'event_id': event['ping_event']['event_id']}))
                    elif kind == 'conversation_initiation_metadata':
                        md = event['conversation_initiation_metadata_event']
                        state['conversation_id'] = md['conversation_id']
                        state['rate'] = int(md['user_input_audio_format'].split('_')[-1])
                        state['out_rate'] = int(md['agent_output_audio_format'].split('_')[-1])
                        print('Connected: real audio session', flush=True)
                    elif kind == 'audio':
                        pcm = base64.b64decode(event['audio_event']['audio_base_64'])
                        agent_audio.append(pcm)
                        now = time.monotonic()
                        state['last_audio'] = now
                        state['play_until'] = max(now, state['play_until']) + len(pcm) / (2 * state['out_rate'])
                    elif kind == 'agent_response':
                        message = event['agent_response_event']['agent_response']
                        events.append({'role': 'agent', 'message': message, 'seconds': round(time.monotonic()-started, 2)})
                        state['pending'] = message
                        print('Agent response', len([e for e in events if e['role']=='agent']), flush=True)
                    elif kind == 'user_transcript':
                        message = event['user_transcription_event']['user_transcript']
                        events.append({'role': 'user', 'message': message, 'seconds': round(time.monotonic()-started, 2)})
                        print('Customer audio recognized:', message, flush=True)
                    elif kind in ('error', 'client_error'):
                        events.append({'role': 'error', 'message': str(event)[:600]})
                        raise RuntimeError('Agent returned an error; see report')

            async def send_audio():
                current = b''
                while True:
                    size = int(state['rate'] * .1) * 2
                    if not current:
                        try:
                            current = queue.get_nowait()
                        except asyncio.QueueEmpty:
                            current = b''
                    if current:
                        chunk, current = current[:size], current[size:]
                    else:
                        chunk = bytes(size)
                    state['sending'] = bool(current) or not queue.empty()
                    await ws.send(json.dumps({'user_audio_chunk': base64.b64encode(chunk).decode()}))
                    await asyncio.sleep(.1)

            async def customer():
                replies = 0
                while time.monotonic()-started < 150:
                    await asyncio.sleep(.2)
                    if tasks[0].done():
                        await tasks[0]  # surface transport/server errors instead of waiting for the timeout
                        return
                    now = time.monotonic()
                    message = state['pending']
                    if not message or state['sending'] or now < state['play_until'] + .8 or now < state['last_audio'] + 1:
                        continue
                    state['pending'] = None
                    lower = message.lower()
                    if 'recap' in lower or ('goodbye' in lower and replies >= 3):
                        state['done'] = True
                        return
                    if replies >= 6:
                        return
                    # The assistant often acknowledges the PREVIOUS answer before asking the next question.
                    # Answer the latest topic mentioned, rather than matching the acknowledgement first.
                    topics = {
                        'heritage': r'listed|heritage|protection',
                        'pv': r'existing pv|solar panel|balcony|photovoltaic|pv system',
                        'timeline': r'four to six|4-6|timeline|carried out|as soon as|project start',
                    }
                    positions = {topic: max((m.start() for m in re.finditer(pattern, lower)), default=-1)
                                 for topic, pattern in topics.items()}
                    topic = max(positions, key=positions.get) if max(positions.values()) >= 0 else None
                    if topic == 'heritage':
                        text = 'No, the house is not listed and has no heritage protection.'
                    elif topic == 'pv':
                        text = 'No, we have no existing solar panels or balcony solar on this house.'
                    elif topic == 'timeline':
                        text = 'The correct timeline is in four to six months. Please use that instead of as soon as possible.'
                    elif replies == 0:
                        text = 'Yes, I have two minutes. Please go through the questions.'
                    else:
                        text = "I am not sure about that. Please leave it open for the planner."
                    tts = await client.post(f'{API}/text-to-speech/{voice}',
                        params={'output_format': f"pcm_{state['rate']}"},
                        json={'text': text, 'model_id': 'eleven_multilingual_v2'})
                    tts.raise_for_status()
                    replies += 1
                    sent_texts.append(text)
                    wav(OUT / f'customer-{replies:02}.wav', tts.content, state['rate'])
                    await queue.put(tts.content)
                    print('Sent synthetic customer audio', replies, flush=True)
                return

            tasks = [asyncio.create_task(receive()), asyncio.create_task(send_audio())]
            try:
                await customer()
            finally:
                for task in tasks:
                    task.cancel()
                await asyncio.gather(*tasks, return_exceptions=True)
    users = [e['message'] for e in events if e['role'] == 'user']
    agents = [e['message'] for e in events if e['role'] == 'agent']
    recognized = ' '.join(users).lower()
    checks = {'received_agent_audio': bool(agent_audio), 'recognized_customer_audio': len(users) >= 3,
              'timeline_recognized': bool(re.search(r'four to six|4 to 6|4-6', recognized)),
              'heritage_answer_recognized': 'heritage' in recognized or 'listed' in recognized,
              'pv_answer_recognized': 'solar' in recognized or 'panels' in recognized,
              # a natural recap: one of the last agent turns restates at least two of the answers
              'agent_recapped': any(sum(bool(re.search(p, a.lower())) for p in
                                        (r'four to six|4 to 6|4-6', r'listed|heritage', r'solar')) >= 2
                                    for a in agents[-2:])}
    report = {'test_type': 'real WebSocket audio; synthetic TTS customer; no user_message injection',
              'conversation_id': state['conversation_id'], 'checks': checks, 'events': dict(counts),
              'customer_script': sent_texts, 'transcript': events,
              'duration_seconds': round(time.monotonic()-started, 2)}
    (OUT / 'report.json').write_text(json.dumps(report, indent=2), encoding='utf-8')
    wav(OUT / 'agent-output.wav', b''.join(agent_audio), state['out_rate'])
    print(json.dumps({'checks': checks, 'report': str(OUT / 'report.json')}, indent=2), flush=True)
    return all(checks.values())


if __name__ == '__main__':
    sys.exit(0 if asyncio.run(main()) else 1)
