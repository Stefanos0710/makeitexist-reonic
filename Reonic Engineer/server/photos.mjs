#!/usr/bin/env node
// Photo agent: looks at each photo of a visit, says which checklist slot it belongs to, whether it is usable, and what it reads.
//   node server/photos.mjs v1
import { sdk, langfuse, hasKeys, baseUrl } from './tracing.mjs'
import { startActiveObservation, propagateAttributes, getActiveTraceId } from '@langfuse/tracing'
import OpenAI from 'openai'
import fs from 'node:fs'

const visitId = process.argv[2]
const N = { v1: 1, v2: 2, v3: 3 }[visitId]
if (!N) { console.error('Usage: node server/photos.mjs <v1|v2|v3>'); process.exit(1) }
const gateway = process.env.LANGFUSE_GATEWAY_KEY
const MODEL = process.env.OPENAI_MODEL || (gateway ? 'openai:gpt-4.1-mini' : 'gpt-4.1-mini')
const openai = gateway ? new OpenAI({ apiKey: gateway, baseURL: `${process.env.LANGFUSE_GATEWAY_HOST || 'https://gateway.cloud.langfuse.com'}/openai/v1` }) : new OpenAI()

// Hand labels from src/data/photos.js (a draft by eye: used here as a provisional reference, not as truth).
const src = fs.readFileSync('src/data/photos.js', 'utf8')
const photos = [...src.matchAll(/P\((\d+), ('unknown'|\d+), '(\w+)', '([^']*)'/g)].map((m) => ({ id: 'p' + m[1].padStart(2, '0'), visit: m[2] === "'unknown'" ? null : Number(m[2]), slot: m[3], title: m[4] })).filter((p) => p.visit === N)
const SLOTS = ['cover', 'nocover', 'tile', 'scaffold', 'cabinet', 'm180', 'm280', 'box', 'other']
const SCHEMA = { name: 'photo', strict: true, schema: { type: 'object', additionalProperties: false, required: ['slot', 'usable', 'issues', 'what_i_see', 'reading', 'confidence', 'reasoning'], properties: {
  slot: { type: 'string', enum: SLOTS }, usable: { type: 'boolean' }, issues: { type: 'array', items: { type: 'string', enum: ['glare', 'finger', 'blur', 'too_far', 'door_closed', 'unreadable', 'obstructed', 'none'] } },
  what_i_see: { type: 'string' }, reading: { type: ['string', 'null'] }, confidence: { type: 'number' }, reasoning: { type: 'string' } } } }
const SYSTEM = `You are the photo agent for a roof and meter-cabinet site visit. Look at one photo and decide:
slot: cover = a roof face where PV could go; nocover = a roof that should stay uncovered (outbuilding, garage); tile = close-up of roof tiles; scaffold = space along a wall for scaffolding; cabinet = open meter cabinet; m180 = meter display or disc showing the 1.8.0 reading; m280 = 2.8.0 reading; box = service connection box with fuses; other = anything else (boilers, cellar, garden, other buildings).
usable: false when glare, a finger, blur, a closed door or an obstruction stops a planner from reading what they need.
reading: only digits or text you can actually read on a meter or fuse label, otherwise null. Never guess a number.
confidence 0 to 1. reasoning: one plain sentence a planner can check.`

const out = []
await propagateAttributes({ sessionId: visitId, tags: ['photos', 'vision-agent'] }, async () => {
  await startActiveObservation(`photos-${visitId}`, async (root) => {
    const traceId = getActiveTraceId()
    root.update({ input: { visit: visitId, photos: photos.length } })
    const q = [...photos]
    const worker = async () => {
      for (let p; (p = q.shift()); ) {
        const b64 = fs.readFileSync(`public/photos/${p.id}.jpg`).toString('base64')
        await startActiveObservation(`photo_${p.id}`, async (gen) => {
          gen.update({ model: MODEL, input: `[image ${p.id}.jpg] ${SYSTEM.slice(0, 120)}…` }) // never log the image bytes
          const r = await openai.chat.completions.create({ model: MODEL, temperature: 0, response_format: { type: 'json_schema', json_schema: SCHEMA }, messages: [{ role: 'system', content: SYSTEM }, { role: 'user', content: [{ type: 'text', text: 'Classify this photo.' }, { type: 'image_url', image_url: { url: `data:image/jpeg;base64,${b64}`, detail: 'low' } }] }] })
          const a = JSON.parse(r.choices[0].message.content)
          gen.update({ output: a, usageDetails: { input: r.usage.prompt_tokens, output: r.usage.completion_tokens } })
          out.push({ id: p.id, title: p.title, handSlot: p.slot, ...a, obsId: gen.id })
          if (hasKeys) {
            const slotOk = a.slot === p.slot || (p.slot === 'tray' && a.usable === false)
            langfuse.score.create({ traceId, observationId: gen.id, name: 'photo_slot_matches_hand_label', value: slotOk ? 1 : 0, dataType: 'BOOLEAN', comment: `${p.id}: agent ${a.slot}, hand label ${p.slot}` })
            langfuse.score.create({ traceId, observationId: gen.id, name: 'agent_confidence', value: Math.max(0, Math.min(1, a.confidence)), comment: `${p.id}: ${a.reasoning}` })
          }
        }, { asType: 'generation' })
      }
    }
    await Promise.all([worker(), worker(), worker()])
    out.sort((a, b) => a.id.localeCompare(b.id))
    root.update({ output: { classified: out.length } })
    fs.writeFileSync(`public/results/${visitId}.photos.json`, JSON.stringify({ visitId, model: MODEL, ranAt: new Date().toISOString(), traceId: hasKeys ? traceId : null, traceUrl: hasKeys ? `${baseUrl}/trace/${traceId}` : null, photos: out }, null, 2))
    console.log(`${visitId}: ${out.length} photos. Slot agrees with the hand label on ${out.filter((o) => o.slot === o.handSlot).length}.`)
  }, { asType: 'agent' })
})
if (hasKeys) { await langfuse.score.flush(); await sdk.shutdown() }
