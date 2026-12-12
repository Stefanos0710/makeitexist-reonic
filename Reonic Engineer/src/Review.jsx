import { useMemo } from 'react'
import { useApp } from './store'
import { AgentAnswer, levelOf } from './AgentCard'
import { AGENT_LABEL } from '../server/agentmap.mjs'

const pct = (n) => (n == null ? '–' : `${Math.round(n * 100)}%`)
const SLOT = { cover: 'Roof to cover', nocover: 'Roof not to cover', tile: 'Roof tile', scaffold: 'Scaffolding area', cabinet: 'Open cabinet', m180: 'Meter 1.8.0', m280: 'Meter 2.8.0', box: 'Service box', other: 'Other', tray: 'Needs assignment' }

export default function Review({ onStep }) {
  const { visit, run, runs, verdicts, photoRuns, experiments } = useApp()
  const facts = run ? Object.entries(run.facts).filter(([, f]) => f.status !== 'missing') : []
  const mine = verdicts.filter((v) => v.visitId === visit.id)
  const stats = useMemo(() => {
    const all = verdicts
    const n = all.length, ok = all.filter((v) => v.verdict === 'accepted').length
    const bucket = (lo, hi) => { const b = all.filter((v) => v.agentConfidence != null && v.agentConfidence >= lo && v.agentConfidence < hi); return { n: b.length, rate: b.length ? b.filter((v) => v.verdict === 'accepted').length / b.length : null } }
    const total = Object.values(runs).reduce((a, r) => a + Object.values(r.facts).filter((f) => f.status !== 'missing').length, 0)
    return { n, ok, total, rate: n ? ok / n : null, corr: all.filter((v) => v.verdict !== 'accepted').length, buckets: [['90% and up', bucket(0.9, 1.01)], ['60 to 89%', bucket(0.6, 0.9)], ['Below 60%', bucket(0, 0.6)]] }
  }, [verdicts, runs])
  const photos = photoRuns[visit.id]
  const slotOk = photos ? photos.photos.filter((p) => p.slot === p.handSlot).length : 0

  if (!run) return <div className="review"><section className="card"><p className="muted">No agent run for this visit yet. Run <code>npm run pipeline {visit.id}</code>.</p></section></div>

  return (
    <div className="review">
      <section className="rv-head">
        <div>
          <p className="eyebrow">Planner review · visit {visit.n}</p>
          <h1>Agent against<br />your judgment</h1>
          <p className="muted">The agent answers from the conversation and the photos. You decide whether it was right. Every decision is saved with the agent's reasoning, so the agent can be measured and improved.</p>
        </div>
        <div className="rv-kpis">
          <div className="cs"><b>{stats.n}<small>/{stats.total}</small></b><span>answers reviewed</span><em>across all visits</em></div>
          <div className="cs"><b>{pct(stats.rate)}</b><span>agent was right</span><em>{stats.corr} corrected or rejected</em></div>
          <div className="cs"><b>{pct(run.scores.agent_confidence_avg)}</b><span>agent's own confidence</span><em>average, this visit</em></div>
        </div>
      </section>

      <section className="card">
        <h2 className="sec-title">1 · Review the agent's answers <span className="muted">Agree, or correct it and say why</span></h2>
        <div className="rv-rows">
          {facts.map(([k, f]) => (
            <div key={k} className="rv-row">
              <div className="rv-field"><b>{AGENT_LABEL[k] || k}</b></div>
              <AgentAnswer visitId={visit.id} agentField={k} fact={f} onStep={onStep} compact />
            </div>
          ))}
          {facts.length === 0 && <p className="muted">The agent filled nothing for this visit.</p>}
        </div>
      </section>

      <div className="rv-two">
        <section className="card">
          <h2 className="sec-title">2 · Is the agent's confidence honest? <span className="muted">Calibration</span></h2>
          {stats.n === 0 ? <p className="muted">Review a few answers and this fills in. A good agent is right about 90% of the time when it says 90%.</p> : (
            <div className="cal">
              {stats.buckets.map(([label, b]) => (
                <div key={label} className="cal-row"><span>{label}</span><div className="cal-bar"><i style={{ width: b.rate == null ? 0 : `${b.rate * 100}%` }} /></div><b>{b.rate == null ? 'no data' : `${Math.round(b.rate * 100)}% right`}</b><small>{b.n} answered</small></div>
              ))}
            </div>
          )}
          <p className="small muted">Each decision is stored in Langfuse as <code>planner_verdict</code> and <code>planner_agrees</code>, next to the agent's <code>agent_confidence</code> on the same step.</p>
        </section>

        <section className="card">
          <h2 className="sec-title">3 · Prompt versions <span className="muted">Experiment</span></h2>
          {experiments ? (
            <table className="t-table">
              <thead><tr><th>Visit</th><th>Version</th><th>Matches</th><th>Quote support</th><th>Confidence</th><th>Empty</th></tr></thead>
              <tbody>{Object.entries(experiments).flatMap(([v, byV]) => Object.entries(byV).sort().map(([ver, r]) => (
                <tr key={v + ver}><td>{v.replace('v', 'Visit ')}</td><td><span className={`pill ${ver === 'a' ? 'na' : 'ok'}`}>{ver === 'a' ? 'A · base' : 'B · strict'}</span></td><td>{pct(r.match)}</td><td>{pct(r.judge)}</td><td>{pct(r.confidence)}</td><td>{r.missing}</td></tr>
              )))}</tbody>
            </table>
          ) : <p className="muted">Run <code>PROMPT_VARIANT=b npm run pipeline v1</code> to compare a second prompt.</p>}
          <p className="small muted">B asks for less confidence unless two statements agree. Runs are tagged <code>prompt:a</code> and <code>prompt:b</code> in Langfuse.</p>
        </section>
      </div>

      <section className="card">
        <h2 className="sec-title">4 · Photo agent <span className="muted">What it saw in each photo</span></h2>
        {!photos ? <p className="muted">Run <code>node server/photos.mjs {visit.id}</code> to classify the photos.</p> : (
          <>
            <p className="small muted">Slot agrees with the hand label on {slotOk} of {photos.photos.length}. Hand labels are a draft made by eye, so a difference is a question, not an error.</p>
            <div className="ph-grid">
              {photos.photos.map((p) => (
                <article key={p.id} className={`ph-card ${p.usable ? '' : 'bad'}`}>
                  <img src={`${import.meta.env.BASE_URL}photos/${p.id}.jpg`} alt={p.title} loading="lazy" onClick={() => window.__openPhoto && window.__openPhoto(p.id)} />
                  <div className="ph-body">
                    <div className="ph-top"><b>{SLOT[p.slot]}</b><span className={`ag-conf ${levelOf(p.confidence)}`}><i style={{ width: pct(p.confidence) }} />{pct(p.confidence)}</span></div>
                    <p className="small">{p.usable ? '✓ Usable' : `✕ Retake: ${p.issues.filter((i) => i !== 'none').join(', ') || 'not usable'}`}</p>
                    {p.reading && <p className="small"><b>Reads:</b> {p.reading}</p>}
                    <p className="small muted">{p.reasoning}</p>
                    {p.slot !== p.handSlot && <p className="small warnx">Hand label says {SLOT[p.handSlot] || p.handSlot}</p>}
                    <button className="link small" onClick={() => onStep(p.obsId)}>See the step</button>
                  </div>
                </article>
              ))}
            </div>
          </>
        )}
      </section>
    </div>
  )
}
