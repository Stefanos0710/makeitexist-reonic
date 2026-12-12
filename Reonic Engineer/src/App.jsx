import { Icon } from './icons'
import { useEffect, useState } from 'react'
import { Provider, useApp, who } from './store'
import { READY_LABEL, mmss } from './engine'
import Planner from './Planner'
import Hero from './Hero'
import Quality from './Quality'
import Explain from './Explain'
import AgentLog from './AgentLog'
import Report from './Report'
import CommentLayer from './CommentLayer'
import Sidebar from './Sidebar'
import { Drawer, AskModal } from './Evidence'
import { Lightbox, Toast } from './ui'
import './index.css'

function TranscriptPanel({ t, onClose }) {
  const { transcripts, visit } = useApp()
  const segs = transcripts[visit.id] || []
  const [q, setQ] = useState('')
  const list = segs.map((s, i) => ({ ...s, i })).filter((s) => !q || s.text.toLowerCase().includes(q.toLowerCase()))
  return (
    <aside className="drawer wide" role="dialog" aria-label="Transcript">
      <header><button className="icon-btn" onClick={onClose} aria-label="Close"><Icon n="close" /></button><div><p className="eyebrow">Transcript</p><h3>{visit.title}</h3></div></header>
      <div className="d-body">
        <input className="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search the conversation" aria-label="Search transcript" />
        <ol className="full-tr">
          {list.map((s) => (
            <li key={s.i} ref={(el) => { if (el && t && Math.floor(s.timeSeconds) === t) el.scrollIntoView({ block: 'center' }) }} className={t && Math.floor(s.timeSeconds) === t ? 'hit' : ''}>
              <span>{mmss(s.timeSeconds)}</span><b>{who(s.speaker)}</b> {s.text}
            </li>
          ))}
        </ol>
      </div>
    </aside>
  )
}

function Shell() {
  const { state, dispatch, visit, ready, fields, run } = useApp()
  const [tab, setTab] = useState('home')
  const [drawer, setDrawer] = useState(null)
  const [ask, setAsk] = useState(null)
  const [tr, setTr] = useState(null)
  const [lb, setLb] = useState(null)
  const role = state.role
  const [side, setSide] = useState(() => window.innerWidth >= 700)
  const openQs = state.questions.filter((q) => q.status === 'open').length

  useEffect(() => { setDrawer(null); setTr(null) }, [visit.id])

  // Lightbox is opened through a store action to keep Thumb simple.
  window.__openPhoto = setLb

  const go = (t, r, v) => { if (r) dispatch({ type: 'role', role: r }); if (v) dispatch({ type: 'visit', id: v }); setTab(t); setDrawer(null) }
  const openStep = (id) => { window.__traceFocus = id; window.__traceView = 'tree'; setTab('log'); setDrawer(null); window.scrollTo(0, 0) }
  const openView = (k, id) => { window.__traceFocus = id || null; window.__traceView = k; setTab('log'); window.scrollTo(0, 0) }
  window.__goLog = () => { window.__traceView = 'tree'; window.__traceFocus = null; setTab('log'); window.scrollTo(0, 0) }
  if (tab === 'home') return <><Hero go={go} /><CommentLayer page="start" /></>

  const pageName = tab === 'main' ? role : tab
  return (
    <>
    <Sidebar open={side} onToggle={() => setSide(!side)} onVisit={() => setTab('main')} />
    <div className={`app ${side ? 'has-side' : ''}`}>
      <header className="top">
        <button className="brand" onClick={() => setTab('home')} title="Back to start"><span className="logo" aria-hidden>◐</span><b>Site Visit Copilot</b></button>
        <nav className="sections" aria-label="Sections">
          {[['planner', 'Visit', 'home'], ['explain', 'How it decided', 'bulb'], ['log', 'Agent log', 'list'], ['quality', 'Quality', 'shield'], ['report', 'Report', 'file']].map(([k, l, ic]) => {
            const on = k === 'planner' ? role === 'planner' && tab === 'main' : k === 'consultant' ? role === 'consultant' && tab === 'main' : tab === k
            const click = () => (k === 'planner' ? go('main', 'planner') : k === 'consultant' ? go('main', 'consultant') : go(k))
            return <button key={k} className={on ? 'on' : ''} onClick={click}><Icon n={ic} />{l}{k === 'consultant' && openQs > 0 && <i>{openQs}</i>}</button>
          })}
        </nav>
      </header>

      <main className={drawer || tr ? 'with-drawer' : ''}>
        {tab === 'report' ? <Report /> : tab === 'quality' ? <Quality /> : tab === 'explain' ? <Explain onTranscript={(t) => setTr(t)} onView={openView} /> : tab === 'log' ? <AgentLog key={window.__traceView + window.__traceFocus} onTranscript={(t) => setTr(t)} /> : <Planner onOpen={setDrawer} onAsk={setAsk} onTranscript={(t) => setTr(t || 0)} />}
      </main>

      {drawer && <Drawer fieldKey={drawer} onClose={() => setDrawer(null)} onAsk={(f) => setAsk(f)} onStep={openStep} />}
      {tr !== null && !drawer && <TranscriptPanel t={tr} onClose={() => setTr(null)} />}
      {ask && <AskModal field={ask} onClose={() => setAsk(null)} />}
      {lb && <Lightbox id={lb} onClose={() => setLb(null)} />}
      <Toast />
      <footer className="foot">Demo with seeded results. Photos and transcripts are fictional. <button className="link" onClick={() => { if (confirm('Reset all demo changes?')) dispatch({ type: 'reset' }) }}><Icon n="refresh" />Reset demo</button></footer>
    </div>
    <CommentLayer page={pageName} />
    </>
  )
}

export default function App() {
  return <Provider><Shell /></Provider>
}
