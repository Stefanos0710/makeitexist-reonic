// Read-only views of Langfuse for the portal, so the tabs show what Langfuse holds now.
//   GET /api/live/trace?id=<trace id>   one run: its steps and scores
//   GET /api/live/summary               score totals over the last 13 days
import 'dotenv/config'
import { scrub } from './judge.mjs'

const base = (process.env.LANGFUSE_BASE_URL || 'https://cloud.langfuse.com').replace(/\/$/, '')
const auth = 'Basic ' + Buffer.from(`${process.env.LANGFUSE_PUBLIC_KEY}:${process.env.LANGFUSE_SECRET_KEY}`).toString('base64')
const since = () => new Date(Date.now() - 13 * 864e5).toISOString()

async function pages(path, params) {
  const all = []
  let cursor
  for (let n = 0; n < 10; n++) {
    const r = await fetch(`${base}${path}?${new URLSearchParams({ ...params, ...(cursor ? { cursor } : {}) })}`, { headers: { Authorization: auth }, signal: AbortSignal.timeout(15000) })
    if (!r.ok) throw new Error(r.status === 429 ? 'Langfuse is busy (too many requests)' : `Langfuse answered ${r.status}`)
    const j = await r.json()
    all.push(...j.data)
    cursor = j.meta?.cursor
    if (!cursor) break
  }
  return all
}

// Several open tabs share one request: answers are kept for 20 seconds.
const cache = new Map()
function cached(key, make) {
  const hit = cache.get(key)
  if (hit && Date.now() - hit.at < 20000) return hit.value
  const value = make().catch((e) => { cache.delete(key); throw e })
  cache.set(key, { at: Date.now(), value })
  return value
}

const text = (v) => (v == null ? null : scrub(typeof v === 'string' ? v : JSON.stringify(v)).slice(0, 20000))
const score = (s) => ({ name: s.name, value: s.dataType === 'BOOLEAN' ? (s.value === true || s.value === 1 || s.value === 'true' ? 1 : 0) : s.value, dataType: s.dataType, on: s.subject?.kind || 'trace', at: s.timestamp })

export const liveTrace = (traceId) => cached(traceId, async () => {
  const [obs, scores] = await Promise.all([
    pages('/api/public/v2/observations', { traceId, limit: '100', fields: 'core,basic,time,io,model,usage', fromStartTime: since(), toStartTime: new Date(Date.now() + 6e4).toISOString() }),
    pages('/api/public/v3/scores', { traceId, limit: '100', fields: 'core,subject' }),
  ])
  const project = obs.find((o) => o.projectId)?.projectId || scores.find((s) => s.projectId)?.projectId
  return {
    traceId, fetchedAt: new Date().toISOString(), traceUrl: project ? `${base}/project/${project}/traces/${traceId}` : null,
    observations: obs.map((o) => ({
      id: o.id, parent: o.parentObservationId || null, type: o.type, name: o.name, start: o.startTime, end: o.endTime || o.startTime,
      model: o.providedModelName || o.model || null,
      usage: o.usageDetails?.input || o.usageDetails?.output ? { input: o.usageDetails.input || 0, output: o.usageDetails.output || 0 } : null,
      cost: o.totalCost || o.costDetails?.total || null, input: text(o.input), output: text(o.output),
    })),
    scores: scores.map(score),
  }
})

export const liveSummary = () => cached('summary', async () => {
  const rows = await pages('/api/public/v3/scores', { limit: '100', fromTimestamp: since(), fields: 'core' })
  const out = {}
  for (const s of rows.map(score)) {
    const e = (out[s.name] ||= { n: 0, sum: 0, numeric: s.dataType !== 'CATEGORICAL' })
    e.n++
    if (e.numeric) e.sum += Number(s.value) || 0
  }
  return { fetchedAt: new Date().toISOString(), scores: out }
})
