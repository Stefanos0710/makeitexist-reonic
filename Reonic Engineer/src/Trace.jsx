import { useMemo, useState } from 'react'
import { useApp, who } from './store'
import { mmss } from './engine'
import { TreeView, TimelineView, EvalView } from './TraceViews'

const LABEL = {
  tile: 'Tile type', pitch_deg: 'Roof pitch', cabinet_replacement: 'Cabinet replacement', cabinet_number: 'Cabinet number', meter_number: 'Meter number',
  reading_1_8_0: 'Reading 1.8.0', reading_2_8_0: 'Reading 2.8.0', active_meters: 'Active meters', meters_merge: 'Meters merge', meter_change: 'Meter change',
  module_14a: '§14a option', control_box: 'Control box', existing_pv: 'Existing PV', heritage_listed: 'Heritage listed', ownership: 'Ownership',
  scaffolding_possible: 'Scaffolding possible', power_of_attorney: 'Power of attorney',
}
const STEP_NAME = { ingest: 'Read the visit', transcript_extract: 'Understand the conversation', cross_check: 'Compare and resolve', checklist_fill: 'Fill the checklist', score: 'Check quality', handoff: 'Build the handoff' }
const CERT = { stated: 'Stated', hedged: 'Hedged', hearsay: 'Hearsay', deferred: 'Decided later' }

export default function Trace({ onTranscript }) {
  const { visit, run } = useApp()
  const [field, setField] = useState('all')
  const [cert, setCert] = useState('all')
  const [view, setView] = useState(window.__traceView || 'tree')
  const rows = useMemo(() => (run ? [...run.rawFacts].sort((a, b) => a.timeSeconds - b.timeSeconds).filter((f) => (field === 'all' || f.field === field) && (cert === 'all' || f.certainty === cert)) : []), [run, field, cert])

  if (!run) return (
    <div className="trace"><section className="card"><h2 className="sec-title">Trace for visit {visit.n}</h2>
      <p className="muted">No traced run for this visit yet. Run <code>npm run pipeline {visit.id}</code> and reload.</p></section></div>
  )
  const maxMs = Math.max(...run.steps.map((s) => s.ms), 1)
  const tokens = run.gens.reduce((a, g) => a + g.inputTokens + g.outputTokens, 0)
  const fields = [...new Set(run.rawFacts.map((f) => f.field))]
  const dec = Object.entries(run.decisions)

  return (
    <div className="trace">
      <section className="card t-head">
        <div>
          <p className="eyebrow">Trace · visit {visit.n}</p>
          <h1>What happened in this visit</h1>
          <p className="muted">Everything the copilot did with the sales conversation, step by step, so an engineer can check how each answer came about. Run {new Date(run.ranAt).toLocaleString()}.</p>
        </div>
        <div className="t-kpis">
          <div><b>{run.rawFacts.length}</b><span>statements found</span></div>
          <div><b>{run.steps.length}</b><span>steps</span></div>
          <div><b>{tokens.toLocaleString()}</b><span>tokens used</span></div>
          <div><b>{(run.totalMs / 1000).toFixed(0)} s</b><span>total time</span></div>
        </div>
      </section>

      <nav className="subtabs" aria-label="Trace views">
        {[['tree', 'Tree'], ['timeline', 'Timeline'], ['eval', 'Evaluation'], ['story', 'Conversation and decisions']].map(([k, l]) => <button key={k} className={view === k ? 'on' : ''} onClick={() => setView(k)}>{l}</button>)}
      </nav>
      <p className="view-help">{({tree:'Every step the assistant took, as boxes inside boxes. Click one to see what it received and what it replied.',timeline:'The same steps along a clock: what was slow, and what ran together.',eval:'Automatic quality checks on this run: proof for every answer, nothing invented, second check agrees.',story:'The conversation in order, with the decisions the assistant made from it.'})[view]}</p>
      {view !== 'story' && !run.trace && <section className="card"><p className="muted">This run has no copied Langfuse data yet. Run <code>npm run pipeline {visit.id}</code> again.</p></section>}
      {view === 'tree' && run.trace && <TreeView trace={run.trace} />}
      {view === 'timeline' && run.trace && <TimelineView trace={run.trace} />}
      {view === 'eval' && run.trace && <EvalView run={run} />}
      {view === 'story' && <>
      <section className="card">
        <h2 className="sec-title">1 · Steps <span className="muted">What ran, in order</span></h2>
        <ol className="t-steps">
          {run.steps.map((s, i) => (
            <li key={s.name}>
              <span className="n">{i + 1}</span>
              <div className="t-step-main">
                <b>{STEP_NAME[s.name] || s.name}</b> <code>{s.name}</code>
                <p className="muted small">{run.summaries[s.name] || ''}</p>
                <div className="bar"><i style={{ width: `${Math.max(3, (s.ms / maxMs) * 100)}%` }} /></div>
              </div>
              <span className="t-ms">{s.ms >= 1000 ? `${(s.ms / 1000).toFixed(1)} s` : `${s.ms} ms`}</span>
            </li>
          ))}
        </ol>
      </section>

      <section className="card">
        <h2 className="sec-title">2 · The conversation <span className="muted">What was said that mattered, in order</span></h2>
        <div className="row filters">
          <select value={field} onChange={(e) => setField(e.target.value)} aria-label="Filter by topic">
            <option value="all">All topics</option>
            {fields.map((f) => <option key={f} value={f}>{LABEL[f] || f}</option>)}
          </select>
          <select value={cert} onChange={(e) => setCert(e.target.value)} aria-label="Filter by certainty">
            <option value="all">Any certainty</option>
            {Object.entries(CERT).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
          <span className="muted small">{rows.length} of {run.rawFacts.length}</span>
        </div>
        <ul className="t-rows">
          {rows.map((f, i) => (
            <li key={i} className={`cert-${f.certainty}`}>
              <button className="t-time" onClick={() => onTranscript(Math.floor(f.timeSeconds))} title="Open in transcript">{mmss(f.timeSeconds)}</button>
              <div>
                <p><b>{who(f.speaker)}</b> on <b>{LABEL[f.field] || f.field}</b>: <span className="t-val">{f.value}</span> <span className={`q-cert ${f.certainty}`}>{CERT[f.certainty]}</span></p>
                <p className="muted small">“{f.quote}”</p>
              </div>
            </li>
          ))}
          {rows.length === 0 && <li className="muted">Nothing matches.</li>}
        </ul>
      </section>

      <section className="card">
        <h2 className="sec-title">3 · How each answer was decided <span className="muted">The rule that picked it</span></h2>
        <div className="t-dec">
          {dec.map(([k, d]) => (
            <div key={k} className="dec">
              <div className="dec-top"><b>{LABEL[k] || k}</b><span className={`pill ${d.result === 'Not provided' ? 'miss' : d.result === 'Decided later' ? 'defer' : 'ok'}`}>{d.result}</span></div>
              <p className="muted small">{d.rule}</p>
              {d.candidates.length > 1 && <ul className="cands">{d.candidates.map((c, i) => <li key={i}><button className="link" onClick={() => onTranscript(Math.floor(c.t))}>{mmss(c.t)}</button> {who(c.speaker)}: {c.value} <span className="muted">({CERT[c.certainty]})</span></li>)}</ul>}
            </div>
          ))}
          {dec.length === 0 && <p className="muted">No decisions recorded.</p>}
        </div>
      </section>

      <section className="card">
        <h2 className="sec-title">4 · Model calls and quality</h2>
        <table className="t-table">
          <thead><tr><th>Call</th><th>Part of the conversation</th><th>Statements</th><th>Tokens</th><th>Time</th></tr></thead>
          <tbody>{run.gens.map((g) => <tr key={g.name}><td>{g.name}</td><td>{mmss(g.from)}–{mmss(g.to)}</td><td>{g.facts}</td><td>{(g.inputTokens + g.outputTokens).toLocaleString()}</td><td>{(g.ms / 1000).toFixed(1)} s</td></tr>)}</tbody>
        </table>
        <p className="small muted">Model: {run.model}. Evidence on {Math.round(run.scores.evidence_exists * 100)}% of answers, {Math.round(run.scores.invented_value_rate * 100)}% invented, {Math.round(run.scores.field_exact_match * 100)}% match the known answers.</p>
      </section>
      </>}
    </div>
  )
}
