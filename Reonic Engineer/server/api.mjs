// Small local API (Vite middleware). Keeps the Langfuse keys on the server, never in the browser.
//   POST /api/verdict   planner decision on one agent answer -> Langfuse scores + correction dataset
//   GET  /api/verdicts  all decisions saved so far
//   POST /api/ask       "Ask why" question -> OpenAI agent
//   GET/POST /api/comments  saved questions and answers
//   GET/POST /api/report    the published installer report per visit
import { liveTrace, liveSummary } from './live.mjs'
import 'dotenv/config'
import fs from 'node:fs'
import path from 'node:path'
import { askAgent, errorText } from './agent.mjs'
import { consult, consultRecord } from './consult.mjs'

const FILE = path.resolve('server-data/verdicts.json')
const base = process.env.LANGFUSE_BASE_URL || 'https://cloud.langfuse.com'
const keys = Boolean(process.env.LANGFUSE_PUBLIC_KEY && process.env.LANGFUSE_SECRET_KEY)
const auth = () => 'Basic ' + Buffer.from(`${process.env.LANGFUSE_PUBLIC_KEY}:${process.env.LANGFUSE_SECRET_KEY}`).toString('base64')
const lf = async (p, body) => {
  const send = () => fetch(`${base}/api/public/${p}`, { method: 'POST', headers: { Authorization: auth(), 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  // One retry for a dropped connection. Safe to repeat: every score and dataset item has a fixed id.
  const r = await send().catch(async () => { await new Promise((done) => setTimeout(done, 1000)); return send() })
  if (!r.ok && r.status !== 409) throw new Error(`${p} ${r.status} ${(await r.text()).slice(0, 160)}`)
}
const readJson = (p, d) => { try { return JSON.parse(fs.readFileSync(path.resolve(p), 'utf8')) } catch { return d } }
const writeJson = (p, v) => { fs.mkdirSync(path.dirname(path.resolve(p)), { recursive: true }); fs.writeFileSync(path.resolve(p), JSON.stringify(v, null, 2)) }
const VISIT = /^v[123]$/
const read = () => readJson(FILE, [])
const body = (req) => new Promise((res, rej) => { let b = ''; req.on('data', (c) => (b += c)); req.on('end', () => { try { res(JSON.parse(b || '{}')) } catch (e) { rej(e) } }) })

async function toLangfuse(v, previous) {
  const run = JSON.parse(fs.readFileSync(path.resolve(`public/results/${v.visitId}.json`), 'utf8'))
  if (!run.traceId) return false
  const fact = run.facts?.[v.agentField]
  const common = { traceId: run.traceId, ...(fact?.obsId ? { observationId: fact.obsId } : {}) }
  const text = `${v.agentField}: agent "${v.agentValue ?? 'nothing'}" -> planner ${v.verdict}${v.humanValue ? ` "${v.humanValue}"` : ''}. ${v.reason || ''}`.trim()
  await lf('scores', { ...common, id: `pv-${v.visitId}-${v.agentField}`, name: 'planner_verdict', value: v.verdict, dataType: 'CATEGORICAL', comment: text })
  await lf('scores', { ...common, id: `pa-${v.visitId}-${v.agentField}`, name: 'planner_agrees', value: v.verdict === 'accepted' ? 1 : 0, dataType: 'BOOLEAN', comment: text })
  // A newer decision replaces the older test case, so a changed mind does not leave a wrong one behind.
  if (previous && previous.verdict !== 'accepted') await lf('dataset-items', { datasetName: 'planner-corrections', id: `corr-${previous.id}`, status: 'ARCHIVED', input: { visit: v.visitId, field: v.agentField }, expectedOutput: { value: previous.humanValue ?? null } })
  if (v.verdict !== 'accepted') {
    await lf('datasets', { name: 'planner-corrections', description: 'Answers where the planner disagreed with the agent. Use as regression tests.' })
    await lf('dataset-items', { datasetName: 'planner-corrections', id: `corr-${v.id}`, status: 'ACTIVE', input: { visit: v.visitId, field: v.agentField, quote: fact?.quote ?? null }, expectedOutput: { value: v.humanValue ?? null, note: v.verdict === 'rejected' ? 'agent answer should be empty' : undefined }, metadata: { agentValue: v.agentValue, agentConfidence: v.agentConfidence, reason: v.reason, traceId: run.traceId } })
  }
  return true
}

export function apiPlugin() {
  return {
    name: 'svc-api',
    configureServer(server) {
      server.middlewares.use('/api', async (req, res) => {
        const send = (code, obj) => { res.statusCode = code; res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(obj)) }
        try {
          // A JSON content type forces the browser to ask first, so another website cannot post here unnoticed.
          if (req.method === 'POST' && !String(req.headers['content-type']).startsWith('application/json')) return send(415, { error: 'JSON only' })
          const url = new URL(req.url, 'http://local')
          if (url.pathname === '/ask' && req.method === 'POST') {
            const b = await body(req)
            const record = VISIT.test(b.visitId) ? undefined : consultRecord(b.visitId)
            if (record === null || !b.question) return send(400, { error: 'visitId and question are required' })
            try { return send(200, await askAgent({ ...b, consultRecord: record })) } catch (e) { console.error('ask-why failed:', e.status || '', e.message); return send(200, { configured: true, error: errorText(e) }) }
          }
          if (url.pathname.startsWith('/consult')) return await consult(req, res, url, { send, body, lf, keys })
          if (url.pathname === '/comments') {
            if (req.method === 'GET') return send(200, readJson('server-data/comments.json', []))
            const b = await body(req)
            if (!b.id) return send(400, { error: 'id is required' })
            const rest = readJson('server-data/comments.json', []).filter((c) => c.id !== b.id)
            const next = b.remove ? rest : [...rest, b]
            writeJson('server-data/comments.json', next)
            return send(200, next)
          }
          if (url.pathname.startsWith('/live/') && req.method === 'GET') {
            if (!keys) return send(200, { error: 'Langfuse keys are not set' })
            const id = url.searchParams.get('id')
            if (url.pathname === '/live/trace' && !/^[0-9a-f]{32}$/.test(id)) return send(400, { error: 'a trace id is required' })
            try { return send(200, await (url.pathname === '/live/trace' ? liveTrace(id) : liveSummary())) } catch (e) { return send(200, { error: e.message }) }
          }
          if (url.pathname === '/report') {
            if (req.method === 'GET') {
              const v = url.searchParams.get('visit')
              return VISIT.test(v) ? send(200, readJson(`server-data/reports/${v}.json`, null)) : send(400, { error: 'visit is required' })
            }
            const b = await body(req)
            if (!VISIT.test(b.visitId) || !b.report) return send(400, { error: 'visitId and report are required' })
            const version = (readJson(`server-data/reports/${b.visitId}.json`, null)?.version || 0) + 1
            const saved = { ...b.report, visitId: b.visitId, version, publishedAt: new Date().toISOString() }
            writeJson(`server-data/reports/${b.visitId}.json`, saved)
            // Langfuse gets the fact that a version was published, never the report itself.
            const traceId = readJson(`public/results/${b.visitId}.json`, null)?.traceId
            if (keys && traceId) await lf('scores', { traceId, id: `report-${b.visitId}`, name: 'report_published', value: version, dataType: 'NUMERIC', comment: `Design report version ${version} published` }).catch((e) => console.error('report not recorded:', e.message))
            return send(200, saved)
          }
          if (req.url.startsWith('/verdicts') && req.method === 'GET') return send(200, read())
          if (req.url.startsWith('/verdict') && req.method === 'POST') {
            const b = await body(req)
            if (!b.visitId || !b.agentField || !['accepted', 'corrected', 'rejected'].includes(b.verdict)) return send(400, { error: 'visitId, agentField and verdict are required' })
            const all = read()
            const id = `${b.visitId}-${b.agentField}`
            const v = { ...b, id: `${id}-${Date.now()}`, at: new Date().toISOString() }
            const previous = all.find((x) => x.visitId === b.visitId && x.agentField === b.agentField)
            const next = [...all.filter((x) => !(x.visitId === b.visitId && x.agentField === b.agentField)), v]
            fs.mkdirSync(path.dirname(FILE), { recursive: true })
            fs.writeFileSync(FILE, JSON.stringify(next, null, 2))
            let sent = false, error = null
            if (keys) { try { sent = await toLangfuse(v, previous) } catch (e) { error = e.message } }
            return send(200, { ok: true, verdict: v, langfuse: sent, error })
          }
          send(404, { error: 'not found' })
        } catch (e) { send(500, { error: e.message }) }
      })
    },
  }
}
