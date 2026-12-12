"""Check Lena across sections on a disposable Solar PV visit in a loopback preview."""

import argparse
import json
from urllib.parse import urlparse

from playwright.sync_api import expect, sync_playwright

from check_lena_electrical import LIVE_MIC, read_api, speech


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--origin", default="http://127.0.0.1:28121")
    parser.add_argument("--chromium")
    parser.add_argument("--live", action="store_true", help="Send synthetic speech to the configured ElevenLabs guide")
    args = parser.parse_args()
    origin = args.origin.rstrip("/")
    if urlparse(origin).hostname not in {"localhost", "127.0.0.1", "::1"}:
        parser.error("The check must use a loopback preview")
    visit = read_api(origin, "/projects", {"name": "Family Weber · Voice controls check", "mode": "offline", "visit_type": "pv"})
    path = f"/projects/{visit['id']}"
    read_api(origin, path + "/address", {"address": "12 Demo Street, 80331 Munich", "manual": True})

    def item(title):
        return next(i for i in read_api(origin, path)["checklist"]["items"] if i["title"] == title)

    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=args.chromium, args=["--autoplay-policy=no-user-gesture-required"])
        page = browser.new_page(viewport={"width": 432, "height": 768}, locale="en-US", permissions=["microphone"], accept_downloads=True)

        def restrict(route):
            url = urlparse(route.request.url)
            if route.request.url == origin + "/api/system-status" and not args.live:
                result = route.fetch()
                route.fulfill(json={**result.json(), "guide_live": False})
            elif route.request.url.startswith(origin + "/") or (args.live and url.hostname == "api.elevenlabs.io"):
                route.continue_()
            else:
                route.abort()

        page.route("**/*", restrict)
        if args.live:
            page.add_init_script("(" + LIVE_MIC + ")()")
            spoken = []

            def provider_frame(frame):
                try:
                    event = json.loads(frame)
                except (ValueError, TypeError):
                    return
                if event.get("type") == "client_tool_call":
                    call = event["client_tool_call"]
                    print("ElevenLabs tool:", call["tool_name"], call.get("parameters", {}), flush=True)
                elif event.get("type") == "user_transcript":
                    print("ElevenLabs transcribed:", event["user_transcription_event"]["user_transcript"], flush=True)
                elif event.get("type") == "agent_response":
                    line = event["agent_response_event"]["agent_response"]
                    if line.strip(" .…"):
                        spoken.append(line)
                        print("Lena:", line, flush=True)

            def provider_socket(socket):
                if urlparse(socket.url).hostname == "api.elevenlabs.io":
                    socket.on("framereceived", provider_frame)

            page.on("websocket", provider_socket)

        page.goto(f"{origin}/?phone-preview-content=1#/visit/{visit['id']}/customer", wait_until="domcontentloaded")
        page.get_by_role("button", name="Ask Lena", exact=True).click()
        guide = page.get_by_role("region", name="Lena visit guide")
        if not args.live:
            guide.get_by_role("button", name="Type a reply").click()

        def send(text):
            print(f"Salesperson: {text}", flush=True)
            if args.live:
                expect(guide.get_by_text("Listening…", exact=True)).to_be_attached(timeout=30000)
                page.evaluate("line => window.speakRehearsalLine(line)", speech(text))
            else:
                field = guide.get_by_role("textbox", name="Reply to Lena")
                field.fill(text)
                field.press("Enter")

        if args.live:
            for attempt in range(50):
                if len(spoken) >= 2:
                    break
                page.wait_for_timeout(300)
        send("Lena, let's go back to the property details page." if args.live else "Open address details")
        expect(page.get_by_role("heading", name="1. Address Details")).to_be_visible(timeout=30000)

        send("I am the sole owner of the property. Please record that." if args.live else "Set ownership to owner only")
        if args.live:
            expect(guide.get_by_text("Set Ownership to Owner only", exact=True)).to_be_visible(timeout=30000)
            assert item("Ownership")["status"] == "missing"
            send("Apply change.")
            expect(guide.get_by_text("Change applied.", exact=True)).to_be_visible(timeout=30000)
        expect(page.get_by_role("button", name="Ownership", exact=True)).to_contain_text("Owner only", timeout=30000)
        assert item("Ownership")["review_state"] == "corrected_by_user"
        print("App: navigation and the named ownership change were verified.", flush=True)

        if not args.live:
            send("Follow up on competing offer")
            page.wait_for_function("""async ({path, id}) => (await (await fetch('/api' + path)).json()).follow_ups.includes(id)""",
                                   arg={"path": path, "id": item("Competing offer received?")["id"]})
            send("Reopen competing offer")
            page.wait_for_function("""async ({path, id}) => !(await (await fetch('/api' + path)).json()).follow_ups.includes(id)""",
                                   arg={"path": path, "id": item("Competing offer received?")["id"]})

            send("Open roof")
            expect(page.get_by_role("heading", name="3. Roof & Existing Solar")).to_be_visible()
            send("Open the camera")
            camera = page.get_by_role("dialog", name="Camera", exact=True)
            expect(camera).to_be_visible()
            camera.locator("button[title='Beaver-tail tiles · light moss']").click()
            expect(page.get_by_role("button", name="Tile type", exact=True)).to_contain_text("Beaver tail")
            assert item("Tile type")["review_state"] == "ai_estimate"
            send("Flag a conflict for tile type")
            expect(page.get_by_role("button", name="Tile type", exact=True)).to_contain_text("Conflict")
            assert item("Tile type")["status"] == "conflict"
            send("Set tile type to beaver tail")
            expect(page.get_by_role("button", name="Tile type", exact=True)).to_contain_text("Confirmed")
            assert item("Tile type")["status"] == "filled"
            assert any(e["file"] == "demo_beaver_tail_light_moss.jpg" for e in item("Tile type")["evidence"])
            print("App: the roof capture created an evidence-backed suggestion. A named conflict was raised and resolved.", flush=True)

        send("Submit this visit.")
        expect(guide.get_by_role("button", name="Apply change", exact=True)).to_be_visible(timeout=30000)
        assert read_api(origin, path)["submitted_at"] is None
        send("Apply change.")
        expect(page.get_by_role("heading", name="Engineer handoff")).to_be_visible(timeout=30000)
        assert read_api(origin, path)["submitted_at"]
        if not args.live:
            expect(page.get_by_text("Submitted with open items", exact=True)).to_be_visible()
        print("App: submitting required separate approval and retained open items.", flush=True)
        browser.close()


if __name__ == "__main__":
    main()
