import { Icon } from './icons'
import { trustOf } from './trust'
import { useState } from 'react'
import { useApp } from './store'
import { confidence } from './engine'
import { StatusPill, ConfBadge, EvidenceItem, FlagChip, Thumb, FieldPic } from './ui'

export function draftQuestion(f) {
  const act = f.flags && f.flags[0] && f.flags[0].action
  if (f.status === 'conflict') return `Two sources disagree on "${f.label}". Which one is right? ${f.conflict ? f.conflict.hint : ''}`.trim()
  if (f.status === 'missing') return `We are missing "${f.label}". ${act || 'Please send it or a photo.'}`
  if (f.status === 'deferred') return `"${f.label}" was left to later. Can you give us your best view now?`
  return act ? `${act} (${f.label})` : `Please confirm "${f.label}".`
}

export function AskModal({ field, onClose }) {
  const { state, dispatch, visit } = useApp()
  const [text, setText] = useState(draftQuestion(field))
  return (
    <div className="lightbox" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <h3>Ask the consultant</h3>
        <p className="muted">About <b>{field.label}</b>. The consultant can answer with text or a photo, whenever they have time.</p>
        <textarea value={text} onChange={(e) => setText(e.target.value)} rows={4} aria-label="Question" />
        <div className="row end">
          <button className="btn ghost" onClick={onClose}><Icon n="close" />Cancel</button>
          <button className="btn primary" onClick={() => {
            dispatch({ type: 'ask', q: { id: 'q' + Date.now(), visitId: visit.id, fieldKey: field.k, fieldLabel: field.label, asked: text, status: 'open', askedAt: new Date().toLocaleString() } })
            onClose()
          }}><Icon n="send" />Send question</button>
        </div>
      </div>
    </div>
  )
}

const LIVE_KEY = { tile: 'tile', pitch: 'pitch_deg', replace: 'cabinet_replacement', cabnum: 'cabinet_number', meternum: 'meter_number', m180: 'reading_1_8_0', meters: 'active_meters', merge: 'meters_merge', m14a: 'module_14a', control: 'control_box', pv: 'existing_pv', heritage: 'heritage_listed', ownership: 'ownership', scaffold: 'scaffolding_possible', poa: 'power_of_attorney' }

export function Drawer({ fieldKey, onClose, onAsk, onStep }) {
  const { fields, visit, state, dispatch, run } = useApp()
  const f = fields.find((x) => x.k === fieldKey)
  const [other, setOther] = useState('')
  const [edit, setEdit] = useState(null)
  if (!f) return null
  const c = confidence(f)
  const isPlanner = state.role === 'planner'
  const override = (value, reason, patchExtra = {}) =>
    dispatch({
      type: 'mod', visitId: visit.id, key: f.k,
      patch: { value, status: 'filled', ...patchExtra },
      addEv: [{ kind: 'answer', text: `${isPlanner ? 'Planner' : 'Consultant'}: ${reason}`, at: new Date().toLocaleTimeString().slice(0, 5) }],
      history: { at: new Date().toLocaleString(), by: isPlanner ? 'planner' : 'consultant', old: f.value, new: value, reason },
      conflictResolved: true, clearFlags: false,
      toast: isPlanner ? 'Override saved and logged' : 'Correction saved. Only the affected steps were re-run.',
    })
  return (
    <aside className="drawer" role="dialog" aria-label={`Evidence for ${f.label}`}>
      <header>
        <button className="icon-btn" onClick={onClose} aria-label="Close"><Icon n="close" /></button>
        <div>
          <p className="eyebrow">Evidence</p>
          <h3>{f.label}</h3>
        </div>
      </header>
      <div className="d-body">
        <div className="d-answer">
          <StatusPill status={f.status} />
          <div className="big">{f.value ? (f.mask ? <span className="masked">{f.value}</span> : f.value) : <span className="muted">Not provided</span>}</div>
          <p className="muted">{f.source}</p>
          {f.note && <p className="note-line">Note: {f.note}</p>}
          <FieldPic pic={f.pic} proof />
        </div>

        {f.conflict && (
          <section className="d-sec">
            <h4><Icon n="swap" />The sources disagree</h4>
            <div className="sbs">
              {[['A', f.conflict.valueA, f.conflict.sideA], ['B', f.conflict.valueB, f.conflict.sideB]].map(([k, val, side]) => (
                <div key={k} className="side">
                  <p className="side-val">{val}</p>
                  {side.map((e, i) => <EvidenceItem key={i} ev={e} />)}
                  <button className="btn" onClick={() => override(val, `Chose "${val}" over the other side`)}><Icon n="check" />Use this</button>
                </div>
              ))}
            </div>
            <p className="hint">{f.conflict.hint}</p>
            <div className="row">
              <input value={other} onChange={(e) => setOther(e.target.value)} placeholder="Enter another value" aria-label="Other value" />
              <button className="btn" disabled={!other} onClick={() => { override(other, `Entered "${other}"`); setOther('') }}><Icon n="check" />Use other</button>
            </div>
          </section>
        )}

        {(() => { const t = trustOf(f, run); return <div className={`d-trust ${t.level}`}><b>{t.label}</b><span>{t.why.slice(0, 2).join(' ')}</span></div> })()}

        <details className="d-sec d-more"><summary><Icon n="steps" />How we got this answer</summary>
        <section className="d-sec">
          <h4><Icon n="bulb" />Why this answer</h4>
          <ul className="bullets">{f.reasons.map((r, i) => <li key={i}>{r}</li>)}</ul>
        </section>

        <section className="d-sec">
          <h4><Icon n="shield" />Confidence <ConfBadge field={f} /></h4>
          <ul className="bullets">{c.reasons.length ? c.reasons.map((r, i) => <li key={i}>{r}</li>) : <li>No evidence to rate.</li>}</ul>
          <p className="muted small">Worked out from the evidence, not guessed.</p>
        </section>
        </details>

        {f.flags.length > 0 && (
          <section className="d-sec">
            <h4><Icon n="alert" />Flags</h4>
            {f.flags.map((fl, i) => (
              <div key={i} className="flag-row">
                <FlagChip flag={fl} />
                <p>{fl.msg}</p>
                <p className="muted small">Suggested: {fl.action}</p>
                {fl.photo && <Thumb id={fl.photo} size="sm" />}
              </div>
            ))}
          </section>
        )}

        <section className="d-sec">
          <h4><Icon n="search" />Evidence <span className="count">{f.ev.length}</span></h4>
          {f.ev.length === 0 && <p className="muted">Nothing to cite. That is why this is not filled.</p>}
          {f.ev.map((e, i) => <EvidenceItem key={i} ev={e} />)}
        </section>

        <section className="d-sec">
          <h4><Icon n="clock" />History</h4>
          {(f.history || []).length === 0 && <p className="muted">No changes yet.</p>}
          <ul className="hist">
            {(f.history || []).map((h, i) => (
              <li key={i}><b>{h.by === 'ai' ? 'Copilot' : h.by === 'planner' ? 'Planner' : 'Consultant'}</b> changed {String(h.old ?? 'empty')} → <b>{String(h.new)}</b>{h.reason && <span className="muted"> · {h.reason}</span>}</li>
            ))}
          </ul>
        </section>
      </div>
      <footer>
        {edit !== null ? (
          <>
            <input autoFocus value={edit} onChange={(e) => setEdit(e.target.value)} placeholder={isPlanner ? 'New value (logged as override)' : 'Corrected value'} aria-label="New value" />
            <button className="btn primary" disabled={!edit} onClick={() => { override(edit, isPlanner ? 'Planner override' : 'Consultant correction'); setEdit(null) }}><Icon n="check" />Save</button>
            <button className="btn ghost" onClick={() => setEdit(null)}><Icon n="close" />Cancel</button>
          </>
        ) : isPlanner ? (
          <>
            <button className="btn primary" onClick={() => onAsk(f)}><Icon n="chat" />Ask consultant</button>
            <button className="btn" onClick={() => setEdit('')}><Icon n="edit" />Override value</button>
          </>
        ) : (
          <button className="btn primary" onClick={() => setEdit(f.value || '')}><Icon n="edit" />Correct this field</button>
        )}
      </footer>
    </aside>
  )
}
