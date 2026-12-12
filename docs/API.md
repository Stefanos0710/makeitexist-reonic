# Project API reference

The integrated FastAPI app is `copilot.api.app:app`. It serves OpenAPI at [localhost:8010/docs](http://127.0.0.1:8010/docs) when running on the repo's development port. Use the project ID returned by create for each visit request. Project records and review state live in the current API process. [Architecture](ARCHITECTURE.md) · [Route implementation](../copilot/api/app.py) · [TypeScript request types](../frontend/src/api/copilotApi.ts)

## Create and inspect

| Method and path | Request and response |
| --- | --- |
| `GET /api/system-status` | Reports configured OpenAI, live Maps, and ElevenLabs capabilities and the default project mode. |
| `GET /api/projects` | Lists projects with name, address, mode, filled and visible totals, conflicts, and finish status. |
| `POST /api/projects` | JSON with optional `name`, `address`, `phone`, and `mode` of `offline` or `live`. Creates the project and runs its initial checklist. |
| `GET /api/projects/{pid}` | Returns one project's current state. |
| `PATCH /api/projects/{pid}/metadata` | JSON with `name` and/or `phone`. Use the address route to analyze a new address. |

Project responses include `id`, `revision`, `metadata`, `finished`, `photos`, `photo_labels`, `voice_notes`, `transcript_label`, `checklist`, `review_batches`, `roof_insights`, `capture_360`, `site_dossier`, and `finish_readiness`. The checklist contains the current visible `items` and serialized `flags`. Each item has a current `version` for review. Flags have a server-generated `key` for acknowledgment and an `acknowledged` field that reflects the current resolution. [State serializer](../copilot/api/app.py)

## Add evidence

The following paths are relative to `/api/projects/{pid}`.

| Method and suffix | Body |
| --- | --- |
| `POST /address` | JSON with an `address` string. Requires at least three characters and a lookup result with a formatted address. |
| `POST /ingest` | Multipart form. Use repeated `files` for JPEG, PNG, or a Reonic transcript JSON file. Alternatively send `demo_photos` as a JSON array string of fixture filenames. |
| `POST /voice` | Multipart form with `audio`, `voice_note`, `transcript_preset`, or `transcript_json`. |
| `POST /lena/pull` | JSON with `conversation_id`, `turns`, or `answers`. A call still being finalized returns HTTP 202 with `pending: true`. |
| `POST /mia/answer` | JSON with a `question` and `answer`, or a `conversation_id`. |

`/ingest` also accepts `voice_note`, `transcript_preset`, and `transcript_json`. Use `replaces` with the rejected filename and supply a new photo. Use `target_item_id` with `target_part_id` to fill an image part or `side` to capture a distinct `front`, `left`, `back`, or `right` view.

Successful ingest runs return `upload.accepted` and `upload.rejected` alongside the state. Those arrays describe the upload. A photo accepted as a file can still need a retake after analysis. A batch with only rejected files can return HTTP 200 with `batch_delta: null`. An offline transcript with no cached answers can return `transcript_notice`. [Ingest implementation](../copilot/api/app.py) · [Voice reference](agents/VOICE.md)

### Anatomy of a review delta

The evidence response contains a `batch_delta` object at the top level alongside project state. It includes `batch_id`, `source`, `photos`, `toast_kind`, `toast_title`, `toast_subtitle`, `affected_item_ids`, `new_flags`, `rejected_photos`, `new_conflicts`, `exterior_angles`, `review_roof`, and `finish_readiness`. A retake entry identifies the filename, reason, and flag key. Use the full `review_batches` from the response for the pending queue. The server derives that list from current review state, so work resolved elsewhere can disappear from an older batch. [Delta builder](../copilot/api/app.py) · [Queue and revisions](ARCHITECTURE.md#project-state-and-the-review-queue)

## Review, finish, and export

| Method and suffix | Behavior |
| --- | --- |
| `POST /items/review` | Review one checklist field or flag. The request takes `action` and the corresponding item ID or flag key. |
| `POST /items/confirm` | JSON array of confirmation decisions. All current values and versions are checked before the API applies the confirmations. |
| `POST /roof/review` | JSON with `field` of `mossiness` or `roof_condition`, plus `action` of `confirm`, `override`, or `dismiss`. Override takes `value`. The optional `expected` assessment protects against a stale update. |
| `POST /review-queue/{batch_id}/keep` | Removes eligible estimates from the batch. They retain `ai_estimate`. |
| `DELETE /rejected-photos/{name}` | Removes a currently rejected photo from the active visit and recomputes. |
| `POST /capture-360/{action}` | Accepts `skip` or `resume` for exterior guidance. |
| `POST /finish` | Sets `finished` from readiness and returns state with `ready` and `blocking_sections`. A blocked Finish is a normal response. |
| `GET /export` | Returns structured handoff data with project metadata, verification metrics, roof and Maps data, items, flags, and evidence. The UI uses Finish readiness to guide the handoff. |

For `confirm` and `override`, supply the current item ID and `expected_version`. Confirm uses the current value. Override also needs the intended value in the checklist type. Use capture to change an image attachment. The `dismiss` action clears an eligible estimate for a field, while keeping AI estimates in a batch uses the separate `keep` route. For a callout, send `acknowledge_flag` with `flag_key`, or `append_note` with `note_item_id` and `note_text` and optionally the flag key. [Review request and validation](../copilot/api/app.py) · [Shared readiness rules](../copilot/review.py)

### Responses to handle

| Status | Example |
| --- | --- |
| 400 | Malformed form values, invalid target slot, or no input to analyze. |
| 404 | Unknown project, photo, or missing dossier. |
| 409 | The item version or roof assessment changed, or the requested photo no longer needs a retake. Read the current state before retrying a review. |
| 422 | Address lookup could not verify the address, the confirmation lacks a usable value, or a date of birth is invalid. |
| 502 | Audio transcription failed. |
| 503 | A live follow-up pull is missing the needed ElevenLabs configuration. |

## Offline example

With the project API running, this PowerShell example creates a visit, uses a committed test photo, and shows the extracted field and its evidence.

```powershell
$api = 'http://127.0.0.1:8010'
$project = Invoke-RestMethod -Method Post -Uri "$api/api/projects" `
  -ContentType 'application/json' -Body '{"name":"Meter demo","mode":"offline"}'
$visit = "$api/api/projects/$($project.id)"
$batch = Invoke-RestMethod -Method Post -Uri "$visit/ingest" -Form @{
  demo_photos = '["syn_meter_digital_readable.jpg"]'
}
$batch.checklist.items |
  Where-Object { $_.title -eq 'Meter number' } |
  Select-Object id, value, status, review_state, version, evidence
```

To inspect the remaining work, read `$batch.review_batches` and `$batch.finish_readiness`. The focused API tests cover this path with generated data and exercise partial uploads, stale edits, retakes, and reopening a project. [Project tests](../tests/test_api.py) · [Test photo](../eval/synthetic/photos/syn_meter_digital_readable.jpg)

## Viewers and standalone routes

- `GET /api/projects/{pid}/dossier` and `/view3d` expose project Maps data and the 3D page. `GET /maps-viewer`, `GET /viewer3d.js`, and `POST /maps/dossier` support the standalone viewer inside the main app. The Maps room and facade routes use JSON photo data URLs. [Maps reference](agents/SITE_GEO.md)
- `GET /api/projects/{pid}/lena/session`, `/mia`, and `/mia/widget` provide follow-up questions or the embedded widget. [Voice reference](agents/VOICE.md)
- `GET /api/demo-photos`, `/api/demo-addresses`, `/api/demo-transcripts`, and `/api/photos/{name}` provide demo fixtures or photo bytes for the local visit interface. [Project implementation](../copilot/api/app.py)
- The standalone guided app runs at `copilot.guided.api:app`. Its `/api/guided` routes expose parts and sessions with photos, answers, skip, reopen, summary, and confirm actions. Guided session confirmation locks the session and returns its summary. [Guided API](../copilot/guided/api.py) · [Guided session](../copilot/guided/session.py)
