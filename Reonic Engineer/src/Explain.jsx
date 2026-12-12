import { Icon } from './icons'
import { LiveBadge } from './live'
import { useMemo, useState } from 'react'
import { useApp } from './store'
import { AGENT_KEY, AGENT_LABEL } from '../server/agentmap.mjs'
import { mmss } from './engine'

const sure = (c) => (c == null ? 'not stated' : c >= 0.85 ? 'very sure' : c >= 0.6 ? 'fairly sure' : 'unsure')
const ms = (a, b) => { const d = new Date(b) - new Date(a); return d >= 1000 ? `${(d / 1000).toFixed(1)} s` : `${d} ms` }

function Stage({ n, title, what, children, action }) {
  return (
    <li className="ex-stage">
      <span className="ex-n">{n}</span>
      <div className="ex-body">
        <h3>{title}</h3>
        <p className="ex-what">{what}</p>
        <div className="ex-data">{children}</div>
        {action}
      </div>
    </li>
  )
}

/** One answer, followed from proof to decision. Every stage says in plain words what it is and why it exists. */
export default function Explain({ onTranscript, onView }) {
  const { visit, run, verdicts, live } = useApp()
  const keys = useMemo(() => (run ? Object.keys(run.facts).filter((k) => run.facts[k].status === 'filled') : []), [run])
  const [pick, setPick] = useState(null)
  if (!run) return <div className="explain"><section className="card"><p className="muted">No run for this visit yet.</p></section></div>
  const field = pick && keys.includes(pick) ? pick : keys.includes('tile') ? 'tile' : keys[0]
  const f = run.facts[field]
  const obs = (run.trace?.observations || []).find((o) => o.id === f?.obsId)
  const v = verdicts.find((x) => x.visitId === visit.id && x.agentField === field)
  const sc = Object.fromEntries((run.trace?.scores || []).map((s) => [s.name, s.value]))
  const total = Object.values(run.facts).filter((x) => x.status === 'filled').length

  const views = [
    ['tree', 'Tree', 'Which step did what.', 'Every step the assistant took is a box inside a bigger box. Click a box to see what it was given and what it replied. Use it when an answer looks wrong, to find where it went wrong.'],
    ['timeline', 'Timeline', 'How long each step took.', 'The same steps laid out along a clock. Use it to see what was slow and what ran at the same time.'],
    ['eval', 'Evaluation', 'Automatic checks.', 'After every run the system scores itself: does each answer have proof, did anything get made up, did a second check agree. Think of it as a quality stamp on the run.'],
    ['review', 'Your decisions', 'You against the assistant.', 'Each time you press Looks right or Change, it is saved next to what the assistant said and how sure it was. Over time this shows if "very sure" really means right.'],
  ]

  return (
    <div className="explain">
      <section className="ex-head">
        <p className="eyebrow">Behind the answers · {visit.site}</p>
        <h1>How the assistant<br />got each answer</h1>
        <p className="muted">Pick any answer. You see the proof, what the assistant thought, which step produced it, how it was double-checked, and what you decided. Nothing here is hidden.</p>
        <LiveBadge live={live} />
      </section>

      <div className="ex-pick" role="tablist" aria-label="Pick an answer">
        {keys.map((k) => <button key={k} role="tab" aria-selected={k === field} className={k === field ? 'on' : ''} onClick={() => setPick(k)}>{AGENT_LABEL[k] || k}</button>)}
      </div>

      <section className="card ex-card">
        <div className="ex-answer"><span className="muted small">{AGENT_LABEL[field] || field}</span><b>{String(f.value)}</b></div>
        <ol className="ex-flow">
          <Stage n="1" title="The proof" what="The exact words from the visit that this answer rests on. If there is no quote, there is no answer."
            action={<button className="link small" onClick={() => onTranscript(f.t)}><Icon n="chat" />Open in the conversation at {mmss(f.t)}</button>}>
            <blockquote>“{f.quote}”</blockquote>
            <span className="chip">{{ stated: 'Said clearly', hedged: 'Said with doubt', hearsay: 'Second hand', deferred: 'Left for later' }[f.certainty] || f.certainty}</span>
          </Stage>

          <Stage n="2" title="What the assistant thought" what="A one-line reason in its own words, and how sure it said it was. This is what you would ask a colleague: why did you write that?">
            <p>{f.reasoning}</p>
            <div className="ex-conf"><div className="cal-bar"><i style={{ width: `${Math.round((f.confidence ?? 0) * 100)}%` }} /></div><b>{Math.round((f.confidence ?? 0) * 100)}% · {sure(f.confidence)}</b></div>
          </Stage>

          <Stage n="3" title="The step that produced it" what="The assistant works in small steps. This is the one that wrote this answer. You can open it and read exactly what it was given and what it replied."
            action={<button className="link small" onClick={() => onView('tree', f.obsId)}><Icon n="list" />Show this step in the Tree</button>}>
            {obs ? <p><b>{f.chunk?.replaceAll('_', ' ')}</b> · {ms(obs.start, obs.end)}{obs.usage ? ` · ${obs.usage.total || ''} tokens` : ''}</p> : <p className="muted">Step details are not loaded.</p>}
          </Stage>

          <Stage n="4" title="A second opinion" what="A different AI call that only checks one thing: does this quote really support this answer? If not, the answer is flagged for you.">
            {f.judge ? <p className={f.judge.supports ? 'ok-t' : 'bad-t'}><b><Icon n={f.judge.supports ? 'checkCircle' : 'alert'} />{f.judge.supports ? 'The quote supports it' : 'The quote is weak'}</b><br /><span className="muted">{f.judge.reason}</span></p> : <p className="muted">Not checked.</p>}
          </Stage>

          <Stage n="5" title="Your decision" what="What you decide is saved next to the assistant's answer. It is how we learn when to trust it and when not to.">
            {v ? <p><b><Icon n={v.verdict === 'accepted' ? 'check' : v.verdict === 'corrected' ? 'edit' : 'close'} />{v.verdict === 'accepted' ? 'You agreed' : v.verdict === 'corrected' ? 'You changed it' : 'You rejected it'}</b>{v.humanValue ? <> → “{v.humanValue}”</> : null}{v.reason ? <><br /><span className="muted">{v.reason}</span></> : null}</p> : <p className="muted">Not decided yet. Press “Looks right” or “Change” on the Visit page.</p>}
          </Stage>
        </ol>
      </section>

      <section className="card">
        <h2 className="sec-title"><Icon n="steps" />This whole run in three numbers</h2>
        <div className="ex-nums">
          <div><b>{Math.round((sc.evidence_exists ?? 0) * 100)}%</b><span>of the {total} answers have a quote behind them</span></div>
          <div><b>{Math.round((sc.invented_value_rate ?? 0) * 100)}%</b><span>were made up. This must stay at 0</span></div>
          <div><b>{Math.round((sc.judge_support_rate ?? 0) * 100)}%</b><span>of quotes the second check found convincing</span></div>
        </div>
      </section>

      <section className="card">
        <h2 className="sec-title"><Icon n="eye" />The four views, in plain words <span className="muted">Open any of them to look closer</span></h2>
        <div className="ex-views">
          {views.map(([k, name, tag, text]) => (
            <button key={k} className="ex-view" onClick={() => onView(k)}>
              <b><Icon n={{ tree: 'list', timeline: 'clock', eval: 'shield', review: 'user' }[k] || 'eye'} />{name}</b><em>{tag}</em><p>{text}</p><span className="link small">Open <Icon n="arrow" /></span>
            </button>
          ))}
        </div>
        {run.traceUrl && <p className="muted small ex-foot">Everything above is recorded in Langfuse, the tool that stores each run. <a href={run.traceUrl} target="_blank" rel="noreferrer">Open this run in Langfuse ↗</a></p>}
      </section>
    </div>
  )
}
