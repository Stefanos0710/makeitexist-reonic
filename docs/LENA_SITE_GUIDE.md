# Lena in the guided visit

**Guide my visit** starts the scoped checklist route. The salesperson can ask Lena for help with a section or
keep her active across sections. The same checklist actions support touch, typed replies, and recognized speech.
An explicit confirmation applies to the values Lena just presented. Individual replies can confirm one value and
correct another. Critical alerts and source conflicts keep their own review.

The camera remains general. The orchestrator classifies each capture and stores the result in its owning section.
When a capture belongs to another visible section, the UI offers a link there. Retakes and follow-ups keep their
original section. A deferred item stays open through submission and export.

**Follow up with the customer** starts with a selection of open questions. With the live follow-up agent configured,
the user can start an in-app voice conversation with the customer. Otherwise, they can enter the customer's
answers directly. Lena's responses are proposals in the same visit, shown in blue until a human reviews them.
Customer follow-up does not require the project to stay unsubmitted.

## Voice configuration

- To enable live guidance, put the dedicated guide's `ELEVENLABS_GUIDE_AGENT_ID` in the environment of the running
  Project Store API. Restart the API, then tap **Lena** and allow microphone access. Lena keeps one connection
  across visit steps. The client tools `get_progress` and `open_camera` operate on the current app step.
- A server started without the guide ID shows the offline guide. Device speech is optional, and the keyboard
  button opens typed replies. The browser needs a supported local speech voice for read-aloud.
- Live customer follow-up uses `ELEVENLABS_AGENT_ID` and `ELEVENLABS_API_KEY` for the conversation and retrieval.
  Live answer extraction also uses the configured OpenAI model.
- `scripts/create_guide_agent.py` contains the provider prompt and tool setup. Updating a hosted agent is a separate
  operation.

See the [local app run instructions](../README.md#quick-start).
