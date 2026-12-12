import { Icon } from './icons'
import { useEffect, useMemo, useState } from 'react'
import { useApp } from './store'
import { useLive, LiveBadge } from './live'
import { AGENT_LABEL } from '../server/agentmap.mjs'

const KIND = {
  AGENT: ['Agent', 'The assistant working on a bigger job, which it splits into the steps below it.'],
  TOOL: ['Tool', 'A fixed step that follows rules. No AI guessing here.'],
  GENERATION: ['AI call', 'One question sent to the AI model, with its answer.'],
  EVALUATOR: ['Check', 'A step that checks quality, not one that creates answers.'],
  SPAN: ['Step', 'A step in the work.'], CHAIN: ['Step', 'A step in the work.'],
}
const PLAIN = {
  'visit-': 'The whole visit, from first read to the finished handoff.', ingest: 'Reads the conversation and the photo list.',
  transcript_extract: 'Reads the conversation in parts and pulls out every fact that was said.', cross_check: 'Compares what was said. A later correction wins, the consultant beats a guess, and "later" is not an answer.',
  checklist_fill: 'Fills the checklist. A box is only filled when there is a quote for it.', judge: 'A second AI double-checks that each quote really supports its answer.',
  judge_call: 'The AI call that does the double-check.', score: 'Marks the run: proof, invented answers, agreement with the known answers.',
}
// Steps of a recorded consultant run
Object.assign(PLAIN, {
  site_visit_copilot: 'One pass of all the agents over the visit.', 'Photo sorter agent': 'Sorts the photos by what they show.',
  'Electrical agent': 'Reads the meter cabinet photos.', 'Roof agent': 'Reads the roof photos.', 'Site agent': 'Looks up the address: roof faces and surroundings.',
  'Voice agent': 'Reads the conversation and picks out answers, each with a quote.', 'Cross-check': 'Compares what the agents found and marks disagreements.',
  'Confidence gate': 'Leaves unsure answers for a person.', 'Judge agent': 'A second AI checks that the proof supports each answer.',
  'Consultant review': 'The consultant confirmed or corrected an answer.', 'judge: ': 'The second AI checks one answer against its proof.',
})
const plain = (o) => PLAIN[o.name] || (o.name.startsWith('judge: ') && PLAIN['judge: ']) || (o.name.startsWith('extract_chunk') ? `Reads part ${o.name.slice(-1)} of the conversation and lists the facts in it.` : PLAIN[o.name.replace(/\d.*/, '')] || '')
const dur = (o) => new Date(o.end) - new Date(o.start)
const fmt = (n) => (n >= 1000 ? `${(n / 1000).toFixed(1)} s` : `${Math.round(n)} ms`)
const tok = (u) => (u ? (u.input || 0) + (u.output || 0) : 0)
const parse = (v) => { if (v == null) return null; if (typeof v !== 'string') return v; try { return JSON.parse(v) } catch { return v } }
const pct = (n) => `${Math.round((n ?? 0) * 100)}%`

function flatten(obs) {
  const kids = {}; obs.forEach((o) => (kids[o.parent || 'root'] ||= []).push(o))
  Object.values(kids).forEach((l) => l.sort((a, b) => new Date(a.start) - new Date(b.start)))
  const out = []
  const walk = (p, d) => (kids[p] || []).forEach((o) => { out.push({ ...o, depth: d }); walk(o.id, d + 1) })
  obs.filter((o) => !o.parent || !obs.some((x) => x.id === o.parent)).forEach((r) => { out.push({ ...r, depth: 0 }); walk(r.id, 1) })
  return out
}

const ROLE = { system: ['Instructions', 'What the assistant was told to do and not to do (the "system prompt")'], user: ['Question', 'What it was given to work on'], assistant: ['Answer', 'What it replied'] }

function Messages({ input }) {
  const m = parse(input)
  if (!Array.isArray(m)) return <pre className="io">{m == null ? '—' : typeof m === 'string' ? m : JSON.stringify(m, null, 2)}</pre>
  return <div className="msgs">{m.map((x, i) => { const [t, h] = ROLE[x.role] || [x.role, '']; return (
    <details key={i} className={`msg ${x.role}`} open={x.role === 'system'}>
      <summary><b>{t}</b><span>{h}</span></summary><pre className="io">{typeof x.content === 'string' ? x.content : JSON.stringify(x.content, null, 2)}</pre>
    </details>) })}</div>
}


/* Recorded text is shortened by the tracer, so JSON may be cut off. These readers cope with that. */
const unesc = (x) => { try { return JSON.parse('"' + x + '"') } catch { return x } }
const messagesOf = (raw) => {
  if (typeof raw !== 'string') return Array.isArray(raw) ? raw : null
  const out = []; const re = /\{"role":"(\w+)","content":"((?:[^"\\]|\\.)*)("|$)/g; let m
  while ((m = re.exec(raw))) out.push({ role: m[1], content: unesc(m[2]), cut: m[3] === '' })
  return out.length ? out : null
}
const factsOf = (raw) => {
  const s = typeof raw === 'string' ? raw : JSON.stringify(raw || '')
  const g = (p, k) => { const m = p.match(new RegExp('"' + k + '":("((?:[^"\\\\]|\\\\.)*)"|[-\\d.]+)')); return m ? (m[2] !== undefined ? unesc(m[2]) : m[1]) : null }
  return s.split('{"field":').slice(1).map((p) => { p = '"field":' + p; return { field: g(p, 'field'), value: g(p, 'value'), quote: g(p, 'quote'), reasoning: g(p, 'reasoning'), confidence: g(p, 'confidence') } }).filter((f) => f.field)
}
const verdictsOf = (raw) => {
  const s = typeof raw === 'string' ? raw : JSON.stringify(raw || '')
  return [...s.matchAll(/"field":"(\w+)","supports":(true|false),"reason":"((?:[^"\\]|\\.)*)"/g)].map((m) => ({ field: m[1], supports: m[2] === 'true', reason: unesc(m[3]) }))
}
const lines = (t) => t.split(/\n(?=\[\d)/).map((l) => { const m = l.match(/^\[([\d.]+)\]\s*(Speaker \d+):\s*([\s\S]*)$/); return m ? { t: +m[1], who: m[2], text: m[3] } : { t: null, who: '', text: l } })
const mm = (t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`


const KEYS = { visit: 'Visit', pipeline: 'Process', readiness: 'Verdict', blockers: 'Still missing', scores: 'Quality scores', checks: 'Checked against the known answers', segments: 'Lines of conversation read', facts: 'Facts found', tile: 'Tile type', pitch: 'Roof pitch', replace: 'Cabinet replacement', meters: 'Active meters' }
const PCT = /(_rate|_exists|_match|_avg|^readiness)$/
const label = (k) => KEYS[k] || AGENT_LABEL[k] || (SCORES.find((x) => x[0] === k) || [])[1] || k.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase())
function fmtVal(k, v) {
  if (v === true) return <span className="ok-t"><b><Icon n="check" />Yes</b></span>
  if (v === false) return <span className="bad-t"><b><Icon n="close" />No</b></span>
  if (v == null) return '–'
  if (k === 'visit') return String(v).replace(/^v/, 'Visit ')
  if (k === 'pipeline') return 'Step by step: read, compare, fill, double-check'
  if (k === 'readiness') return v === 'blocked' || v === 0 ? 'Not ready to design yet' : v === 'ready' ? 'Ready to design' : String(v)
  if (typeof v === 'number') return PCT.test(k) && v <= 1 ? pct(v) : v
  if (typeof v === 'string' && /^v\d$/.test(v)) return v.replace('v', 'Visit ')
  return String(v)
}
function Human({ v }) {
  const p = parse(v)
  if (p == null || (typeof p === 'object' && !Object.keys(p).length)) return <p className="muted">Nothing was recorded here.</p>
  if (typeof p === 'string') return /^\s*[\[{]/.test(p) ? <p className="muted">A long technical record. See Details, or open this run in Langfuse.</p> : <p className="io-text">{p}</p>
  if (Array.isArray(p)) return <div className="chips">{p.map((x, i) => <span key={i} className="chip2">{typeof x === 'string' ? (AGENT_LABEL[x] || x) : JSON.stringify(x)}</span>)}</div>
  return (
    <dl className="human">{Object.entries(p).map(([k, x]) => (
      <div key={k}><dt>{label(k)}</dt><dd>{x && typeof x === 'object' ? (Array.isArray(x) && !x.length ? 'None' : <Human v={x} />) : fmtVal(k, x)}</dd></div>
    ))}</dl>
  )
}

function InBlock({ title, sub, tone, children }) {
  return <div className={`io-block ${tone}`}><div className="io-h"><b><Icon n={tone === 'in' ? 'down' : 'up'} />{tone === 'in' ? 'WENT IN' : 'CAME OUT'}</b><span>{title}</span></div><p className="io-sub">{sub}</p><div className="io-body">{children}</div></div>
}
const Pretty = ({ v }) => <Human v={v} />

function FactCards({ raw }) {
  const f = factsOf(raw)
  if (!f.length) return <Pretty v={raw} />
  return <div className="ans-list">{f.map((x, i) => <div key={i} className="ans"><b>{AGENT_LABEL[x.field] || x.field}</b><span>{x.value}</span><blockquote>“{x.quote}”</blockquote><p className="muted small">{x.reasoning}{x.confidence != null && <i> · {pct(+x.confidence)} sure</i>}</p></div>)}</div>
}
function VerdictCards({ raw }) {
  const v = verdictsOf(raw)
  if (!v.length) return <Pretty v={raw} />
  return <div className="ans-list">{v.map((x, i) => <div key={i} className="ans"><b>{AGENT_LABEL[x.field] || x.field}</b><span className={x.supports ? 'ok-t' : 'bad-t'}><b><Icon n={x.supports ? 'checkCircle' : 'alert'} />{x.supports ? 'Quote supports it' : 'Quote is weak'}</b></span><p className="muted small">{x.reason}</p></div>)}</div>
}

/* A recorded consultant run has its own shapes. These show them as readable text instead of raw code. */
const words = (k) => String(k).replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase())
const textOf = (c) => (Array.isArray(c) ? c.map((x) => x.text || (x.type && /image/.test(x.type) ? '[photo]' : '')).filter(Boolean).join('\n') : typeof c === 'string' ? c : JSON.stringify(c, null, 2))
const json = (v) => { if (typeof v !== 'string') return v; if (!/^\s*[[{]/.test(v)) return v; try { return JSON.parse(v) } catch { return v } }

function Nice({ v }) {
  const p = json(v)
  if (p == null || p === '') return <span className="muted">–</span>
  if (typeof p === 'boolean') return <span>{p ? 'Yes' : 'No'}</span>
  if (typeof p !== 'object') return <span className="rd-str">{String(p)}</span>
  if (Array.isArray(p)) {
    if (!p.length) return <span className="muted">None</span>
    if (p.every((x) => typeof x !== 'object')) return <span className="rd-str">{p.join(', ')}</span>
    return <div className="rd-list">{p.map((x, i) => <div key={i} className="rd-card"><Nice v={x} /></div>)}</div>
  }
  const rows = Object.entries(p)
  if (!rows.length) return <span className="muted">None</span>
  return <dl className="rd">{rows.map(([k, x]) => <div key={k}><dt>{words(k)}</dt><dd><Nice v={x} /></dd></div>)}</dl>
}

function Raw({ v }) {
  if (v == null || v === '' || v === '{}') return <p className="muted">Nothing was recorded here.</p>
  let p = json(v)
  if (Array.isArray(p) && p[0]?.role) return <>{p.map((m, i) => <div key={i} className="rd-msg"><h5>{(ROLE[m.role] || [words(m.role)])[0]}</h5><p className="rd-text">{textOf(m.content)}</p></div>)}</>
  if (p?.role === 'assistant') p = json(textOf(p.content))
  if (p && typeof p.supports === 'boolean') return <div className="rd-card"><b className={p.supports ? 'ok-t' : 'bad-t'}><Icon n={p.supports ? 'checkCircle' : 'alert'} />{p.supports ? 'The proof supports the answer' : 'The proof is weak'}</b><p className="rd-text">{p.reason}</p></div>
  return typeof p === 'string' ? <p className="rd-text">{p}</p> : <Nice v={p} />
}

function InOut({ o, run }) {
  if (run.recorded && !o.input && !o.output) return <p className="rd-text">This step kept no text of its own. The steps listed under it hold what went in and came out.</p>
  if (run.recorded) return <div className="io-pair"><InBlock tone="in" title={o.name} sub="What this step received."><Raw v={o.input} /></InBlock><div className="io-arrow" aria-hidden>↓ the step works ↓</div><InBlock tone="out" title="" sub="What this step returned."><Raw v={o.output} /></InBlock></div>
  const shown = (v) => { const p = parse(v); return p == null || (typeof p === 'object' && !Array.isArray(p) && !Object.keys(p).length) ? null : v }
  const msgs = o.type === 'GENERATION' ? messagesOf(o.input) : null
  const sys = msgs?.find((m) => m.role === 'system'), usr = msgs?.find((m) => m.role === 'user')
  const isJudge = /judge/.test(o.name)
  let inEl, inSub, outEl, outSub
  if (msgs) {
    inSub = isJudge ? 'The assistant\'s answers with their quotes, plus the rule for the checker.' : 'The rules it was given, plus one part of the conversation to read.'
    inEl = <>
      {sys && <details className="io-part io-rules"><summary><b>The rules it was given</b> <span>(system prompt) · {sys.content.split(/\n/)[0].slice(0, 90)}… Click to read all</span></summary><p className="io-text">{sys.content}</p></details>}
      {usr && <div className="io-part"><h5>{isJudge ? 'What it had to check' : 'The conversation part it read'}</h5>
        {isJudge ? <div className="ans-list">{factsOf(usr.content.replace(/\\"/g, '"')).length ? factsOf(usr.content.replace(/\\"/g, '"')).map((x, i) => <div key={i} className="ans"><b>{AGENT_LABEL[x.field] || x.field}</b><span>{x.value}</span><blockquote>“{x.quote}”</blockquote></div>) : <p className="io-text">{usr.content}</p>}</div>
          : <div className="chat">{lines(usr.content).map((l, i) => <p key={i}>{l.t != null && <em>{mm(l.t)}</em>}<b>{l.who}</b>{l.text}</p>)}</div>}
        {(usr.cut || o.input.length >= 2400) && <p className="muted small">Shortened here. Langfuse keeps the full text.</p>}</div>}
    </>
    outSub = isJudge ? 'For each answer: does the quote really support it?' : 'Every fact it found, each with the quote and its reason.'
    outEl = isJudge ? <VerdictCards raw={o.output} /> : <FactCards raw={o.output} />
  } else {
    const nm = o.name
    const steps = {
      ingest: ['The conversation file for this visit.', 'How many lines of conversation were read.'],
      transcript_extract: ['The conversation, split into parts. Each part goes to one AI call below.', 'The total number of facts found by those calls.'],
      cross_check: ['All the facts from the AI calls, side by side.', 'One settled answer per topic, with the quote it rests on.'],
      checklist_fill: ['The settled answers.', 'Each checklist box: filled, or missing because there is no quote.'],
      judge: ['Each answer and its quote.', 'The second opinion for every answer.'],
      score: ['The finished checklist and the known correct answers.', 'The quality scores for this run.'],
    }
    const k = nm.startsWith('visit-') ? 'visit' : nm
    const t = steps[k] || ['The previous step\'s result.', 'The result.']
    inSub = k === 'visit' ? 'Which visit and which version of the process.' : t[0]
    outSub = k === 'visit' ? 'The final verdict for the visit.' : t[1]
    const iv = shown(o.input)
    inEl = iv ? <Pretty v={iv} /> : <p className="muted">No separate copy was saved, because the step received it directly from the one before.</p>
    const op = parse(o.output)
    if (k === 'checklist_fill' && op && typeof op === 'object') outEl = <div className="chips">{Object.entries(op).map(([f, st]) => <span key={f} className={`chip2 ${st}`}>{AGENT_LABEL[f] || f}: {st === 'filled' ? 'filled' : st === 'missing' ? 'missing' : st}</span>)}</div>
    else if (k === 'judge') outEl = <VerdictCards raw={o.output} />
    else if (k === 'cross_check' && typeof o.output === 'string') { const f = factsOf(o.output); outEl = f.length ? <FactCards raw={o.output} /> : <Pretty v={o.output} /> }
    else outEl = <Pretty v={o.output} />
  }
  return <div className="io-pair"><InBlock tone="in" title={o.name.replace(/^visit-/, 'Visit ')} sub={inSub}>{inEl}</InBlock><div className="io-arrow" aria-hidden>↓ the step works ↓</div><InBlock tone="out" title="" sub={outSub}>{outEl}</InBlock></div>
}

function Answer({ output }) {
  const o = parse(output)
  if (o && Array.isArray(o.facts)) return (
    <div className="ans-list">
      <p className="muted small">The assistant listed {o.facts.length} facts. Each has a quote and a reason.</p>
      {o.facts.map((f, i) => (
        <div key={i} className="ans"><b>{AGENT_LABEL[f.field] || f.field}</b><span>{String(f.value)}</span>
          <blockquote>“{f.quote}”</blockquote><p className="muted small">{f.reasoning} {f.confidence != null && <i>· {pct(f.confidence)} sure</i>}</p></div>
      ))}
    </div>)
  return <pre className="io">{o == null ? '—' : typeof o === 'string' ? o : JSON.stringify(o, null, 2)}</pre>
}

function timeAxis(flat) {
  const blocks = []
  for (const [a, b] of flat.map((o) => [+new Date(o.start), +new Date(o.end)]).sort((x, y) => x[0] - y[0])) {
    const last = blocks.at(-1)
    if (last && a <= last.b + 2000) last.b = Math.max(last.b, b)
    else blocks.push({ a, b, from: last ? last.from + (last.b - last.a) : 0 })
  }
  const end = blocks.at(-1)
  return { span: Math.max(end ? end.from + end.b - end.a : 1, 1), at: (time) => { const t = +new Date(time); const k = blocks.findLast((x) => t >= x.a) || blocks[0]; return k.from + Math.min(t, k.b) - k.a } }
}

function TraceTab({ run, onTranscript }) {
  const { verdicts, visit } = useApp()
  const flat = useMemo(() => flatten(run.trace.observations), [run])
  const [sel, setSel] = useState(window.__traceFocus || null)
  const [tab, setTab] = useState('preview')
  const cur = flat.find((o) => o.id === sel) || flat.find((o) => o.id === window.__traceFocus)
  const { at, span } = useMemo(() => timeAxis(flat), [flat])
  const facts = cur ? Object.entries(run.facts).filter(([, f]) => f.obsId === cur.id && f.status === 'filled') : []
  const [k, lab] = cur ? (KIND[cur.type] || [cur.type, '']) : []
  return (
    <div className="al-two">
      <section className="card al-tree">
        <div className="al-th"><span>Step</span><span>When and how long</span></div>
        {flat.map((o) => {
          const [kind] = KIND[o.type] || [o.type]
          const left = (at(o.start) / span) * 100, w = Math.max(((at(o.end) - at(o.start)) / span) * 100, 1.2)
          return (
            <button key={o.id} className={`al-row ${cur?.id === o.id ? 'on' : ''}`} onClick={() => { setSel(o.id); setTab('preview') }}>
              <span className="al-name" style={{ paddingLeft: o.depth * 16 }}>
                <i className={`al-k ${o.type}`}><Icon n={{ AGENT: 'spark', GENERATION: 'chat', TOOL: 'menu', EVALUATOR: 'shield' }[o.type] || 'arrow'} />{kind}</i><b>{o.name.replace(/^visit-/, 'Visit ')}</b>
              </span>
              <span className="al-bar"><i className={o.type} style={{ left: `${left}%`, width: `${w}%` }} /><em>{fmt(dur(o))}</em></span>
            </button>
          )
        })}
        <p className="muted small al-note">Bars show when each step started and how long it ran. Waiting time between runs is left out. Click any row.</p>
      </section>

      <section key={cur?.id || 'none'} className={`card al-detail ${cur ? 'open' : ''}`}>
        {!cur ? (
          <div className="al-empty"><h3>Pick a step on the left</h3><p className="muted">You will see what the assistant was told, what it received, what it answered, and how that answer was scored.</p></div>
        ) : (
          <>
            <button className="al-x" onClick={() => { window.__traceFocus = null; setSel(null) }} aria-label="Close step details"><Icon n="close" /></button>
            <p className="eyebrow">{k}</p>
            <h2>{cur.name.replace(/^visit-/, 'Visit ')}</h2>
            <p className="muted">{lab} {plain(cur)}</p>
            <div className="al-chips"><span>{fmt(dur(cur))}</span>{tok(cur.usage) > 0 && <span>{tok(cur.usage).toLocaleString()} tokens</span>}{cur.type === 'GENERATION' && (cur.model || run.model) && <span>{(cur.model || run.model).replace('openai:', '')}</span>}{cur.cost > 0 && <span>${cur.cost.toFixed(4)}</span>}</div>
            <nav className="subtabs sm">{[['preview', 'Went in → came out'], ['scores', `Scores${facts.length ? ` (${facts.length})` : ''}`], ['details', 'Details']].map(([a, l]) => <button key={a} className={tab === a ? 'on' : ''} onClick={() => setTab(a)}>{l}</button>)}</nav>
            {tab === 'preview' && <InOut o={cur} run={run} />}
            {tab === 'scores' && (facts.length ? (
              <table className="al-table"><thead><tr><th>Answer</th><th>Sure</th><th>Quote support</th><th>You</th></tr></thead><tbody>
                {facts.map(([key, f]) => { const v = verdicts.find((x) => x.visitId === visit.id && x.agentField === key); return (
                  <tr key={key}><td><b>{AGENT_LABEL[key] || key}</b><br /><span className="muted small">{String(f.value)}</span></td><td>{pct(f.confidence)}</td><td className={f.judge?.supports ? 'ok-t' : 'bad-t'}>{f.judge ? (f.judge.supports ? '✓ yes' : '✕ weak') : '–'}</td><td>{v ? (v.verdict === 'accepted' ? '✓ agreed' : '✎ changed') : <span className="muted">not yet</span>}</td></tr>) })}
              </tbody></table>) : <p className="muted">This step created no answers, so nothing was scored here. Answers are scored on the AI calls that read the conversation.</p>)}
            {tab === 'details' && <dl className="al-dl"><dt>Type</dt><dd>{k}</dd><dt>Started</dt><dd>{new Date(cur.start).toLocaleTimeString()}</dd><dt>Took</dt><dd>{fmt(dur(cur))}</dd><dt>Id</dt><dd><code>{cur.id}</code></dd></dl>}
            {facts[0] && tab === 'preview' && <button className="link small" onClick={() => onTranscript(facts[0][1].t)}>Open the conversation where “{AGENT_LABEL[facts[0][0]]}” was said</button>}
          </>
        )}
      </section>
    </div>
  )
}

const SCORES = [
  ['evidence_exists', 'Every answer has a quote', 'good if 100%', (v) => v >= 1, true],
  ['invented_value_rate', 'Made-up answers', 'must be 0%', (v) => v === 0, true],
  ['field_exact_match', 'Matches the known correct answers', 'good if 100%', (v) => v >= 1, true],
  ['judge_support_rate', 'Quote really supports the answer', 'checked by a second AI', (v) => v >= 0.8, true],
  ['agent_confidence_avg', 'How sure the assistant said it was', 'average, for comparison with you', () => true, true],
  ['blocker_count', 'Required answers still open', 'blocks the design', (v) => v === 0, false],
  ['missing_count', 'Questions nobody answered', '', () => true, false],
  ['deferred_count', 'Left for later', '', () => true, false],
]

function EvalTab({ run }) {
  const { verdicts, visit, experiments } = useApp()
  const sc = Object.fromEntries((run.trace.scores || []).map((s) => [s.name, s.value]))
  const rows = Object.entries(run.facts).filter(([, f]) => f.status === 'filled')
  const mine = verdicts.filter((v) => v.visitId === visit.id)
  const exp = experiments?.[visit.id]
  return (
    <div className="al-eval">
      <section className="card">
        <h2 className="sec-title"><Icon n="shield" />1 · Automatic checks on this run <span className="muted">Scored by the system, no human needed</span></h2>
        <table className="al-table"><thead><tr><th>Check</th><th>Result</th><th></th></tr></thead><tbody>
          {SCORES.filter(([k]) => sc[k] != null).map(([k, name, hint, ok, isPct]) => <tr key={k}><td><b>{name}</b><br /><span className="muted small">{hint}</span></td><td className="big-n">{isPct ? pct(sc[k]) : sc[k]}</td><td className={ok(sc[k]) ? 'ok-t' : 'bad-t'}><b>{ok(sc[k]) ? '✓' : '!'}</b></td></tr>)}
        </tbody></table>
      </section>

      <section className="card">
        <h2 className="sec-title"><Icon n="user" />2 · The assistant against you <span className="muted">{mine.length} of {rows.length} answers decided</span></h2>
        <table className="al-table"><thead><tr><th>Answer</th><th>Assistant said</th><th>Sure</th><th>Quote</th><th>You decided</th></tr></thead><tbody>
          {rows.map(([key, f]) => { const v = verdicts.find((x) => x.visitId === visit.id && x.agentField === key); return (
            <tr key={key}><td><b>{AGENT_LABEL[key] || key}</b></td><td>{String(f.value)}</td><td>{pct(f.confidence)}</td><td className={f.judge?.supports ? 'ok-t' : 'bad-t'}>{f.judge ? (f.judge.supports ? '✓' : '✕') : '–'}</td>
              <td>{v ? (v.verdict === 'accepted' ? <span className="ok-t"><b><Icon n="check" />Agreed</b></span> : <span className="bad-t"><b><Icon n="edit" />{v.humanValue || 'Removed'}</b></span>) : <span className="muted">Not yet</span>}</td></tr>) })}
        </tbody></table>
        <p className="muted small al-note">Every decision you make on the Visit page lands here, and in Langfuse next to the assistant's own score.</p>
      </section>

      {exp && (
        <section className="card">
          <h2 className="sec-title"><Icon n="swap" />3 · Two wordings of the instructions, tried side by side</h2>
          <table className="al-table"><thead><tr><th>Instructions</th><th>Correct</th><th>Quote support</th><th>Sureness</th></tr></thead><tbody>
            {['a', 'b'].filter((x) => exp[x]).map((x) => <tr key={x}><td><b>{x === 'a' ? 'Standard' : 'Strict'}</b></td><td>{pct(exp[x].match)}</td><td>{pct(exp[x].judge)}</td><td>{pct(exp[x].confidence)}</td></tr>)}
          </tbody></table>
          <p className="muted small al-note">Strict asks the assistant to claim less unless two statements agree. If it is sure about everything (100%), that is a warning sign, not a good sign.</p>
        </section>
      )}
    </div>
  )
}

/** The visit's recorded run, read live from Langfuse. The saved copy names the run and stands in if Langfuse cannot be reached. */
function useRecordedRun(visit, run) {
  const [saved, setSaved] = useState(undefined)
  useEffect(() => {
    fetch(`${import.meta.env.BASE_URL}results/${visit.id}.trace.json`).then((r) => (r.ok && (r.headers.get('content-type') || '').includes('json') ? r.json() : null)).then(setSaved).catch(() => setSaved(null))
  }, [visit.id])
  const live = useLive(saved?.traceId ? `/api/live/trace?id=${saved.traceId}` : null)
  const rec = live.data?.observations.length ? live.data : saved
  return useMemo(() => {
    if (!rec) return rec === undefined ? { loading: true, live } : { trace: run, live }
    const obs = [...rec.observations].sort((a, b) => new Date(a.start) - new Date(b.start))
    const gens = obs.filter((o) => o.type === 'GENERATION' && !obs.some((c) => c.parent === o.id))
    const flat = flatten(obs)
    return {
      trace: {
        ...run, recorded: true, facts: {}, model: null, trace: { ...run?.trace, observations: obs }, traceUrl: rec.traceUrl, ranAt: flat[0].start, steps: obs,
        totalMs: timeAxis(flat).span, gens: gens.map((g) => ({ inputTokens: g.usage?.input || 0, outputTokens: g.usage?.output || 0 })),
      },
      sample: run, live,
    }
  }, [rec, run, live])
}

export default function AgentLog({ onTranscript }) {
  const { visit, run: sampleRun } = useApp()
  const recorded = useRecordedRun(visit, sampleRun)
  const run = recorded.trace
  const [part, setPart] = useState(window.__traceView === 'eval' || window.__traceView === 'review' ? 'eval' : 'trace')
  if (recorded.loading) return null
  if (!run || !run.trace) return <div className="agentlog"><section className="card"><p className="muted">No recorded run for this visit yet.</p></section></div>
  const tokens = run.gens.reduce((a, g) => a + g.inputTokens + g.outputTokens, 0)
  return (
    <div className="agentlog">
      <section className="al-head">
        <div><p className="eyebrow">Agent log · {visit.site}</p><h1>What the assistant did</h1>
          <p className="muted">A recording of the whole job, kept so you can open any answer and see how it came about. Run on {new Date(run.ranAt).toLocaleString()}.</p></div>
        <div className="al-kp"><div><b>{run.steps.length}</b><span><Icon n="steps" />steps</span></div><div><b>{(run.totalMs / 1000).toFixed(0)} s</b><span><Icon n="clock" />total time</span></div><div><b>{run.gens.length}</b><span><Icon n="spark" />AI calls</span></div><div><b>{tokens.toLocaleString()}</b><span><Icon n="coins" />words read and written (tokens)</span></div></div>
      </section>
      {recorded.sample && <LiveBadge live={recorded.live} />}
      <nav className="subtabs">{[['trace', '1 · Trace: what happened, step by step', 'list'], ['eval', '2 · Evaluation: was it good?', 'shield']].map(([k, l, ic]) => <button key={k} className={part === k ? 'on' : ''} onClick={() => setPart(k)}><Icon n={ic} />{l}</button>)}</nav>
      {part === 'trace' ? <TraceTab run={run} onTranscript={onTranscript} /> : <EvalTab run={recorded.sample || run} />}
      {run.traceUrl && <p className="muted small al-foot">Recorded with Langfuse. <a href={run.traceUrl} target="_blank" rel="noreferrer">Open this run in Langfuse <Icon n="external" /></a></p>}
    </div>
  )
}
