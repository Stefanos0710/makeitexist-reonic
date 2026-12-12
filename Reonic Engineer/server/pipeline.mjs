#!/usr/bin/env node
// Live pipeline for one visit, every step traced in Langfuse.
//   node server/pipeline.mjs v1
// Needs OPENAI_API_KEY and the three LANGFUSE_* variables in .env.
import { loadSkill } from './skill.mjs'
import { sdk, langfuse, hasKeys, baseUrl } from './tracing.mjs'
import { startActiveObservation, propagateAttributes, getActiveTraceId } from '@langfuse/tracing'
import OpenAI from 'openai'
import fs from 'node:fs'
import { GROUND_TRUTH } from './groundtruth.mjs'

const visitId = process.argv[2]
const FILES = { v1: 'transcript-1.json', v2: 'transcript-2.json', v3: 'transcript-3.json' }
if (!FILES[visitId]) { console.error('Usage: node server/pipeline.mjs <v1|v2|v3>'); process.exit(1) }
const gateway = process.env.LANGFUSE_GATEWAY_KEY
if (!gateway && !process.env.OPENAI_API_KEY) { console.error('Set LANGFUSE_GATEWAY_KEY (or OPENAI_API_KEY) in .env'); process.exit(1) }
if (!hasKeys) console.warn('LANGFUSE_PUBLIC_KEY is missing: running without Langfuse tracing and scores.')

const MODEL = process.env.OPENAI_MODEL || (gateway ? 'openai:gpt-4.1-mini' : 'gpt-4.1-mini')
const VARIANT = (process.env.PROMPT_VARIANT || 'a').toLowerCase()
const PIPELINE = 'pipeline:v1-separate-steps'
const MAIN = VARIANT === 'a'
const USE_SKILL = VARIANT.startsWith('skill')
// Model calls go through the Langfuse AI Gateway when a gateway key is set, otherwise straight to OpenAI.
const openai = gateway
  ? new OpenAI({ apiKey: gateway, baseURL: `${process.env.LANGFUSE_GATEWAY_HOST || 'https://gateway.cloud.langfuse.com'}/openai/v1` })
  : new OpenAI()
const FIELDS = ['tile', 'pitch_deg', 'cabinet_replacement', 'cabinet_number', 'meter_number', 'reading_1_8_0', 'reading_2_8_0', 'active_meters', 'meters_merge', 'meter_change', 'module_14a', 'control_box', 'existing_pv', 'heritage_listed', 'ownership', 'scaffolding_possible', 'power_of_attorney']

const SCHEMA = {
  name: 'facts', strict: true,
  schema: {
    type: 'object', additionalProperties: false, required: ['facts'],
    properties: { facts: { type: 'array', items: {
      type: 'object', additionalProperties: false, required: ['field', 'value', 'speaker', 'timeSeconds', 'quote', 'certainty', 'reasoning', 'confidence'],
      properties: {
        field: { type: 'string', enum: FIELDS }, value: { type: 'string' }, speaker: { type: 'string' },
        timeSeconds: { type: 'number' }, quote: { type: 'string' }, certainty: { type: 'string', enum: ['stated', 'hedged', 'hearsay', 'deferred'] },
        reasoning: { type: 'string' }, confidence: { type: 'number' },
      } } } },
  },
}
const SYSTEM = `You extract facts from a home-visit transcript between an electric consultant (Speaker 1) and a homeowner.
Ignore small talk. Only emit a fact when the transcript states it. Never guess. Use only these fields: ${FIELDS.join(', ')}.
Rules: quote the exact words and copy the segment's timeSeconds. Turn spoken digits into digit strings.
certainty: stated = said plainly; hedged = "I think", "about"; hearsay = someone else's claim; deferred = someone else decides later (e.g. "the electrician has to look at that").
Value formats (normalise, do not copy speech):
tile: Beaver tail | Flat tile | Pantile | Frankfurt pan tile | Other. pitch_deg: number only. cabinet_replacement: Yes | No | Not sure (Not sure when the electrician or someone else decides later, with certainty deferred).
cabinet_number: ONLY a number printed on the cabinet label. Never a meter number, never a count of meter slots. Usually absent.
meter_number: the letters and digits as read out. reading_1_8_0 and reading_2_8_0: digits only. active_meters: integer. meters_merge, meter_change, existing_pv (PV at THIS house), heritage_listed, scaffolding_possible (only if an access width is stated), power_of_attorney (Yes only if produced at the visit, otherwise skip): Yes | No.
module_14a: Module 1 | Module 2, only when chosen. control_box: EEBUS | Relay, only when stated; if the electrician decides later use certainty deferred. ownership: Owner and primary residence | Owner only | Not the owner.
If a value is corrected later, emit both facts. If nothing is said about a field, emit nothing.
For every fact also give reasoning (one plain sentence for a planner: why this quote means this value) and confidence (0 to 1: how likely the value is correct; use below 0.6 for hedged, hearsay or ambiguous statements).${VARIANT === 'b' ? `
Strict mode: if two statements disagree, prefer the later one from the consultant and lower the confidence of the earlier one. Never output a confidence above 0.9 unless the value is repeated or confirmed by a second statement.` : ''}`

let skill = null
const systemPrompt = () => (skill ? `${SYSTEM}\n\n# Skill: ${skill.name}\n${skill.text.replace(/^---[\s\S]*?---\s*/, '')}` : SYSTEM)
const typed = (type, name, fn) => startActiveObservation(name, fn, { asType: type })
const t0 = Date.now()
const steps = []
const gens = []
const decisions = {}
const summaries = {}
let rawFacts = []
const timed = async (name, fn) => { const s = Date.now(); const r = await fn(); steps.push({ name, ms: Date.now() - s }); return r }

await propagateAttributes({ sessionId: visitId, tags: ['roof', 'meter', PIPELINE, `prompt:${VARIANT}`] }, async () => {
  await typed('agent', `visit-${visitId}`, async (root) => {
    const traceId = getActiveTraceId()
    root.update({ input: { visit: visitId, pipeline: PIPELINE } })

    if (USE_SKILL) await typed('tool', 'load_skill', async (sp) => {
      skill = await loadSkill('reading-a-site-visit', { baseUrl, publicKey: process.env.LANGFUSE_PUBLIC_KEY, secretKey: process.env.LANGFUSE_SECRET_KEY })
      sp.update({ input: skill.name, output: { source: skill.source, version: skill.version }, metadata: { characters: skill.text.length } })
      console.log(`Skill ${skill.name} from ${skill.source}${skill.version ? ` v${skill.version}` : ''}`)
    })

    // 1 ingest
    const data = await timed('ingest', () => typed('tool', 'ingest', async (sp) => {
      const d = JSON.parse(fs.readFileSync(`public/data/${FILES[visitId]}`, 'utf8'))
      if (!Array.isArray(d.segments)) throw new Error('transcript has no segments')
      sp.update({ input: FILES[visitId], output: { segments: d.segments.length } })
      summaries.ingest = `Read ${d.segments.length} transcript segments (${Math.round(d.segments.at(-1).timeSeconds / 60)} min).`
      return d
    }))

    // 5 transcript_extract (LLM, structured output), in chunks to keep prompts small
    const facts = await timed('transcript_extract', () => typed('agent', 'transcript_extract', async (sp) => {
      const out = []
      const size = 110
      for (let i = 0; i < data.segments.length; i += size) {
        const chunk = data.segments.slice(i, i + size)
        const text = chunk.map((s) => `[${s.timeSeconds}] ${s.speaker}: ${s.text}`).join('\n')
        await startActiveObservation(`extract_chunk_${i / size + 1}`, async (gen) => {
          gen.update({ model: MODEL, input: [{ role: 'system', content: systemPrompt() }, { role: 'user', content: text }], metadata: { from: chunk[0].timeSeconds, to: chunk.at(-1).timeSeconds } })
          const g0 = Date.now()
          const r = await openai.chat.completions.create({ model: MODEL, temperature: 0, response_format: { type: 'json_schema', json_schema: SCHEMA }, messages: [{ role: 'system', content: systemPrompt() }, { role: 'user', content: text }] })
          const parsed = JSON.parse(r.choices[0].message.content)
          gen.update({ output: parsed, usageDetails: { input: r.usage.prompt_tokens, output: r.usage.completion_tokens } })
          parsed.facts.forEach((f) => { f.obsId = gen.id; f.chunk = `extract_chunk_${i / size + 1}` })
          out.push(...parsed.facts)
          gens.push({ name: `extract_chunk_${i / size + 1}`, from: chunk[0].timeSeconds, to: chunk.at(-1).timeSeconds, model: MODEL, inputTokens: r.usage.prompt_tokens, outputTokens: r.usage.completion_tokens, ms: Date.now() - g0, facts: parsed.facts.length })
        }, { asType: 'generation' })
      }
      sp.update({ output: { facts: out.length } })
      rawFacts = out
      summaries.transcript_extract = `The model read the conversation in ${gens.length} parts and pulled out ${out.length} statements about the roof and meter cabinet.`
      return out
    }))

    // 6 cross_check: rules, no model. Later correction wins, consultant beats homeowner, deferred is not an answer.
    const fields = await timed('cross_check', () => typed('tool', 'cross_check', async (sp) => {
      const by = {}
      facts.forEach((f) => (by[f.field] ||= []).push(f))
      const resolved = {}
      for (const [field, list] of Object.entries(by)) {
        list.sort((a, b) => a.timeSeconds - b.timeSeconds)
        const isConsultant = (f) => f.speaker.includes('1')
        const deferred = list.find((f) => f.certainty === 'deferred')
        const strong = list.filter((f) => f.certainty === 'stated')
        const pick = (strong.filter(isConsultant).at(-1)) || strong.at(-1) || list.at(-1)
        const cand = list.map((f) => ({ value: f.value, speaker: f.speaker, t: f.timeSeconds, certainty: f.certainty }))
        if (deferred && !strong.length) { resolved[field] = { status: 'deferred', value: null, evidence: deferred }; decisions[field] = { result: 'Decided later', rule: 'Someone else decides later, so this is not an answer.', candidates: cand } }
        else {
          resolved[field] = { status: 'filled', value: pick.value, evidence: pick, others: list.filter((f) => f !== pick).map((f) => f.value) }
          const rule = list.length === 1 ? 'Only one statement.' : strong.filter(isConsultant).at(-1) ? 'Several statements: the consultant\'s latest clear statement wins.' : 'Several statements: the latest clear statement wins.'
          decisions[field] = { result: pick.value, rule, candidates: cand }
        }
      }
      sp.update({ output: resolved })
      summaries.cross_check = `Compared statements per field and applied the rules: consultant over homeowner, later correction wins, "decided later" is not an answer.`
      return resolved
    }))

    // 7 checklist_fill: a filled answer needs evidence, otherwise it is missing
    const filled = await timed('checklist_fill', () => typed('tool', 'checklist_fill', async (sp) => {
      const out = {}
      // Rule: a cabinet number must come from a label. Slot counts and meter numbers are not cabinet numbers.
      if (fields.cabinet_number && !/cabinet (number|no\b)|label|plate|sticker/i.test(fields.cabinet_number.evidence?.quote || '')) { decisions.cabinet_number = { result: 'Not provided', rule: 'Rejected: the quote is not about a label on the cabinet, so it is not a cabinet number.', candidates: decisions.cabinet_number?.candidates || [] }; fields.cabinet_number = { status: 'missing', value: null, rejected: fields.cabinet_number.evidence?.quote } }
      FIELDS.forEach((k) => { const f = fields[k]; out[k] = f && f.status === 'filled' && f.evidence?.quote ? f : f && f.status === 'deferred' ? f : { status: 'missing', value: null } })
      sp.update({ output: Object.fromEntries(Object.entries(out).map(([k, v]) => [k, v.status])) })
      summaries.checklist_fill = `${Object.values(out).filter((f) => f.status === 'filled').length} fields filled with a quote, ${Object.values(out).filter((f) => f.status === 'deferred').length} decided later, ${Object.values(out).filter((f) => f.status === 'missing').length} left empty.`
      return out
    }))

    // 7b judge: a second model checks that each quote really supports the value. Scores sit on the step that produced the answer.
    const judged = await timed('judge', () => typed('evaluator', 'judge', async (sp) => {
      const items = Object.entries(filled).filter(([, f]) => f.status === 'filled' && f.evidence?.quote).map(([k, f]) => ({ field: k, value: f.value, quote: f.evidence.quote }))
      if (!items.length) return {}
      const JS = { name: 'judge', strict: true, schema: { type: 'object', additionalProperties: false, required: ['verdicts'], properties: { verdicts: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['field', 'supports', 'reason'], properties: { field: { type: 'string' }, supports: { type: 'boolean' }, reason: { type: 'string' } } } } } } }
      const msgs = [{ role: 'system', content: 'You audit a checklist. For each item say whether the quote, on its own, clearly supports the value. Be strict: a count of slots is not a cabinet number; a guess is not support. Give one short reason.' }, { role: 'user', content: JSON.stringify(items) }]
      const out = await startActiveObservation('judge_call', async (gen) => {
        gen.update({ model: MODEL, input: msgs })
        const r = await openai.chat.completions.create({ model: MODEL, temperature: 0, response_format: { type: 'json_schema', json_schema: JS }, messages: msgs })
        const parsed = JSON.parse(r.choices[0].message.content)
        gen.update({ output: parsed, usageDetails: { input: r.usage.prompt_tokens, output: r.usage.completion_tokens } })
        gens.push({ name: 'judge_call', from: 0, to: 0, model: MODEL, inputTokens: r.usage.prompt_tokens, outputTokens: r.usage.completion_tokens, ms: 0, facts: parsed.verdicts.length })
        return parsed
      }, { asType: 'generation' })
      const m = Object.fromEntries(out.verdicts.map((v) => [v.field, v]))
      sp.update({ output: m })
      summaries.judge = `A second check: ${out.verdicts.filter((v) => v.supports).length} of ${out.verdicts.length} quotes clearly support their answer.`
      return m
    }))
    if (hasKeys) {
      for (const [k, f] of Object.entries(filled)) {
        const ev = f.evidence
        if (f.status !== 'filled' || !ev?.obsId) continue
        langfuse.score.create({ traceId, observationId: ev.obsId, name: 'agent_confidence', value: Math.max(0, Math.min(1, ev.confidence ?? 0.5)), comment: `${k}: ${ev.reasoning || ''}` })
        if (judged[k]) langfuse.score.create({ traceId, observationId: ev.obsId, name: 'judge_quote_supports_value', value: judged[k].supports ? 1 : 0, dataType: 'BOOLEAN', comment: `${k}: ${judged[k].reason}` })
      }
    }

    // 8 score
    const gt = GROUND_TRUTH[visitId]
    const num = (s) => (s == null ? null : parseFloat(String(s).replace(/[^\d.]/g, '')))
    const checks = {
      tile: filled.tile?.value?.toLowerCase().includes((gt.tile || '').split(' ')[0].toLowerCase()),
      pitch: num(filled.pitch_deg?.value) === gt.pitch,
      replace: gt.replace === 'Not sure' ? filled.cabinet_replacement?.status === 'deferred' : (filled.cabinet_replacement?.value || '').toLowerCase().startsWith(gt.replace.toLowerCase()),
      meters: num(filled.active_meters?.value) === gt.active_meters,
    }
    const checkDetail = [
      { field: 'Tile type', expected: gt.tile, got: filled.tile?.value ?? null, ok: checks.tile },
      { field: 'Roof pitch', expected: `${gt.pitch}°`, got: filled.pitch_deg?.value ? `${filled.pitch_deg.value}°` : null, ok: checks.pitch },
      { field: 'Cabinet replacement', expected: gt.replace, got: filled.cabinet_replacement?.status === 'deferred' ? 'Decided later' : filled.cabinet_replacement?.value ?? null, ok: checks.replace },
      { field: 'Active meters', expected: String(gt.active_meters), got: filled.active_meters?.value ?? null, ok: checks.meters },
    ]
    const scored = await timed('score', () => typed('evaluator', 'score', async (sp) => {
      const filledCount = Object.values(filled).filter((f) => f.status === 'filled').length
      const withQuote = Object.values(filled).filter((f) => f.status === 'filled' && f.evidence?.quote).length
      const scores = {
        evidence_exists: filledCount ? withQuote / filledCount : 1,
        invented_value_rate: filledCount ? (filledCount - withQuote) / filledCount : 0,
        field_exact_match: Object.values(checks).filter(Boolean).length / Object.keys(checks).length,
        judge_support_rate: Object.keys(judged).length ? Object.values(judged).filter((v) => v.supports).length / Object.keys(judged).length : 1,
        agent_confidence_avg: (() => { const c = Object.values(filled).filter((f) => f.status === 'filled' && f.evidence).map((f) => f.evidence.confidence ?? 0.5); return c.length ? c.reduce((a, b) => a + b, 0) / c.length : 0 })(),
        missing_count: Object.values(filled).filter((f) => f.status === 'missing').length,
        deferred_count: Object.values(filled).filter((f) => f.status === 'deferred').length,
      }
      sp.update({ output: { scores, checks } })
      summaries.score = 'Checked every filled answer for evidence and compared key fields with the known ground truth.'
      return { scores, checks }
    }))
    if (hasKeys) for (const [name, value] of Object.entries(scored.scores)) langfuse.score.create({ traceId, name, value, comment: name === 'field_exact_match' ? JSON.stringify(scored.checks) : undefined })

    // 9 handoff
    const blockers = ['tile', 'pitch_deg', 'cabinet_replacement', 'cabinet_number', 'meter_number'].filter((k) => filled[k].status === 'missing')
    const readiness = blockers.length ? 'blocked' : Object.values(filled).some((f) => f.status === 'deferred') ? 'ready_with_risks' : 'ready'
    steps.push({ name: 'handoff', ms: 0 }); summaries.handoff = blockers.length ? `Blocked: ${blockers.join(', ')} missing.` : 'No blocking field missing.'
    if (hasKeys) langfuse.score.create({ traceId, name: 'readiness', value: readiness === 'ready' ? 1 : readiness === 'ready_with_risks' ? 0.5 : 0, dataType: 'NUMERIC', comment: readiness })
    if (hasKeys) langfuse.score.create({ traceId, name: 'blocker_count', value: blockers.length })
    root.update({ output: { readiness, blockers, scores: scored.scores } })

    const result = {
      visitId, model: MODEL, pipeline: PIPELINE, ranAt: new Date().toISOString(), totalMs: Date.now() - t0,
      traceId: hasKeys ? traceId : null, gens, decisions, rawFacts, summaries, speakers: Object.fromEntries([...new Set(data.segments.map((x) => x.speaker))].map((sp) => [sp, sp])), traceUrl: hasKeys ? `${baseUrl}/trace/${traceId}` : null, steps, scores: scored.scores, checks: scored.checks, checkDetail, readiness, blockers,
      facts: Object.fromEntries(Object.entries(filled).map(([k, v]) => [k, { status: v.status, value: v.value, quote: v.evidence?.quote, t: v.evidence?.timeSeconds, certainty: v.evidence?.certainty, reasoning: v.evidence?.reasoning, confidence: v.evidence?.confidence, obsId: v.evidence?.obsId, chunk: v.evidence?.chunk, judge: judged[k] ? { supports: judged[k].supports, reason: judged[k].reason } : null }])),
      variant: VARIANT,
    }
    fs.mkdirSync('public/results', { recursive: true })
    fs.writeFileSync(`public/results/${visitId}${MAIN ? '' : '.' + VARIANT}.json`, JSON.stringify(result, null, 2))
    // Experiment log: one row per visit and prompt variant, so versions can be compared.
    const ef = 'public/results/experiments.json'
    const exp = fs.existsSync(ef) ? JSON.parse(fs.readFileSync(ef, 'utf8')) : {}
    ;(exp[visitId] ||= {})[VARIANT] = { ranAt: result.ranAt, model: MODEL, match: scored.scores.field_exact_match, invented: scored.scores.invented_value_rate, judge: scored.scores.judge_support_rate, confidence: scored.scores.agent_confidence_avg, missing: scored.scores.missing_count, readiness, ms: result.totalMs, tokens: gens.reduce((a, g) => a + g.inputTokens + g.outputTokens, 0), traceId: hasKeys ? traceId : null }
    fs.writeFileSync(ef, JSON.stringify(exp, null, 2))
    console.log(`Done in ${result.totalMs} ms. Readiness: ${readiness}. Trace: ${result.traceUrl || 'none (no public key)'}`)
  })
})
if (hasKeys) {
  await langfuse.score.flush(); await sdk.shutdown()
}
if (hasKeys && MAIN) {
  // Pull the finished trace back from Langfuse so the app can show the tree, timeline and scores itself.
  const file = `public/results/${visitId}.json`
  const res = JSON.parse(fs.readFileSync(file, 'utf8'))
  const auth = 'Basic ' + Buffer.from(`${process.env.LANGFUSE_PUBLIC_KEY}:${process.env.LANGFUSE_SECRET_KEY}`).toString('base64')
  const get = async (p) => { const r = await fetch(`${baseUrl}/api/public/${p}`, { headers: { Authorization: auth } }); if (!r.ok) throw new Error(`${p} ${r.status}`); return r.json() }
  const trim = (v) => (typeof v === 'string' ? (v.length > 2500 ? v.slice(0, 2500) + '…' : v) : v && typeof v === 'object' ? JSON.parse(JSON.stringify(v, (k, x) => (typeof x === 'string' && x.length > 2500 ? x.slice(0, 2500) + '…' : x))) : v)
  const day = (d) => new Date(d).toISOString()
  let obs = [], scores = []
  for (let i = 0; i < 12; i++) {
    await new Promise((r) => setTimeout(r, 5000))
    try {
      const from = day(new Date(t0 - 3600e3)), to = day(new Date(Date.now() + 3600e3))
      const o = await get(`v2/observations?limit=500&fields=core,basic,io,usage&fromStartTime=${from}&toStartTime=${to}`)
      obs = o.data.filter((x) => x.traceId === res.traceId)
      const sc = await get('v3/scores?limit=100&fields=core,subject')
      scores = sc.data.filter((x) => x.subject?.id === res.traceId)
    } catch (e) { console.warn('waiting for Langfuse…', e.message) }
    if (obs.length >= 10 && scores.length >= 7) break
  }
  res.trace = {
    observations: obs.map((x) => ({ id: x.id, parent: x.parentObservationId, type: x.type, name: x.name, start: x.startTime, end: x.endTime, model: x.modelId ? x.providerModel || null : null, input: trim(x.input), output: trim(x.output), usage: x.usageDetails || null, cost: x.totalCost ?? null, level: x.level })),
    scores: scores.map((x) => ({ name: x.name, value: x.value, comment: x.comment || null })),
    fetchedAt: new Date().toISOString(),
  }
  fs.writeFileSync(file, JSON.stringify(res, null, 2))
  console.log(`Saved ${obs.length} observations and ${scores.length} scores from Langfuse.`)
}
