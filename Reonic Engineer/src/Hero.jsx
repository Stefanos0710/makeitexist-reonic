import { Icon } from './icons'
import { useEffect, useState } from 'react'
import { useApp } from './store'
import { VISITS } from './data/visits'
import { answeredPct } from './Analytics'

const WORDS = ['a quote', 'a photo', 'a timestamp', 'a trace']
const PHOTO = { v1: 'p09', v2: 'p11', v3: 'p21' }
const HOW = [
  ['01', 'Collect', 'The consultant photographs and explains on site.'],
  ['02', 'Prepare', 'The assistant reads it all and shows the proof for each answer.'],
  ['03', 'You decide', 'You confirm, change or ask. Then you design.'],
]

export default function Hero({ go }) {
  const { run, visit, fields, ready, dispatch } = useApp()
  const [i, setI] = useState(0)
  useEffect(() => { const t = setInterval(() => setI((x) => (x + 1) % WORDS.length), 2400); return () => clearInterval(t) }, [])
  const val = (k) => fields.find((f) => f.k === k)?.value
  const answered = answeredPct(fields)

  return (
    <div className="hl">
      <header className="hl-top">
        <span className="hl-logo"><i aria-hidden>◐</i>Site Visit Copilot</span>
        <nav className="hl-nav">
          <button onClick={() => go('main', 'planner')}><Icon n="home" />Visits</button>
          <button onClick={() => go('quality')}><Icon n="shield" />Quality</button>
        </nav>
        <button className="hl-btn dark sm" onClick={() => go('main', 'planner')}><Icon n="arrow" />Open visits</button>
      </header>

      <section className="hl-center">
        <p className="hl-kicker"><span />Roof and meter cabinet · Reonic site visits</p>
        <h1>Every answer on site,<br />backed by <span className="swap" key={i}>{WORDS[i]}</span></h1>
        <p className="hl-sub">It listens to the sales visit, reads the photos and prepares your checklist. Every answer shows where it came from, and nothing is filled in without proof.</p>
        <div className="hl-cta">
          <button className="hl-btn dark" onClick={() => go('main', 'planner')}>Open a visit <Icon n="external" /></button>
          <button className="hl-btn" onClick={() => go('quality')}><Icon n="shield" />Can I trust it?</button>
        </div>
      </section>

      <section className="hl-stage">
        <img src={`/photos/${PHOTO[visit.id]}.jpg`} alt={`Site photo, ${visit.title}`} />
        <div className="hl-tabs" role="tablist">
          {VISITS.map((v) => <button key={v.id} className={v.id === visit.id ? 'on' : ''} onClick={() => dispatch({ type: 'visit', id: v.id })}>{v.site}</button>)}
        </div>
        <div className="hl-glass g1"><small>Tile</small><b>{val('tile') || 'Not provided'}</b><em><Icon n="check" />from photo and speech</em></div>
        <div className="hl-glass g2"><small>Roof pitch</small><b>{val('pitch') || 'Not provided'}</b><em>Drone measurement</em></div>
        <div className="hl-glass g3"><small>{visit.title}</small><strong>{answered}%</strong><em>{ready.state === 'blocked' ? `Blocked by ${ready.blockers.length}` : 'Ready'}{run ? ` · ${run.steps.length} steps traced` : ''}</em></div>
      </section>

      <section className="hl-how">
        {HOW.map(([n, t, d]) => <article key={n}><span>{n}</span><h3><Icon n={{ Collect: 'camera', Prepare: 'spark', 'You decide': 'checkCircle' }[t]} />{t}</h3><p>{d}</p></article>)}
      </section>
    </div>
  )
}
