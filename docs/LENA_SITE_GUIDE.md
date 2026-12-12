# Lena in the guided visit

Opening **Lena** greets the salesperson and stays on the current screen. From the Hub, say **Start the visit** or
use the matching button to start in the first unfinished section in Hub order. From a section, say **Start this
section** to work through it one item at a time. The salesperson can also name a section or ask for help with a
specific field. The same checklist actions support touch, typed replies, and recognized speech.
An explicit confirmation applies to the values Lena just presented. Individual replies can confirm one value and
correct another. Critical alerts and source conflicts keep their own review.

The camera remains general. The orchestrator classifies each capture and stores the result in its owning section.
When a capture belongs to another visible section, the UI offers a link there. Retakes and follow-ups keep their
original section. A deferred item stays open through submission and export.

## Voice control and remaining touch paths

The provider speaks and transcribes. The app owns the active step, the camera, and every write. The hosted guide
interprets spoken intent and calls `perform_visit_action` for a clear request on the active step. The app validates
the step and uses the same camera and checklist handlers as touch. Acknowledging an alert affects only the alert.
The guide can use `get_progress` to read the current state or `navigate_visit` to open a view. For changes outside
the current question and for submission, `propose_visit_action` stages an exact change for **Apply change**.
A section change or intervening write expires that proposal.

| Action | Voice behavior and remaining work |
| --- | --- |
| Start and move around | Open Lena and grant microphone access to start a session. Say “Open Electrical,” “Go to the Hub,” “Next step,” “Show Ownership,” or “Open settings.” Lena stays in the section the salesperson opened and can continue across sections. Creating or switching visits happens on the Projects screen outside this session. |
| Capture and retake | Lena explains the photo step and waits for “Open camera.” Say “Take the photo” when the camera is ready or “Close the camera” to back out. If a guided photo is rejected, Lena explains the reason and can reopen the camera for that retake. “Open photo section,” “Show evidence for Tile type,” and “Link photo 2 to Meter location” work on visit evidence. The operating system controls permission, file pickers, and the native camera shutter on devices that fall back to it. |
| Enter, review, or correct data | Set the address, visit settings, an active answer, or a named field. Confirm a named item or the presented batch, dismiss a suggestion, flag a conflict, defer an open item, or reopen a follow-up. The API checks the version of the reviewed item. The guide can translate informal requests into proposals for known fields and options. When a target is ambiguous, name the section or field first. |
| Critical findings | Lena stops for an active retake, then surfaces critical alerts and results ahead of other missing photos. A specific acknowledgement clears the alert. Explicit approval to save the suggested note writes the existing checklist field and links its photo evidence. It leaves the separate AI recommendation waiting for review. |
| Finish and handoff | “Submit this visit” waits for “Apply change.” “Download JSON” exports locally with open items included. “Open customer follow-up” hands over to the separate customer workflow, where the salesperson still chooses the questions and starts the customer session. |

`scripts/walkthrough/check_lena_controls.py` verifies section navigation, a named decision, follow-up, and the
approval gate for submission. Run it against a disposable loopback store. With `--live`, it also verifies that the
configured guide can interpret a natural request, propose the exact change, and wait for approval.

## Electrical rehearsal

Use a fresh **offline Solar PV** visit and open the app with `?walkthrough=electrical` before the `#/visit/...`
fragment. Start in Roof, click **Next Step**, and open **Lena** in Electrical. With a connected guide, speak the following lines.

Opening narration: “If you’d rather keep your hands free, let Lena guide the app. Just talk to it. Let’s try it in the basement.”

1. **“Hey, I am in the basement. What should I do next?”** Lena describes the meter cabinet. Say **“Open the camera”** when ready.
2. **“Take the photo.”** The rehearsal shutter has a blurred synthetic cabinet image loaded. The usual intake pipeline rejects it. Lena explains the blur and opens the retake camera.
3. **“Take the photo.”** The sharp photo replaces the rejected photo. A high-priority outdated-cabinet alert appears, with the replacement answer still awaiting review.
4. **“Yes, save the note.”** Lena saves the grounded finding in **More information about the building** and acknowledges the alert. The note includes the sharp image as evidence.
5. **“That is correct.”** After Lena reads the replacement recommendation, this confirms it separately.

Closing narration: “Lena flagged the blurry photo and asked for a retake. The second photo surfaced the outdated electrical cabinet. We saved that finding and its evidence for the engineer, so the customer can hear about it while we’re still on site.”

The scripted photos are limited to the explicit offline rehearsal. The actual photo capture still uses the shared
camera. The rehearsal uses the repository's labelled synthetic photo results, which makes the blur and warning
repeatable. It uses no live electrical analysis.

`scripts/walkthrough/check_lena_electrical.py` creates a synthetic PV visit and checks the screen and saved state.
It supplies browser recognition results by default. `--live` synthesizes a male test voice locally, passes it through
the browser microphone stream to the configured ElevenLabs guide, and reads the provider's actual transcription.
Add `--shutter-clicks` to record the version with two visible shutter presses instead of spoken capture commands.
Use `--video-dir` with GStreamer installed for the screen recording and, in live mode, the conversation audio track. Run it against a separate
loopback preview and project store. The live option sends the synthetic dialogue to ElevenLabs.

```bash
python scripts/walkthrough/check_lena_electrical.py --origin http://127.0.0.1:28121 --video-dir out/walkthrough/05-electrical
```

**Follow up with the customer** starts with a selection of open questions. With the live follow-up agent configured,
the user can start an in-app voice conversation with the customer. Otherwise, they can enter the customer's
answers directly. Lena's responses are proposals in the same visit, shown in blue until a human reviews them.
Customer follow-up does not require the project to stay unsubmitted.

## Voice configuration

- To enable live guidance, put the dedicated guide's `ELEVENLABS_GUIDE_AGENT_ID` in the environment of the running
  Project Store API. Restart the API, then tap **Lena** and allow microphone access. Lena keeps one connection
  across visit steps. The client tools `get_progress`, `perform_visit_action`, `open_camera`, `navigate_visit`, and
  `propose_visit_action` operate on the current app state.
- A server started without the guide ID shows the offline guide. Device speech is optional, and the keyboard
  button opens typed replies. The browser needs a supported local speech voice for read-aloud.
- Live customer follow-up uses `ELEVENLABS_AGENT_ID` and `ELEVENLABS_API_KEY` for the conversation and retrieval.
  Live answer extraction also uses the configured OpenAI model.
- `scripts/create_guide_agent.py` contains the provider prompt and tool setup. Updating a hosted agent is a separate
  operation.

See the [local app run instructions](../README.md#quick-start).
