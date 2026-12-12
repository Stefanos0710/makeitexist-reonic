import { useEffect, useRef, useState } from 'react'
import { STEPS } from './steps'
import Scene from './scenes'
import './guide.css'

const KEY = 'svc-guide-v1'
const photo = (id) => `${import.meta.env.BASE_URL}photos/${id}.jpg`

function useTyped(text, speed = 16) {
  const [n, setN] = useState(0)
  useEffect(() => {
    setN(0)
    const t = setInterval(() => setN((x) => (x >= text.length ? (clearInterval(t), x) : x + 1)), speed)
    return () => clearInterval(t)
  }, [text, speed])
  return text.slice(0, n)
}

export default function Guide({ visitLabel }) {
  const [i, setI] = useState(0)
  const [done, setDone] = useState(() => { try { return JSON.parse(localStorage.getItem(KEY)) || {} } catch { return {} } })
  const [play, setPlay] = useState(false)
  const [tick, setTick] = useState(0)
  const s = STEPS[i]
  const typed = useTyped(s.coach)
  const total = STEPS.length
  const count = STEPS.filter((x) => done[x.id]).length
  const timer = useRef()

  useEffect(() => { localStorage.setItem(KEY, JSON.stringify(done)) }, [done])
  useEffect(() => {
    clearTimeout(timer.current)
    if (play) timer.current = setTimeout(() => (i < total - 1 ? setI(i + 1) : setPlay(false)), 9000)
    return () => clearTimeout(timer.current)
  }, [play, i, total])

  const go = (n) => { setI(Math.max(0, Math.min(total - 1, n))); setTick((t) => t + 1) }
  const mark = () => { setDone({ ...done, [s.id]: !done[s.id] }); if (!done[s.id] && i < total - 1) setTimeout(() => go(i + 1), 450) }

  return (
    <div className="guide">
      <section className="g-head">
        <div>
          <p className="eyebrow">Capture guide · for sales and consultants</p>
          <h1>What to photograph<br />and what to ask</h1>
          <p className="muted" style={{ maxWidth: 480 }}>Follow the steps on site. Each one shows how to frame the shot, what to say out loud, and which planner fields it fills. {visitLabel}</p>
        </div>
        <div className="g-prog">
          <b>{count}<span>of {total} steps captured</span></b>
          <div className="g-bar"><i style={{ width: `${(count / total) * 100}%` }} /></div>
        </div>
      </section>

      <div className="g-body">
        <ol className="g-list" aria-label="Steps">
          {STEPS.map((x, n) => (
            <li key={x.id}><button className={`${n === i ? 'on' : ''} ${done[x.id] ? 'done' : ''}`} onClick={() => go(n)}><span className="n">{done[x.id] ? '✓' : n + 1}</span>{x.title}</button></li>
          ))}
        </ol>

        <section className="g-stage">
          <div className="g-top"><span>Step {i + 1} of {total} · {s.kind === 'ask' ? 'Conversation' : 'Photo'}</span><span className="chip">About {s.time}</span></div>
          <Scene type={s.scene} tick={`${i}-${tick}`} />
          <div className="g-coach">
            <span className="coach-av" aria-hidden>🎯</span>
            <div className="coach-bub" aria-live="polite"><b style={{ display: 'block', fontWeight: 600, marginBottom: 4 }}>{s.title}</b>{typed}<span className="cur" /></div>
          </div>
          <div className="g-ctl">
            <button className="btn ghost-d" onClick={() => go(i - 1)} disabled={i === 0}>← Back</button>
            <button className={`btn ${done[s.id] ? 'done' : 'primary'}`} onClick={mark}>{done[s.id] ? '✓ Captured' : s.kind === 'ask' ? 'Asked everything' : 'I took this photo'}</button>
            <span className="grow" />
            <button className="btn ghost-d" onClick={() => setPlay(!play)}>{play ? '❚❚ Pause tour' : '▶ Play tour'}</button>
            <button className="btn ghost-d" onClick={() => go(i + 1)} disabled={i === total - 1}>Next →</button>
          </div>
        </section>

        <aside className="g-side">
          {s.questions && (
            <section className="card"><h3>Ask these</h3>
              <ul className="g-q">{s.questions.map(([q, f]) => <li key={q}><span>{q}</span><em>{f}</em></li>)}</ul>
            </section>)}
          <section className="card"><h3>Do</h3><ul className="g-do">{s.do.map((t) => <li key={t}>{t}</li>)}</ul></section>
          <section className="card"><h3>Avoid</h3><ul className="g-dont">{s.dont.map((t) => <li key={t}>{t}</li>)}</ul></section>
          {s.good && (
            <section className="card"><h3>Good and bad example</h3>
              <div className="g-ex">
                <figure className="ok"><img src={photo(s.good)} alt="Good example" /><figcaption>Good</figcaption><small>The planner can use this.</small></figure>
                <figure className="no"><img src={photo(s.bad)} alt="Bad example" /><figcaption>Retake</figcaption><small>{s.badWhy}</small></figure>
              </div>
            </section>)}
          <section className="card"><h3>This fills in the planner view</h3><div className="g-fills">{s.fills.map((f) => <span key={f}>{f}</span>)}</div></section>
        </aside>
      </div>

      <section className="g-fin">
        <div><b>{count === total ? 'All steps captured. Safe to leave.' : `${total - count} step${total - count === 1 ? '' : 's'} still to do`}</b><p className="muted small">Anything you skip shows up as a gap for the planner and a blocker if it is required.</p></div>
        <button className="btn" onClick={() => { setDone({}); go(0) }}>Start over</button>
      </section>
    </div>
  )
}
