import { Icon } from './icons'
import { useApp } from './store'
import { VISITS } from './data/visits'

const say = (name, detail) => window.dispatchEvent(new CustomEvent(name, { detail }))

/** Chat-app style sidebar: start a chat, open the visit. */
export default function Sidebar({ open, onToggle, onVisit }) {
  const { visit, state, dispatch } = useApp()
  if (!open) return <button className="side-open" onClick={onToggle} aria-label="Show sidebar" title="Show sidebar"><Icon n="menu" size={18} /></button>

  return (
    <aside className="side-bar" aria-label="Visit">
      <header><b>Copilot</b><button onClick={onToggle} aria-label="Hide sidebar" title="Hide sidebar"><Icon n="panel" size={18} /></button></header>

      <button className="side-new" onClick={() => say('svc-new-chat')}><i aria-hidden><Icon n="plus" size={14} /></i>New chat</button>

      <div className="side-scroll">
        <h4><Icon n="home" />Visit</h4>
        {VISITS.map((v) => (
          <button key={v.id} className={`side-item ${v.id === visit.id ? 'on' : ''}`} onClick={() => { dispatch({ type: 'visit', id: v.id }); onVisit() }} title={v.site}>
            <span><Icon n="user" />{v.site}</span>
            <em className={`st-${state.handoff[v.id]?.status}`} title={state.handoff[v.id]?.status} />
          </button>
        ))}

      </div>

      <footer><span className="avatar">PL</span><div><b>Planner</b><small>Site Visit Copilot</small></div></footer>
    </aside>
  )
}
