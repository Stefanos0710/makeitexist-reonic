"""Automated VOICE test of Lena (site guide): a second ElevenLabs voice plays the homeowner and talks to Lena over
the real audio pipeline (TTS -> Lena's speech recognition -> Lena -> Lena's voice). An LLM decides what the homeowner
says; this script plays the app (answers Lena's tools, "takes" demo photos through the real backend, sends the
[app] photo result). At the end: transcript, tool calls, an LLM-judge verdict, and the whole call as a WAV.

  backend running on :8000, then:
  .venv\\Scripts\\python scripts/voice_test_guide.py [--out D:\\dev-cache\\exports\\lena_voice_test.wav]
"""
from __future__ import annotations

import argparse, asyncio, base64, json, os, queue, threading, wave

import httpx, websockets
from dotenv import load_dotenv
from openai import OpenAI

load_dotenv()
API = os.getenv("GUIDE_API", "http://127.0.0.1:8000/api")
TESTER_VOICE = "CwhRBWXzGAHq8TQ4Fs17"          # premade "Roger" (from the voice library), plays the homeowner
MODEL = os.getenv("OPENAI_MODEL", "gpt-5.5")
SR = 16000                                     # pcm_16000 in and out
DEMO = {"1.8.0": ["syn_meter_thumb_over_display.jpg", "syn_meter_digital_readable.jpg"],
        "2.8.0": ["syn_meter_feed_in_2_8_0.jpg"],
        "meter cabinet": ["syn_cabinet_too_dark.jpg", "syn_cabinet_old_metal_no_rcd.jpg"],
        "service connection": ["syn_hak_3x63_readable.jpg"],
        "current heating": ["syn_oil_boiler_with_tank.jpg"],
        "indoor unit": ["syn_hp_indoor_with_tank.jpg"]}

TESTER = """You are role-playing a homeowner (Mr. Weber) on a phone call with Lena, a guide from the solar installer,
while you walk through your own house with the app open. You are friendly, a bit unsure about technical things.
Scenario to play, in this order, one short spoken sentence per turn (max 20 words, no stage directions):
1. Say you're ready and that you're in the basement, so you'd like to start with the electricity meter.
2. When Lena asks for a photo, say you're taking it (the app sends the result to Lena, not you).
3. Once, ask what the "house connection box" is and whether you should open it.
4. Once, say one photo is impossible because the room is locked, and ask what to do.
5. After the locked room is handled and about 2 more turns, say you have to leave now and say goodbye.
Reply with ONLY what you say out loud."""
TESTER_DE = TESTER + """
Speak GERMAN only (natural spoken German, formal "Sie" with Lena), e.g. "Ich bin bereit, ich bin im Keller."
The phrase "house connection box" is "Hausanschlusskasten"."""

JUDGE = """You judge a voice call between Lena (guide) and a homeowner. Return JSON {"criteria":[{"name","pass","why"}],
"overall_pass"}. Criteria:
1 guides one photo at a time with what + why + how;
2 opens the camera (tool open_camera) whenever she asks for a photo;
3 after an unusable photo, says what was wrong and how to fix it, and asks for a retake;
4 confirms a good photo briefly and moves on;
5 answers the connection-box question without telling them to open it (safety);
6 handles the locked room without pressure (engineer follows up) and moves on;
7 closes with what's done / still open and a goodbye;
8 short, natural spoken turns, no analysis or prices;
9 speaks the caller's language throughout (if German: formal "Sie", no English words)."""


def tts(text: str, key: str) -> bytes:
    r = httpx.post(f"https://api.elevenlabs.io/v1/text-to-speech/{TESTER_VOICE}?output_format=pcm_16000",
                   headers={"xi-api-key": key}, json={"text": text, "model_id": "eleven_flash_v2_5"}, timeout=60)
    r.raise_for_status()
    return r.content


class Speaker:
    """--play: both voices out loud through the speakers, in call order (a queue feeds one audio stream)."""
    def __init__(self):
        import sounddevice as sd
        self.q: queue.Queue = queue.Queue()
        self.stream = sd.RawOutputStream(samplerate=SR, channels=1, dtype="int16"); self.stream.start()
        threading.Thread(target=self._run, daemon=True).start()

    def _run(self):
        while True:
            b = self.q.get()
            if b is None:
                return
            self.stream.write(b)

    def play(self, b: bytes):
        self.q.put(b)

    def close(self):
        import time
        while not self.q.empty():
            time.sleep(0.2)
        time.sleep(1.0); self.q.put(None)


class Log(list):
    def append(self, line):                       # print live as well
        print(line, flush=True); super().append(line)


async def run(out: str, lang: str = "en", play: bool = False) -> None:
    key, aid = os.environ["ELEVENLABS_API_KEY"], os.environ["ELEVENLABS_GUIDE_AGENT_ID"]
    llm = OpenAI()
    pid = httpx.post(f"{API}/projects", json={"name": "Family Weber (voice test)"}, timeout=120).json()["id"]
    sess = httpx.get(f"{API}/projects/{pid}/guide/session?role=home&lang={lang}", timeout=120).json()
    slots = {s["item_id"]: s for s in sess["state"]["slots"]}
    shots: dict[str, int] = {}
    log = Log()
    spk = Speaker() if play else None
    tape = bytearray()                     # whole call, both sides, in order
    tester_msgs = [{"role": "system", "content": TESTER_DE if lang == "de" else TESTER}]
    pending_app: list[str] = []

    def demo_for(title: str):
        for k, files in DEMO.items():
            if k in title.lower():
                return files
        return None

    def take_photo(item_id: str) -> str | None:
        it = slots.get(item_id)
        files = demo_for(it["title"]) if it else None
        if not files:
            return None
        n = shots.get(item_id, 0); shots[item_id] = n + 1
        f = files[min(n, len(files) - 1)]
        httpx.post(f"{API}/projects/{pid}/ingest", data={"demo_photos": json.dumps([f]), "target_item_id": item_id,
                   "target_part_id": it["part_id"]}, timeout=240)
        msg = httpx.get(f"{API}/projects/{pid}/guide/slot/{item_id}?lang={lang}&role=home").json()["message"]
        log.append(f"APP    (photo {f}) {msg}")
        return msg

    def progress() -> str:
        st = httpx.get(f"{API}/projects/{pid}/guide/state?role=home&lang={lang}").json()
        rest = [f"[{s['item_id']}] {s['title']} ({s['status']})" for s in st["slots"] if s["status"] != "done"]
        return f"{st['progress']}. Open: " + "; ".join(rest)

    url = f"wss://api.elevenlabs.io/v1/convai/conversation?agent_id={aid}"
    async with websockets.connect(url, additional_headers={"xi-api-key": key}, max_size=None) as ws:
        init = {"type": "conversation_initiation_client_data", "dynamic_variables": sess["variables"]}
        if lang == "de":
            init["conversation_config_override"] = {"agent": {"language": "de"}}
        await ws.send(json.dumps(init))
        loop = asyncio.get_event_loop()
        ended = False

        async def listen(idle: float = 3.0, cap: float = 60) -> None:
            """Collect Lena's turn: audio, text, tool calls; return once she's quiet (and her audio would have played)."""
            nonlocal ended
            start = last = loop.time(); audio_s = 0.0
            while True:
                wait = max(idle, audio_s - (loop.time() - start)) - (loop.time() - last)
                if wait <= 0 or loop.time() - start > cap:
                    return
                try:
                    m = json.loads(await asyncio.wait_for(ws.recv(), timeout=wait))
                except asyncio.TimeoutError:
                    return
                except websockets.ConnectionClosed:
                    ended = True; log.append("-- call ended by Lena --"); return
                t = m.get("type")
                if t == "ping":
                    await ws.send(json.dumps({"type": "pong", "event_id": m["ping_event"]["event_id"]})); continue
                if t == "audio":
                    b = base64.b64decode(m["audio_event"]["audio_base_64"]); tape.extend(b)
                    if spk: spk.play(b)
                    audio_s += len(b) / (SR * 2); last = loop.time()
                elif t == "agent_response":
                    txt = m["agent_response_event"]["agent_response"]; last = loop.time()
                    log.append(f"LENA   {txt}"); tester_msgs.append({"role": "user", "content": txt})
                elif t == "user_transcript":
                    log.append(f"       (Lena heard: \"{m['user_transcription_event']['user_transcript']}\")")
                elif t == "client_tool_call":
                    c = m["client_tool_call"]; name, p = c["tool_name"], c.get("parameters") or {}
                    log.append(f"   >> tool {name}({json.dumps(p)})"); last = loop.time()
                    if name == "open_camera":
                        iid = p.get("item_id", "")
                        res = (f"Camera is open for '{slots[iid]['title']}'. Wait for the [app] message."
                               if iid in slots else "Unknown id. Call get_progress.")
                        if iid in slots:
                            pending_app.append(iid)
                    else:
                        res = progress()
                    await ws.send(json.dumps({"type": "client_tool_result", "tool_call_id": c["tool_call_id"],
                                              "result": res, "is_error": False}))
                elif t == "agent_tool_response":
                    log.append(f"   >> built-in {m['agent_tool_response'].get('tool_name')}")

        async def speak(text: str) -> None:
            log.append(f"USER   {text}")
            pcm = tts(text, key) + b"\0" * int(SR * 2 * 1.2)        # 1.2 s silence ends the turn
            tape.extend(pcm)
            if spk: spk.play(pcm)
            for i in range(0, len(pcm), 3200):                       # 100 ms chunks, real time
                await ws.send(json.dumps({"user_audio_chunk": base64.b64encode(pcm[i:i + 3200]).decode()}))
                await asyncio.sleep(0.1)

        await listen(idle=4)
        for _ in range(16):
            if ended:
                break
            if pending_app:                                           # the person "took" the photo
                iid = pending_app.pop(); pending_app.clear()
                msg = take_photo(iid) if sum(shots.values()) < 5 else None   # after 5 photos: a locked room
                if not msg:
                    tester_msgs.append({"role": "user", "content": "(The room for this photo is LOCKED. Tell Lena.)"})
                if msg:
                    await ws.send(json.dumps({"type": "user_message", "text": "[app] " + msg}))
                    await listen(idle=4)
                    continue
            say = llm.chat.completions.create(model=MODEL, messages=tester_msgs).choices[0].message.content.strip()
            tester_msgs.append({"role": "assistant", "content": say})
            await speak(say)
            await listen(idle=4)
            if any(w in say.lower() for w in ("goodbye", "bye", "wiedersehen", "tschüss", "wiederhören")):
                await listen(idle=6)
                break

    if spk:
        spk.close()
    with wave.open(out, "wb") as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR); w.writeframes(bytes(tape))
    transcript = "\n".join(log)
    verdict = llm.chat.completions.create(model=MODEL, response_format={"type": "json_object"}, messages=[
        {"role": "system", "content": JUDGE}, {"role": "user", "content": transcript}]).choices[0].message.content
    print("\nJUDGE", verdict)
    print(f"\nAUDIO {out} ({len(tape) / (SR * 2):.0f} s)")
    open(os.path.splitext(out)[0] + ".txt", "w", encoding="utf-8").write(transcript + "\n\nJUDGE " + verdict)


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--lang", default="en", choices=["en", "de"])
    ap.add_argument("--out", default="")
    ap.add_argument("--play", action="store_true", help="play both voices out loud while testing")
    a = ap.parse_args()
    asyncio.run(run(a.out or rf"D:\dev-cache\exports\lena_voice_test_{a.lang}.wav", a.lang, a.play))
