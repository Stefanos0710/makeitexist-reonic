import { Icon } from './icons'
import { useLive, LiveBadge } from './live'
import { useEffect, useMemo, useState } from 'react'
import { useApp } from './store'
import { AGENT_LABEL } from '../server/agentmap.mjs'

const pct = (n) => (n == null ? '–' : `${Math.round(n * 100)}%`)
const VN = (id) => id.replace('v', 'Visit ')

const CONSULT_AGENT = { voice: 'Voice agent', electrical: 'Electrical agent', roof: 'Roof agent', site_geo: 'Site agent', photo_sorter: 'Photo sorter', crosscheck: 'Cross-check', user: 'Consultant’s own answers' }

function ConsultantQuality() {
  const [q, setQ] = useState(null)
  useEffect(() => { fetch('/api/consult/quality').then((r) => r.json()).then((x) => x.agents && setQ(x)).catch(() => {}) }, [])
  if (!q) return null
  const wrong = q.agents.flatMap((a) => (a.agent === 'user' ? [] : a.disagreements.map((d) => ({ ...d, agent: a.agent }))))
  return (
    <section className="card">
      <h2 className="sec-title"><Icon n="user" />Consultant visits <span className="count">{q.visits}</span></h2>
      {q.agents.length === 0 ? <p className="muted">Run the judge or evaluate an answer under Consultant visits, and it shows here.</p> : (
        <table className="q-tbl">
          <thead><tr><th>Agent</th><th>Judge: proof supports it</th><th>You: answer is right</th></tr></thead>
          <tbody>{q.agents.map((a) => <tr key={a.agent}><td>{CONSULT_AGENT[a.agent] || a.agent}</td><td>{a.judged ? `${a.supported} of ${a.judged}` : '–'}</td><td>{a.checked ? `${a.right} of ${a.checked}` : '–'}</td></tr>)}</tbody>
        </table>
      )}
      {wrong.length > 0 && <><h3 className="small">What you marked wrong</h3><ul className="q-list">{wrong.map((d, i) => <li key={i}><b>{d.question}</b> <span className="muted small">{CONSULT_AGENT[d.agent] || d.agent} · {d.visit}</span><p>Agent: “{d.answer}” → You: “{d.yours}”</p></li>)}</ul></>}
      {q.weak.length > 0 && <><h3 className="small">Where the judge found the proof weak</h3><ul className="q-list">{q.weak.map((d, i) => <li key={i}><b>{d.question}</b> <span className="muted small">{d.visit}</span><p>“{d.answer}”: {d.reason}</p></li>)}</ul></>}
    </section>
  )
}

export default function Quality({ dev }) {
  const { verdicts, photoRuns, runs } = useApp()
  const summary = useLive('/api/live/summary')
  const s = useMemo(() => {
    const n = verdicts.length, ok = verdicts.filter((v) => v.verdict === 'accepted').length
    const band = (lo, hi) => { const b = verdicts.filter((v) => v.agentConfidence != null && v.agentConfidence >= lo && v.agentConfidence < hi); return { n: b.length, ok: b.filter((v) => v.verdict === 'accepted').length } }
    const all = Object.values(photoRuns).flatMap((r) => r.photos)
    return { n, ok, corrected: verdicts.filter((v) => v.verdict !== 'accepted'), bands: [['Very sure (90% and up)', band(0.9, 1.01)], ['Fairly sure', band(0.6, 0.9)], ['Unsure', band(0, 0.6)]], photos: all.length, usable: all.filter((p) => p.usable).length, retake: all.filter((p) => !p.usable) }
  }, [verdicts, photoRuns])
  const answers = Object.values(runs).reduce((a, r) => a + Object.values(r.facts).filter((f) => f.status === 'filled').length, 0)
  const headline = s.n === 0
    ? 'No answers checked yet.'
    : `You agreed with ${s.ok} of ${s.n} answers${s.corrected.length ? ` and corrected ${s.corrected.length}` : ''}.`

  return (
    <div className="quality">
      <section className="qr-head">
        <p className="eyebrow">Quality report</p>
        <h1>Can you trust<br />the assistant?</h1>
        <p className="q-line">{headline}</p>
        <p className="muted">Each time you press "Looks right" or "Change" on the Visit page, it lands here. Over time this shows where the assistant is solid and where to keep checking.</p>
      </section>

      <section className="card q-live">
        <h2 className="sec-title"><Icon n="refresh" />In Langfuse now <span className="muted">All visits, last 13 days, including test runs</span></h2>
        <LiveBadge live={summary} />
        {summary.data && <div className="q-nums">
          {[['planner_agrees', 'planner decisions agreed', 'user'], ['engineer_agrees', 'engineer checks agreed', 'check'], ['judge_quote_supports_value', 'proofs the judge accepted', 'shield'], ['consultant_review', 'consultant reviews', 'chat']].map(([k, l, ic]) => { const x = summary.data.scores[k]; return (
            <div key={k} className="cs"><b>{!x ? '–' : x.numeric ? <>{Math.round(x.sum)}<small>/{x.n}</small></> : x.n}</b><span><Icon n={ic} />{l}</span></div>) })}
        </div>}
      </section>

      <div className="q-nums">
        <div className="cs"><b>{s.n}<small>/{answers}</small></b><span><Icon n="eye" />answers you checked</span></div>
        <div className="cs"><b>{pct(s.n ? s.ok / s.n : null)}</b><span><Icon n="checkCircle" />were right</span></div>
        <div className="cs"><b>{s.corrected.length}</b><span><Icon n="edit" />you corrected</span></div>
        <div className="cs"><b>{s.photos ? `${s.usable}/${s.photos}` : '–'}</b><span><Icon n="camera" />photos usable</span></div>
      </div>

      <div className="q-two">
        <section className="card">
          <h2 className="sec-title"><Icon n="shield" />When it says it is sure, is it right?</h2>
          {s.n === 0 ? <p className="muted">Check a few answers and this fills in.</p> : s.bands.map(([label, b]) => (
            <div key={label} className="cal-row q"><span>{label}</span><div className="cal-bar"><i style={{ width: b.n ? `${(b.ok / b.n) * 100}%` : 0 }} /></div><b>{b.n ? `${b.ok} of ${b.n} right` : 'none yet'}</b></div>
          ))}
        </section>

        <section className="card">
          <h2 className="sec-title"><Icon n="edit" />What you corrected <span className="count">{s.corrected.length}</span></h2>
          {s.corrected.length === 0 ? <p className="muted">Nothing corrected yet.</p> : (
            <ul className="q-list">
              {s.corrected.map((v) => (
                <li key={v.id}>
                  <b>{AGENT_LABEL[v.agentField] || v.agentField}</b> <span className="muted small">{VN(v.visitId)}</span>
                  <p>Assistant: “{v.agentValue ?? 'nothing'}” → You: “{v.humanValue || 'should be empty'}”</p>
                  {v.reason && <p className="muted small">{v.reason}</p>}
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <ConsultantQuality />

      {s.retake.length > 0 && (
        <section className="card">
          <h2 className="sec-title"><Icon n="camera" />Photos the assistant could not use <span className="count">{s.retake.length}</span></h2>
          <div className="q-ph">
            {s.retake.map((p) => (
              <figure key={p.id}><img src={`${import.meta.env.BASE_URL}photos/${p.id}.jpg`} alt={p.title} loading="lazy" /><figcaption><b>{p.title}</b><span>{p.issues.filter((i) => i !== 'none').join(', ') || 'not usable'}</span></figcaption></figure>
            ))}
          </div>
        </section>
      )}
      <p className="small muted q-foot">Every check is also recorded for the team that improves the assistant. See the Agent log tab for how each answer was produced.</p>
    </div>
  )
}
