import { Icon } from './icons'
import { useState } from 'react'
import { useApp } from './store'
import { FieldPic } from './ui'
import { trustOf } from './trust'
import { AGENT_KEY } from '../server/agentmap.mjs'

/** One fact the planner may need to look at: the answer, how far to trust it, and three clear actions. */
export function FactCard({ f, onOpen, onAsk, asked }) {
  const { run, visit, state, dispatch, sendVerdict } = useApp()
  const t = trustOf(f, run)
  const done = state.confirmed?.[`${visit.id}:${f.k}`]
  const [edit, setEdit] = useState(null)
  const [busy, setBusy] = useState(false)
  const agentField = AGENT_KEY[f.k]
  const hasAgent = t.a && t.a.status === 'filled' && t.a.value

  const confirm = async () => {
    setBusy(true)
    try {
      if (hasAgent) await sendVerdict({ visitId: visit.id, agentField, agentValue: String(t.a.value), agentConfidence: t.a.confidence ?? null, verdict: 'accepted', by: 'planner' })
      dispatch({ type: 'confirm', visitId: visit.id, key: f.k })
      if (!hasAgent) dispatch({ type: 'toast', text: 'Marked as checked' })
    } finally { setBusy(false) }
  }
  const change = async () => {
    setBusy(true)
    try {
      if (hasAgent) await sendVerdict({ visitId: visit.id, agentField, agentValue: String(t.a.value), agentConfidence: t.a.confidence ?? null, verdict: 'corrected', humanValue: edit, by: 'planner' })
      dispatch({ type: 'mod', visitId: visit.id, key: f.k, patch: { value: edit, status: 'filled' }, addEv: [{ kind: 'answer', text: 'Planner: changed after checking', at: new Date().toLocaleTimeString().slice(0, 5) }], history: { at: new Date().toLocaleString(), by: 'planner', old: f.value, new: edit, reason: 'Planner changed after checking' }, conflictResolved: true, clearFlags: false, toast: 'Changed and saved' })
      dispatch({ type: 'confirm', visitId: visit.id, key: f.k })
      setEdit(null)
    } finally { setBusy(false) }
  }

  return (
    <article className={`fc ${t.level} ${done ? 'done' : ''}`}>
      <div className="fc-top">
        <span className="fc-label">{f.label}</span>
        <span className={`trust ${t.level}`}><Icon n={done ? 'check' : t.level === 'good' ? 'checkCircle' : t.level === 'none' ? 'question' : 'eye'} />{done ? 'You checked' : t.label}</span>
      </div>
      <button className="fc-val" onClick={() => onOpen(f.k)} title="See the proof">{f.value ? (f.mask ? <span className="masked">{f.value}</span> : f.value) : <span className="muted">Not provided</span>}</button>
      <p className="fc-why">{t.why.slice(0, 2).join(' ')}</p>
      <FieldPic pic={f.pic} />
      {edit !== null ? (
        <div className="fc-edit">
          <input autoFocus value={edit} onChange={(e) => setEdit(e.target.value)} placeholder="What is the right answer?" aria-label="Right answer" />
          <button className="btn primary sm" disabled={!edit || busy} onClick={change}><Icon n="check" />Save</button>
          <button className="btn ghost sm" onClick={() => setEdit(null)}><Icon n="close" />Cancel</button>
        </div>
      ) : (
        <div className="fc-actions">
          {f.status !== 'missing' && !done && <button className="btn primary sm" disabled={busy} onClick={confirm}><Icon n="check" />Looks right</button>}
          {f.status !== 'missing' && <button className="btn sm" onClick={() => setEdit(f.value || '')}><Icon n="edit" />Change</button>}
          {asked ? <span className={`q-state ${asked.status}`}>{asked.status === 'open' ? 'Asked consultant' : 'Consultant answered'}</span> : <button className="btn ghost sm" onClick={() => onAsk(f)}><Icon n="chat" />Ask consultant</button>}
          <button className="link small" onClick={() => onOpen(f.k)}><Icon n="search" />See proof</button>
        </div>
      )}
    </article>
  )
}
