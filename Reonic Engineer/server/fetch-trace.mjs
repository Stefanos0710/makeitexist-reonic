// Copies one recorded Langfuse run into public/results, so the Agent log can show it as a tree with a timeline.
// Usage: node server/fetch-trace.mjs <visitId> <traceId>
import fs from 'node:fs'
import 'dotenv/config'
import { scrub } from './judge.mjs'

const [visitId, traceId] = process.argv.slice(2)
if (!visitId || !traceId) { console.error('Usage: node server/fetch-trace.mjs <visitId> <traceId>'); process.exit(1) }
const base = (process.env.LANGFUSE_BASE_URL || 'https://cloud.langfuse.com').replace(/\/$/, '')
const auth = 'Basic ' + Buffer.from(`${process.env.LANGFUSE_PUBLIC_KEY}:${process.env.LANGFUSE_SECRET_KEY}`).toString('base64')

const all = []
let cursor
do {
  const q = new URLSearchParams({ traceId, limit: '100', fields: 'core,basic,time,io,model,usage', fromStartTime: new Date(Date.now() - 13 * 864e5).toISOString(), toStartTime: new Date(Date.now() + 6e4).toISOString(), ...(cursor ? { cursor } : {}) })
  const r = await fetch(`${base}/api/public/v2/observations?${q}`, { headers: { Authorization: auth } })
  if (!r.ok) { console.error('Langfuse', r.status, (await r.text()).slice(0, 300)); process.exit(1) }
  const j = await r.json()
  all.push(...j.data)
  cursor = j.meta?.cursor
} while (cursor)
if (!all.length) { console.error('No records found for this run.'); process.exit(1) }

const text = (v) => (v == null ? null : scrub(typeof v === 'string' ? v : JSON.stringify(v)).slice(0, 20000))
const observations = all.map((o) => ({
  id: o.id, parent: o.parentObservationId || null, type: o.type, name: o.name,
  start: o.startTime, end: o.endTime || o.startTime,
  model: o.providedModelName || o.model || null,
  usage: o.usageDetails?.input || o.usageDetails?.output ? { input: o.usageDetails.input || 0, output: o.usageDetails.output || 0 } : null,
  cost: o.totalCost || o.costDetails?.total || null,
  input: text(o.input), output: text(o.output),
}))
const project = all.find((o) => o.projectId)?.projectId
const out = { traceId, fetchedAt: new Date().toISOString(), traceUrl: project ? `${base}/project/${project}/traces/${traceId}` : null, observations }
fs.writeFileSync(`public/results/${visitId}.trace.json`, JSON.stringify(out))
const leaf = observations.filter((o) => o.type === 'GENERATION' && !observations.some((c) => c.parent === o.id))
console.log('saved', observations.length, 'records | model calls', leaf.length, '| with input', observations.filter((o) => o.input).length, '| project link', !!out.traceUrl, '| models', [...new Set(leaf.map((o) => o.model))].join(', '))
