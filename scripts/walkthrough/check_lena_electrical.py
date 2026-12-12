"""Exercise the Electrical rehearsal with an isolated, synthetic PV visit.

Run against the loopback Vite preview. Playwright and its Chromium must already
be installed. The default supplies recognition results at the browser speech
boundary. With --live, Flite feeds spoken test lines into the configured guide's
real microphone stream. --video-dir records the screen for either run.
"""

import argparse
import base64
import ctypes
import ctypes.util
import json
import os
import subprocess
import tempfile
from time import monotonic
from pathlib import Path
from urllib.parse import urlparse
from urllib.request import Request, urlopen

from playwright.sync_api import expect, sync_playwright


LOCAL_SPEECH = """() => {
  class Recognition {
    processLocally = true;
    start() { window.rehearsalRecognition = this; }
    abort() { this.finish(); }
    finish() { window.rehearsalRecognition = null; this.onend?.(); }
  }
  window.SpeechRecognition = Recognition;
  window.SpeechSynthesisUtterance = class { constructor(text) { this.text = text; } };
  speechSynthesis.getVoices = () => [{ localService: true, lang: 'en-US' }];
  speechSynthesis.speak = (utterance) => setTimeout(() => utterance.onend?.(), 450);
  speechSynthesis.cancel = () => {};
  window.speakRehearsalLine = (text) => {
    const recognition = window.rehearsalRecognition;
    recognition.onresult({ results: [[{ transcript: text }]] });
    recognition.finish();
  };
}"""

LIVE_MIC = """() => {
  const media = navigator.mediaDevices;
  const getUserMedia = media.getUserMedia.bind(media);
  const audio = new AudioContext({ sampleRate: 16000 });
  const recording = audio.createMediaStreamDestination();
  const originalConnect = AudioNode.prototype.connect;
  const outputTaps = new WeakMap();
  AudioNode.prototype.connect = function(target, ...args) {
    const result = originalConnect.call(this, target, ...args);
    if (target === this.context.destination && this.context !== audio && !outputTaps.has(this)) {
      const tap = this.context.createMediaStreamDestination();
      originalConnect.call(this, tap);
      audio.createMediaStreamSource(tap.stream).connect(recording);
      outputTaps.set(this, tap);
    }
    return result;
  };
  const recorder = new MediaRecorder(recording.stream, { mimeType: 'audio/webm;codecs=opus' });
  const audioChunks = [];
  recorder.ondataavailable = ({data}) => audioChunks.push(data);
  window.endRehearsalAudio = async () => {
    await new Promise(resolve => { recorder.onstop = resolve; recorder.stop(); });
    return await new Promise(resolve => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(reader.result.split(',')[1]);
      reader.readAsDataURL(new Blob(audioChunks, { type: recorder.mimeType }));
    });
  };
  audio.resume().then(() => recorder.start());
  let destination;
  media.getUserMedia = async (constraints) => {
    if (!constraints.audio) return getUserMedia(constraints);
    await audio.resume();
    destination = audio.createMediaStreamDestination();
    return destination.stream;
  };
  window.speakRehearsalLine = async (encoded) => {
    const bytes = Uint8Array.from(atob(encoded), c => c.charCodeAt(0));
    const source = audio.createBufferSource();
    source.buffer = await audio.decodeAudioData(bytes.buffer);
    source.connect(destination);
    source.connect(recording);
    await new Promise(resolve => { source.onended = resolve; source.start(); });
  };
}"""


def speech(text: str) -> str:
    flite = ctypes.CDLL(ctypes.util.find_library("flite") or "libflite.so.1", mode=ctypes.RTLD_GLOBAL)
    kal = ctypes.CDLL(ctypes.util.find_library("flite_cmu_us_kal") or "libflite_cmu_us_kal.so.1")
    flite.flite_init()
    kal.register_cmu_us_kal.argtypes = [ctypes.c_char_p]
    kal.register_cmu_us_kal.restype = ctypes.c_void_p
    flite.flite_text_to_speech.argtypes = [ctypes.c_char_p, ctypes.c_void_p, ctypes.c_char_p]
    flite.flite_text_to_speech.restype = ctypes.c_float
    with tempfile.TemporaryDirectory() as work:
        path = Path(work) / "line.wav"
        if flite.flite_text_to_speech(text.encode(), kal.register_cmu_us_kal(None), bytes(path)) <= 0:
            raise RuntimeError("Could not synthesize the test line locally")
        return base64.b64encode(path.read_bytes()).decode()


def read_api(origin, path, body=None):
    request = Request(origin + "/api" + path, data=json.dumps(body).encode() if body is not None else None,
                      headers={"Content-Type": "application/json"})
    with urlopen(request, timeout=15) as response:
        return json.load(response)


def save_video(frames, duration, output, audio=None):
    """Encode timed Chromium frames as WebM using local GStreamer."""
    fps = 15
    with tempfile.TemporaryDirectory() as work:
        scratch = Path(work)
        index = 0
        source = None
        for frame in range(max(1, round(duration * fps))):
            while index + 1 < len(frames) and frames[index + 1][0] <= frame / fps:
                index += 1
            data = scratch / f"source-{index}.jpg"
            if source != data:
                data.write_bytes(frames[index][1])
                source = data
            os.link(data, scratch / f"frame-{frame:05d}.jpg")
        command = ["gst-launch-1.0", "-q", "webmmux", "name=mux", "!", "filesink", f"location={output}",
                   "multifilesrc", f"location={scratch / 'frame-%05d.jpg'}", f"caps=image/jpeg,framerate={fps}/1",
                   "!", "jpegdec", "!", "videoconvert", "!", "vp8enc", "deadline=1", "!", "queue", "!", "mux.video_0"]
        if audio:
            command += ["filesrc", f"location={audio}", "!", "matroskademux", "!", "opusparse", "!", "queue", "!", "mux.audio_0"]
        subprocess.run(command, check=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--origin", default="http://127.0.0.1:28121")
    parser.add_argument("--chromium")
    parser.add_argument("--live", action="store_true", help="Use the configured ElevenLabs guide for synthetic speech")
    parser.add_argument("--shutter-clicks", action="store_true", help="Use the on-screen shutter for both shots")
    parser.add_argument("--video-dir", type=Path)
    args = parser.parse_args()
    origin = args.origin.rstrip("/")
    if urlparse(origin).hostname not in {"localhost", "127.0.0.1", "::1"}:
        parser.error("The rehearsal must use a loopback preview")
    project = read_api(origin, "/projects", {"name": "Family Weber · Electrical rehearsal", "mode": "offline", "visit_type": "pv"})
    path = f"/projects/{project['id']}"
    if args.video_dir:
        args.video_dir = args.video_dir.resolve()
        args.video_dir.mkdir(parents=True, exist_ok=True)

    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(executable_path=args.chromium, args=["--autoplay-policy=no-user-gesture-required"])
        context = browser.new_context(viewport={"width": 432, "height": 768}, locale="en-US", permissions=["microphone"])

        def route_request(route):
            url = urlparse(route.request.url)
            if route.request.url == origin + "/api/system-status" and not args.live:
                result = route.fetch()
                route.fulfill(json={**result.json(), "guide_live": False})
            elif route.request.url.startswith(origin + "/") or (args.live and url.hostname == "api.elevenlabs.io"):
                route.continue_()
            else:
                route.abort()

        context.route("**/*", route_request)
        context.add_init_script("(" + (LIVE_MIC if args.live else LOCAL_SPEECH) + ")()")
        page = context.new_page()
        if args.live:
            def provider_frame(frame):
                try:
                    event = json.loads(frame)
                except (ValueError, TypeError):
                    return
                if event.get("type") == "user_transcript":
                    print("ElevenLabs transcribed:", event["user_transcription_event"]["user_transcript"], flush=True)
                elif event.get("type") == "agent_response":
                    print("Lena:", event["agent_response_event"]["agent_response"], flush=True)

            def provider_socket(socket):
                if urlparse(socket.url).hostname == "api.elevenlabs.io":
                    socket.on("framereceived", provider_frame)

            page.on("websocket", provider_socket)
        page.goto(f"{origin}/?phone-preview-content=1&walkthrough=electrical#/visit/{project['id']}/roof",
                  wait_until="domcontentloaded")
        frames = []
        capture = None
        if args.video_dir:
            capture = context.new_cdp_session(page)
            started = monotonic()
            frames.append((0, page.screenshot(type="jpeg", quality=88)))

            def receive_frame(event):
                frames.append((monotonic() - started, base64.b64decode(event["data"])))
                capture.send("Page.screencastFrameAck", {"sessionId": event["sessionId"]})

            capture.on("Page.screencastFrame", receive_frame)
            capture.send("Page.startScreencast", {"format": "jpeg", "quality": 88, "maxWidth": 432, "maxHeight": 768})
        page.get_by_role("button", name="Next Step", exact=True).click()
        expect(page.get_by_role("heading", name="4. Electrical & Grid")).to_be_visible()
        page.get_by_role("button", name="Ask Lena", exact=True).click()
        guide = page.get_by_role("region", name="Lena visit guide")
        expect(guide).to_be_visible()

        def say(line):
            print(f"Salesperson: {line}", flush=True)
            if not args.live:
                page.wait_for_function("Boolean(window.rehearsalRecognition)")
            else:
                expect(guide.get_by_text("Listening…", exact=True)).to_be_attached(timeout=30000)
            page.evaluate("line => window.speakRehearsalLine(line)", speech(line) if args.live else line)

        def shutter():
            if args.shutter_clicks:
                page.get_by_role("button", name="Take picture", exact=True).click()
            else:
                say("Take the photo.")

        if args.live:
            say("Hey, I am in the basement. What should I do next?")
        else:
            guide.get_by_role("button", name="Read aloud on device").click()

        expect(page.get_by_role("dialog", name="Camera", exact=True)).to_be_visible(timeout=30000)
        # A real transcript reaches the same shutter handler as the camera button.
        page.get_by_role("img", name="old meter cabinet, heavily out of focus", exact=True).first.wait_for()
        shutter()
        expect(page.get_by_role("dialog", name="Retake camera")).to_be_visible(timeout=30000)
        blurred = read_api(origin, path)
        retake = next(flag for flag in blurred["checklist"]["flags"] if flag["code"] == "retake_photo")
        assert "blurry" in retake["text"].lower() and not retake["acknowledged"]
        print("App: blurry photo rejected. Lena reopened the camera.", flush=True)

        page.get_by_role("img", name="old metal cabinet, Ferraris meter, 4 screw fuses, no RCD", exact=True).first.wait_for()
        shutter()
        expect(guide.get_by_role("button", name="Save note", exact=True)).to_be_visible(timeout=30000)
        sharp = read_api(origin, path)
        flag = next(f for f in sharp["checklist"]["flags"] if f["code"] == "outdated_cabinet")
        assert "heavily outdated" in flag["text"].lower() and not flag["acknowledged"]
        assert "syn_cabinet_blurry.jpg" not in sharp["photos"]
        assert "syn_cabinet_old_metal_no_rcd.jpg" in sharp["photos"]
        assert all(item["id"] != flag["append_note"]["item_id"] or item["status"] == "missing"
                   for item in sharp["checklist"]["items"])
        print("App: sharp retake produced the outdated cabinet warning. Awaiting a decision.", flush=True)

        say("Yes, save the note.")
        expect(guide.get_by_text("Saved the warning in More information about the building.")).to_be_visible(timeout=30000)
        saved = read_api(origin, path)
        note = next(i for i in saved["checklist"]["items"] if i["id"] == flag["append_note"]["item_id"])
        assert flag["append_note"]["text"] in note["value"] and note["review_state"] == "confirmed_by_user"
        assert any(e["file"] == "syn_cabinet_old_metal_no_rcd.jpg" for e in note["evidence"])
        assert next(f for f in saved["checklist"]["flags"] if f["key"] == flag["key"])["acknowledged"]
        print("App: warning acknowledged and evidence-backed note saved.", flush=True)

        expect(guide.get_by_role("button", name="Confirm shown answers")).to_be_visible()
        say("That is correct.")
        expect(guide.get_by_role("button", name="Confirm shown answers")).to_have_count(0, timeout=30000)
        reviewed = read_api(origin, path)
        cabinet_answers = [i for i in reviewed["checklist"]["items"] if i["title"] == "Meter cabinet replacement"]
        assert any(i["value"] == "Yes" and i["review_state"] == "confirmed_by_user" for i in cabinet_answers)
        print("App: the separately presented replacement recommendation is human-confirmed.", flush=True)
        page.wait_for_timeout(1200)
        audio_path = None
        if args.live and args.video_dir:
            audio_path = args.video_dir / "05-electrical-live-audio.webm"
            audio_path.write_bytes(base64.b64decode(page.evaluate("window.endRehearsalAudio()")))
            print(f"Audio: {audio_path.resolve()}")
        if capture:
            duration = monotonic() - started
            capture.send("Page.stopScreencast")
            suffix = "live" if args.live else "local"
            video_path = args.video_dir / f"05-electrical-{suffix}.webm"
            save_video(frames, duration, video_path, audio_path)
            print(f"Recording: {video_path.resolve()}")
        context.close()
        browser.close()


if __name__ == "__main__":
    main()
