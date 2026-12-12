# Reonic demo walkthroughs

The recorder opens the current frontend build in Chromium and performs real actions against a disposable copy of the Project Store API. It animates the pointer, highlights clicks, types individual keystrokes, and records the browser as a 30 fps H.264 MP4. Each scene is a JSON file that another agent can read or edit.

## Run Scene 1

Build the frontend with its existing dependencies. Run these commands from the repository root.

```bash
npm --prefix frontend run build
node scripts/walkthrough/record.mjs scripts/walkthrough/scenes/01-new-customer.json
```

The runner uses Node.js, Playwright with Chromium, FFmpeg with `libx264`, and the project's Python API dependencies. It defaults to `playwright` from Node resolution and `python3` and `ffmpeg` on PATH. Set `WALKTHROUGH_PLAYWRIGHT` to an installed Playwright module entry point, `WALKTHROUGH_PYTHON` to the project's virtual-environment interpreter, and `WALKTHROUGH_FFMPEG` to a local FFmpeg binary if these are installed elsewhere.

Use `--headed` to watch the walkthrough live, `--out DIR` to choose the destination, or `--voiceover FILE` to mux a prepared voice track starting at scene time zero. Fit that track within the scene duration. The optional `--synthetic-narration` generates a scratch voiceover from the written cues using locally installed Linux Flite libraries.

The two servers bind to loopback. The API starts offline with a fresh project store for each run. Its data is discarded afterward. Browser requests are restricted to the recording's local app. Scene 1 hides Lena in the recording browser and starts with an empty Projects screen.

## Copy-paste prompt for another agent

> In this Reonic checkout, read `scripts/walkthrough/README.md` and use `scripts/walkthrough/scenes/01-new-customer.json` as the template. Turn the scene brief below into a timed JSON scene under `scripts/walkthrough/scenes/`. Inspect the current UI for accessible button and field names, add an `expect` checkpoint for the final visible state, and use `setupFrom` if the scene continues an earlier visit. Build the frontend and run `scripts/walkthrough/record.mjs` to produce a silent local MP4 with Lena hidden. Check the last frame and return the JSON and MP4 paths. Keep any supplied narration as text cues.
>
> Scene brief — [title, edit time range, starting screen, actions in order, and what must be visible at the end]

## Scene 1 cue sheet

This 12-second scene belongs at **1:02–1:14** in the edit. The current Projects button is **Create New Customer**. **Solar PV** selects solar only.

| Scene time | On screen |
|---|---|
| 0.0–1.4 s | Projects screen. Click **Create New Customer**. |
| 1.4–3.0 s | Type **Family Weber**. |
| 3.0–4.75 s | Select **Solar PV** and click **Create visit**. |
| 4.75–6.0 s | Show the Family Weber Hub. |
| 6.0–8.91 s | Open **Address**, then expand **Ownership**. |
| 8.91–12.0 s | Select **Owner only** and hold on the expanded, green **Confirmed** row. |

> Each visit starts with Reonic's empty checklist. Known facts go in by hand, like ownership: owner only. Whatever a person enters or confirms turns green.

The Scene 1 MP4 is silent. The narration remains in the scene file and captions for editing.

## Author the next scene

Use `scenes/01-new-customer.json` as a template. Set the title, edit position, duration, viewport, and narration. For each visible step, give it an ID, a scene-relative `atMs`, an action, and a short `onScreen` description. Prefer accessible roles and labels so the recording follows the UI even if elements move.

| Action | Fields |
|---|---|
| `navigate` | `path` within the local app |
| `click`, `hover` | `target` |
| `type` | `target`, `text`, optional `keyDelayMs` or `clear` |
| `press` | `key` such as `Enter`, optional `target` |
| `scroll` | `target` to bring it into view, or wheel distances `dx` and `dy` |
| `upload` | File input `target` and `files` relative to the repository |
| `expect` | `target`, optional `state` such as `hidden` |

A target can specify `role` and `name`, `label`, `text`, or a CSS `selector`. Use `exact: false` for substring matching. Use `within` to scope a target to a container and `has` to narrow a CSS selector to a container with a specific descendant.

`setup` runs actions before recording begins. To start a new scene after an earlier one, set `"setupFrom": ["01-new-customer.json"]`. The runner silently replays that scene's setup and actions in the fresh visit, then runs the new scene's own setup and starts recording. The same source manifest supplies the visible walkthrough and the reusable starting state.

The output directory defaults to `out/walkthrough/<scene-id>/`. It includes the MP4, an SRT and narration text file, a final still, and `actions.json` with the rendered scene's actual action start and finish times. A run fails if a checkpoint fails or its actions run past the end of the scene.
