// Visits captured in the consultant app. It writes them to consultant-app/out/handoff; this serves them to the
// planner dashboard and records the engineer's judgement of each answer in Langfuse.
//   GET  /api/consult                 list of visits
//   GET  /api/consult/visit?id=       one visit, with the engineer's judgements
//   GET  /api/consult/photo?id=&file= one of its photos
//   POST /api/consult/verdict         judge one answer -> Langfuse scores + correction dataset
//   POST /api/consult/judge           run the judge agent on a visit
//   GET  /api/consult/quality         judge and engineer results per consultant agent, over all visits
import fs from 'node:fs'
import path from 'node:path'
import { maskText } from './tracing.mjs'
import { PRIVATE, judgeVisit, judgeOf, judgeReady, uniqueItems, plain, scrub } from './judge.mjs'

const APP = path.resolve('../consultant-app')
const HANDOFF = path.join(APP, 'out/handoff')
const VERDICTS = path.resolve('server-data/consult-verdicts.json')
const ID = /^[0-9a-f]{10}$/
const readJson = (p, d) => { try { return JSON.parse(fs.readFileSync(p, 'utf8')) } catch { return d } }
const load = (id) => (ID.test(id || '') ? readJson(path.join(HANDOFF, `${id}.json`), null) : null)
const verdicts = () => readJson(VERDICTS, [])

function list() {
  let files = []
  try { files = fs.readdirSync(HANDOFF).filter((f) => f.endsWith('.json')) } catch { return [] }
  return files.map((f) => readJson(path.join(HANDOFF, f), null)).filter(Boolean).map((v) => ({
    id: v.id, name: v.name, updated: v.updated, finished: v.finished, photos: v.photos.length,
    open: v.items.filter((i) => i.status === 'conflict' || i.status === 'needs_human').length,
  })).sort((a, b) => b.updated.localeCompare(a.updated))
}

// {slot: [files]} or [files] -> the file names, so comments stay readable
const readable = (x) => (x && typeof x === 'object' ? Object.values(x).flat().join(', ') : String(x))

async function score(v, previous, visit, item, lf) {
  // The last run that produced an answer from this agent is the one being judged.
  const run = [...visit.runs].reverse().find((r) => r.trace_id)
  if (!run) return false
  const obs = run.steps.find((s) => s.agent === item.source_agent)?.observation_id
  const common = { traceId: run.trace_id, ...(obs ? { observationId: obs } : {}) }
  const hide = PRIVATE.test(item.title)
  const shown = hide ? '[masked]' : readable(item.value)
  // An answer the consultant typed or confirmed is theirs: score it under its own name so it never counts for an agent.
  const own = item.source_agent === 'user'
  const name = own ? 'engineer_on_consultant' : 'engineer'
  const text = maskText(`${item.title}: ${own ? 'consultant' : 'agent'} "${shown}" -> engineer ${v.verdict}${v.humanValue && !hide ? ` "${v.humanValue}"` : ''}. ${v.reason || ''}`.trim())
  const id = `cv-${v.visitId}-${v.itemId}`
  await lf('scores', { ...common, id, name: `${name}_verdict`, value: v.verdict, dataType: 'CATEGORICAL', comment: text })
  await lf('scores', { ...common, id: `${id}-ok`, name: `${name}_agrees`, value: v.verdict === 'accepted' ? 1 : 0, dataType: 'BOOLEAN', comment: text })
  // Only disagreements about an agent's answer make a test case, and never for private questions.
  const testCase = (x) => x && x.verdict !== 'accepted' && !own && !hide
  const entry = (x) => ({ datasetName: 'consultant-corrections', id: `corr-${id}`, input: { question: item.title, agent: item.source_agent, proof: maskText((item.evidence || []).map((e) => e.quote || e.file).filter(Boolean).join(' | ')) }, expectedOutput: { value: x.humanValue ? maskText(x.humanValue) : null }, metadata: { traceId: run.trace_id, confidence: item.confidence } })
  if (testCase(v)) {
    await lf('datasets', { name: 'consultant-corrections', description: 'Consultant-visit answers the engineer disagreed with. Use as regression tests.' })
    await lf('dataset-items', { ...entry(v), status: 'ACTIVE' }) // ACTIVE also revives an archived one
  } else if (testCase(previous)) await lf('dataset-items', { ...entry(previous), status: 'ARCHIVED' }) // the engineer changed their mind
  return true
}

function quality() {
  const agents = {}
  const row = (a) => (agents[a] ||= { agent: a, checked: 0, right: 0, judged: 0, supported: 0, disagreements: [] })
  const weak = []
  for (const v of list()) {
    const visit = load(v.id)
    if (!visit) continue
    const items = new Map(visit.items.map((i) => [i.id, i]))
    for (const x of verdicts().filter((x) => x.visitId === v.id)) {
      const item = items.get(x.itemId)
      if (!item) continue
      const r = row(x.agent)
      r.checked++
      if (x.verdict === 'accepted') r.right++
      else r.disagreements.push({ visit: visit.name, question: item.title, answer: PRIVATE.test(item.title) ? 'hidden' : plain(item.value), yours: x.verdict === 'rejected' ? 'should be empty' : x.humanValue })
    }
    for (const [id, j] of Object.entries(judgeOf(v.id)?.results || {})) {
      const item = items.get(id)
      if (!item || JSON.stringify(item.value) !== j.value) continue // the answer changed since it was judged
      const r = row(j.agent)
      r.judged++
      if (j.supports) r.supported++
      else weak.push({ visit: visit.name, question: item.title, answer: plain(item.value), reason: j.reason })
    }
  }
  return { visits: list().length, agents: Object.values(agents), weak }
}

/** What the "Ask why" agent is allowed to see about a consultant visit. No customer name, address or private answer. */
export function consultRecord(id) {
  const v = load(id)
  if (!v) return null
  const judged = judgeOf(id)?.results || {}
  const mine = verdicts().filter((x) => x.visitId === id)
  return {
    answers: uniqueItems(v.items).filter((i) => !PRIVATE.test(i.title) && (i.status !== 'missing' || i.required)).map((i) => ({
      question: i.title, value: i.value == null ? null : scrub(plain(i.value)), status: i.status, from: i.source_agent, confidence: i.confidence, consultant: i.review_state, note: i.note ? scrub(i.note) : undefined,
      proof: i.evidence.map((e) => scrub([e.type, e.file, e.quote].filter(Boolean).join(': '))).slice(0, 4),
      judge: judged[i.id] && judged[i.id].value === JSON.stringify(i.value) ? { supports: judged[i.id].supports, reason: judged[i.id].reason } : undefined,
      engineer: mine.find((x) => x.itemId === i.id)?.verdict,
    })),
    warnings: v.flags.map((f) => scrub(f.text)),
    howItWorked: ['photo sorter names each photo', 'electrical, roof, voice and site agents answer', 'cross-check flags disagreements', 'answers under 70% are held for a person', 'consultant reviews', 'finish check before handover'],
  }
}

export async function consult(req, res, url, { send, body, lf, keys }) {
  if (url.pathname === '/consult') return send(200, list())
  if (url.pathname === '/consult/visit') {
    const v = load(url.searchParams.get('id'))
    if (!v) return send(404, { error: 'visit not found' })
    return send(200, { ...v, verdicts: verdicts().filter((x) => x.visitId === v.id), judge: judgeOf(v.id), judgeReady, langfuse: keys })
  }
  if (url.pathname === '/consult/photo') {
    const photo = load(url.searchParams.get('id'))?.photos.find((p) => p.name === url.searchParams.get('file'))
    const full = photo && path.resolve(APP, photo.path)
    if (!full || !full.startsWith(APP + path.sep) || !/\.(jpe?g|png)$/i.test(full) || !fs.existsSync(full)) return send(404, { error: 'photo not found' })
    res.setHeader('Content-Type', /png$/i.test(full) ? 'image/png' : 'image/jpeg')
    return fs.createReadStream(full).pipe(res)
  }
  if (url.pathname === '/consult/quality') return send(200, quality())
  if (url.pathname === '/consult/judge' && req.method === 'POST') {
    const visit = load((await body(req)).visitId)
    if (!visit) return send(404, { error: 'visit not found' })
    if (!judgeReady) return send(200, { error: 'No model key for the judge. Add OPENAI_API_KEY or LANGFUSE_GATEWAY_KEY to the .env file.' })
    try { return send(200, { ok: true, judge: await judgeVisit(visit) }) } catch (e) { console.error('judge failed:', e.message); return send(200, { error: e.message.slice(0, 200) }) }
  }
  if (url.pathname === '/consult/verdict' && req.method === 'POST') {
    const b = await body(req)
    const visit = load(b.visitId)
    const item = visit?.items.find((i) => i.id === b.itemId)
    if (!item || !['accepted', 'corrected', 'rejected'].includes(b.verdict)) return send(400, { error: 'visitId, itemId and verdict are required' })
    const v = { visitId: visit.id, itemId: item.id, verdict: b.verdict, humanValue: String(b.humanValue || '').slice(0, 500), reason: String(b.reason || '').slice(0, 500), agent: item.source_agent, at: new Date().toISOString() }
    const previous = verdicts().find((x) => x.visitId === v.visitId && x.itemId === v.itemId)
    const next = [...verdicts().filter((x) => !(x.visitId === v.visitId && x.itemId === v.itemId)), v]
    fs.mkdirSync(path.dirname(VERDICTS), { recursive: true })
    fs.writeFileSync(VERDICTS, JSON.stringify(next, null, 2))
    let sent = false, error = null
    if (keys) { try { sent = await score(v, previous, visit, item, lf) } catch (e) { error = e.message } }
    return send(200, { ok: true, verdict: v, langfuse: sent, error })
  }
  return send(404, { error: 'not found' })
}
