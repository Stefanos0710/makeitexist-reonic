import { useMemo, useState } from 'react'

const TYPE = { AGENT: ['Agent', 'agent'], TOOL: ['Tool', 'tool'], GENERATION: ['Model call', 'gen'], EVALUATOR: ['Evaluator', 'eval'], SPAN: ['Step', 'span'], CHAIN: ['Chain', 'tool'] }
const ms = (a, b) => new Date(b) - new Date(a)
const fmt = (n) => (n >= 1000 ? `${(n / 1000).toFixed(1)} s` : `${Math.round(n)} ms`)
const tok = (u) => (u ? (u.input || 0) + (u.output || 0) : 0)

function build(obs) {
  const kids = {}; obs.forEach((o) => { (kids[o.parent || 'root'] ||= []).push(o) })
  Object.values(kids).forEach((l) => l.sort((a, b) => new Date(a.start) - new Date(b.start)))
  const flat = []
  const walk = (parent, depth) => (kids[parent] || []).forEach((o) => { flat.push({ ...o, depth }); walk(o.id, depth + 1) })
  const roots = obs.filter((o) => !o.parent || !obs.some((x) => x.id === o.parent))
  roots.sort((a, b) => new Date(a.start) - new Date(b.start)).forEach((r) => { flat.push({ ...r, depth: 0 }); walk(r.id, 1) })
  return flat
}

function Detail({ o }) {
  if (!o) return <div className="card t-detail muted">Click a step to see what went in and what came out.</div>
  const [label] = TYPE[o.type] || [o.type]
  const show = (v) => (v == null ? '—' : typeof v === 'string' ? v : JSON.stringify(v, null, 2))
  return (
    <div className="card t-detail">
      <p className="eyebrow">{label}</p>
      <h3>{o.name}</h3>
      <p className="muted small">{fmt(ms(o.start, o.end))}{tok(o.usage) ? ` · ${tok(o.usage).toLocaleString()} tokens` : ''}{o.cost ? ` · $${o.cost.toFixed(5)}` : ''}</p>
      <h4>Input</h4><pre className="io">{show(o.input)}</pre>
      <h4>Output</h4><pre className="io">{show(o.output)}</pre>
    </div>
  )
}

export function TreeView({ trace }) {
  const flat = useMemo(() => build(trace.observations), [trace])
  const [sel, setSel] = useState(window.__traceFocus || null)
  const cur = flat.find((o) => o.id === sel)
  const maxD = Math.max(...flat.map((o) => ms(o.start, o.end)), 1)
  return (
    <div className="t-two">
      <section className="card">
        <h2 className="sec-title">Tree of agents and steps <span className="muted">Who called whom</span></h2>
        <ul className="tree">
          {flat.map((o) => {
            const [label, cls] = TYPE[o.type] || [o.type, 'span']
            return (
              <li key={o.id} style={{ paddingLeft: o.depth * 22 }}>
                <button className={sel === o.id ? 'on' : ''} onClick={() => setSel(o.id)}>
                  {o.depth > 0 && <span className="elbow" aria-hidden>└</span>}
                  <span className={`tb ${cls}`}>{label}</span>
                  <b>{o.name}</b>
                  <span className="t-dur"><i className={cls} style={{ width: `${Math.max(4, (ms(o.start, o.end) / maxD) * 100)}%` }} /></span>
                  <span className="muted small t-num">{fmt(ms(o.start, o.end))}{tok(o.usage) ? ` · ${tok(o.usage).toLocaleString()} tok` : ''}</span>
                </button>
              </li>
            )
          })}
        </ul>
      </section>
      <Detail o={cur} />
    </div>
  )
}

export function TimelineView({ trace }) {
  const flat = useMemo(() => build(trace.observations), [trace])
  const [sel, setSel] = useState(null)
  const t0 = Math.min(...flat.map((o) => +new Date(o.start))), t1 = Math.max(...flat.map((o) => +new Date(o.end)))
  const span = Math.max(t1 - t0, 1)
  const ticks = [0, 0.25, 0.5, 0.75, 1]
  return (
    <div className="t-two">
      <section className="card">
        <h2 className="sec-title">Timeline <span className="muted">When each step ran, total {fmt(span)}</span></h2>
        <div className="wf-axis">{ticks.map((t) => <span key={t} style={{ left: `${t * 100}%` }}>{fmt(span * t)}</span>)}</div>
        <ul className="wf">
          {flat.map((o) => {
            const left = ((new Date(o.start) - t0) / span) * 100
            const width = Math.max(((new Date(o.end) - new Date(o.start)) / span) * 100, 0.8)
            const cls = (TYPE[o.type] || ['', 'span'])[1]
            return (
              <li key={o.id} className={sel === o.id ? 'on' : ''} onClick={() => setSel(o.id)}>
                <span className="wf-name" style={{ paddingLeft: o.depth * 12 }}>{o.name}</span>
                <span className="wf-track"><i className={cls} style={{ left: `${left}%`, width: `${width}%` }} /><em style={{ left: `${Math.min(left + width + 1, 85)}%` }}>{fmt(ms(o.start, o.end))}</em></span>
              </li>
            )
          })}
        </ul>
        <p className="small muted">Bars that sit inside a longer bar ran as part of it. The three model calls run one after another.</p>
      </section>
      <Detail o={flat.find((o) => o.id === sel)} />
    </div>
  )
}

const SCORE_INFO = {
  evidence_exists: ['Answers with evidence', 'Share of filled answers that cite a quote. Should be 100%.', 'pct'],
  invented_value_rate: ['Invented values', 'Answers with no evidence behind them. Target is 0%.', 'pct', true],
  field_exact_match: ['Matches the known answers', 'Tile, pitch, cabinet replacement and meter count against the checked ground truth.', 'pct'],
  missing_count: ['Left empty', 'Fields the copilot refused to fill because nothing was said.', 'n'],
  deferred_count: ['Decided later', 'Fields where someone else decides later.', 'n'],
  blocker_count: ['Blockers', 'Required facts still missing.', 'n'],
  readiness: ['Readiness', '1 ready, 0.5 ready with risks, 0 blocked.', 'r'],
}

export function EvalView({ run }) {
  const sc = run.trace.scores
  return (
    <div className="t-eval">
      <section className="card">
        <h2 className="sec-title">Evaluation <span className="muted">Scores written to this run</span></h2>
        <div className="sc-grid">
          {Object.entries(SCORE_INFO).map(([k, [title, desc, kind, lowGood]]) => {
            const s = sc.find((x) => x.name === k); if (!s) return null
            const val = kind === 'pct' ? `${Math.round(s.value * 100)}%` : kind === 'r' ? ({ 1: 'Ready', 0.5: 'With risks', 0: 'Blocked' }[s.value] || s.value) : s.value
            const good = kind === 'pct' ? (lowGood ? s.value === 0 : s.value >= 0.9) : kind === 'r' ? s.value > 0 : null
            return (
              <div key={k} className={`sc ${good === true ? 'good' : good === false ? 'bad' : ''}`}>
                {kind === 'pct' ? <span className="ring" style={{ '--p': Math.round(s.value * 100) }}><em>{val}</em></span> : <span className="sc-v">{val}</span>}
                <b>{title}</b><p className="muted small">{desc}</p>
              </div>
            )
          })}
        </div>
      </section>
      <section className="card">
        <h2 className="sec-title">Checked against the known answers</h2>
        <table className="t-table">
          <thead><tr><th>Field</th><th>Expected</th><th>Copilot said</th><th></th></tr></thead>
          <tbody>{run.checkDetail.map((c) => <tr key={c.field}><td>{c.field}</td><td>{c.expected}</td><td>{c.got ?? <span className="muted">nothing</span>}</td><td><span className={`pill ${c.ok ? 'ok' : 'bad'}`}>{c.ok ? '✓ Match' : '✗ Differs'}</span></td></tr>)}</tbody>
        </table>
        <p className="small muted">Scores were recorded in Langfuse at {new Date(run.trace.fetchedAt).toLocaleTimeString()} and copied here.</p>
      </section>
    </div>
  )
}
