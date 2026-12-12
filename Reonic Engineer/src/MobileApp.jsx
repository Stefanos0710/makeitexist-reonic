import { useState } from 'react'
import { Provider, useApp } from './store'
import { VISITS } from './data/visits'
import Consultant from './Consultant'
import Guide from './guide/Guide'
import { Drawer } from './Evidence'
import { Lightbox, Toast } from './ui'
import CommentLayer from './CommentLayer'
import './index.css'
import './mobile.css'

const TABS = [['today', '☰', 'Today'], ['capture', '◎', 'Capture'], ['checklist', '✓', 'Checklist'], ['photos', '▣', 'Photos'], ['questions', '✉', 'Planner']]

function Shell() {
  const { state, visit } = useApp()
  const { dispatch } = useApp()
  const [tab, setTab] = useState('today')
  const [drawer, setDrawer] = useState(null)
  const [lb, setLb] = useState(null)
  window.__openPhoto = setLb
  const open = state.questions.filter((q) => q.status === 'open' && q.visitId === visit.id).length

  return (
    <div className="phone-stage">
      <div className="phone">
        <span className="notch" aria-hidden />
        <div className="phone-screen">
          <header className="m-top">
            <div><small>Consultant</small><b>Site Visit Copilot</b></div>
            <nav className="m-visits" aria-label="Visits">
              {VISITS.map((v) => <button key={v.id} className={v.id === visit.id ? 'on' : ''} onClick={() => { dispatch({ type: 'visit', id: v.id }); setDrawer(null) }}>V{v.n}</button>)}
            </nav>
          </header>
          <div className="m-body">
            {tab === 'capture' ? <Guide visitLabel="" /> : <Consultant onOpen={setDrawer} part={tab} />}
          </div>
          <nav className="m-tabs" aria-label="App sections">
            {TABS.map(([k, ic, l]) => (
              <button key={k} className={tab === k ? 'on' : ''} onClick={() => { setTab(k); setDrawer(null) }}>
                <span>{ic}{k === 'questions' && open > 0 && <i>{open}</i>}</span>{l}
              </button>
            ))}
          </nav>
          {drawer && <Drawer fieldKey={drawer} onClose={() => setDrawer(null)} onAsk={() => {}} />}
          {lb && <Lightbox id={lb} onClose={() => setLb(null)} />}
          <Toast />
          <CommentLayer page={`consultant-${tab}`} pins={false} />
        </div>
      </div>
      <aside className="phone-note"><b>Consultant app</b><p>Phone view of the on-site tool. On a real phone it fills the screen.</p><a href="/">Planner website ↗</a></aside>
    </div>
  )
}

export default function MobileApp() { return <Provider><Shell /></Provider> }
