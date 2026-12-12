import { useState } from 'react'
import { useApp } from './store'
import { beforeYouLeave, SEV_LABEL, STATUS, REQUIRED_SLOTS } from './engine'
import { StatusPill, Thumb } from './ui'
import { SLOT_LABELS } from './data/photos'
import { Gauge, answeredPct } from './Analytics'

const SEGMENTS = [
  { name: 'PV: Roof planning', keys: ['cover', 'nocover', 'pitch', 'tile', 'tilephoto'] },
  { name: 'PV: Building and scaffolding', keys: ['heritage', 'ownership', 'scaffold', 'scaffoldphoto'] },
  { name: 'PV: Meter cabinet', keys: ['cabphoto', 'replace', 'cabnum'] },
  { name: 'PV system: meter data', keys: ['meternum', 'm180', 'm280', 'meters', 'merge', 'change', 'servicebox', 'm14a', 'control', 'pv', 'dob', 'poa'] },
]

function PhotoBoard() {
  const { visit, photos, dispatch } = useApp()
  const [over, setOver] = useState(null)
  const move = (id, slot) => dispatch({ type: 'move', visitId: visit.id, photoId: id, slot })
  const drop = (slot) => (e) => { e.preventDefault(); const id = e.dataTransfer.getData('text/plain'); if (id) move(id, slot); setOver(null) }
  const zone = (key, label, req) => {
    const ps = photos.filter((p) => p.slot === key)
    return (
      <div key={key} className={`zone ${over === key ? 'over' : ''}`} onDragOver={(e) => { e.preventDefault(); setOver(key) }} onDragLeave={() => setOver(null)} onDrop={drop(key)}>
        <h4>{label} <span className="count">{ps.length}</span></h4>
        <div className="thumbs">
          {ps.map((p) => (
            <div key={p.id} draggable onDragStart={(e) => e.dataTransfer.setData('text/plain', p.id)}>
              <Thumb id={p.id} size="sm" badge={p.visit === 'unknown' ? '?' : null} />
            </div>
          ))}
          {ps.length === 0 && <div className="ph-empty">{req ? 'Drop a photo here' : 'Empty'}</div>}
        </div>
      </div>
    )
  }
  return (
    <div className="board">
      {REQUIRED_SLOTS.map((s) => zone(s.key, s.label, true))}
      {zone('tray', 'Needs assignment', false)}
      {zone('pool', 'Unmatched photos from the set', false)}
      {zone('other', 'Out of scope (heat pump, general)', false)}
    </div>
  )
}

export default function Consultant({ onOpen, part }) {
  const show = (p) => !part || part === p
  const { visit, fields, flags, ready, state, dispatch } = useApp()
  const todo = beforeYouLeave(fields, flags)
  const mine = state.questions.filter((q) => q.visitId === visit.id)
  const [answers, setAnswers] = useState({})
  const [confirm, setConfirm] = useState(false)
  const blockers = ready.blockers.length

  const answer = (q) => {
    const text = answers[q.id]
    if (!text) return
    const f = fields.find((x) => x.k === q.fieldKey)
    dispatch({ type: 'answer', id: q.id, answer: { text, at: new Date().toLocaleString() } })
    dispatch({
      type: 'mod', visitId: visit.id, key: q.fieldKey,
      patch: { value: text, status: 'filled', source: 'Consultant answered a planner question', reasons: [...(f ? f.reasons : []), 'Consultant answered the planner question'] },
      addEv: [{ kind: 'answer', text, at: new Date().toLocaleTimeString().slice(0, 5) }],
      history: { at: new Date().toLocaleString(), by: 'consultant', old: f && f.value, new: text, reason: 'Answer to planner question' },
      conflictResolved: true, clearFlags: true,
      toast: 'Answer saved. Re-ran: cross_check, checklist_fill, handoff.',
    })
  }

  const pct = answeredPct(fields)
  const urgent = todo.filter((t) => t.sev === 'blocker' || t.sev === 'high').length
  return (
    <div className="c-wrap">
{show('today') && (
      <section className="c-head">
        <div>
          <p className="eyebrow">Consultant · Visit {visit.n}</p>
          <h1>Finish the file<br />before you leave</h1>
          <p className="muted">Fix the red items on site. The planner will only have to call you for what is left.</p>
        </div>
        <div className="c-stats">
          <div className="cs"><b>{todo.filter((t) => t.sev !== 'info').length}</b><span>things to do</span><em>{urgent} urgent</em></div>
          <div className="cs"><b>{mine.filter((q) => q.status === 'open').length}</b><span>planner questions</span><em>waiting for you</em></div>
          <div className="cs g"><Gauge pct={pct} color="#1d6ff2" /><b>{pct}%</b><span>checklist filled</span></div>
        </div>
      </section>
)}
    <div className={`consultant ${part ? 'solo' : ''}`}>
      <div className="c-left">
{show('today') && (
        <section className="card byl">
          <h2 className="sec-title">Before you leave <span className="count">{todo.filter((t) => t.sev !== 'info').length}</span></h2>
          <p className="muted">Gaps the planner cannot fix without calling you. Clear the red ones first.</p>
          <ul className="todo">
            {todo.map((t) => (
              <li key={t.key} className={t.sev}>
                <button onClick={() => onOpen(t.key)}>
                  <span className={`sev ${t.sev}`}>{SEV_LABEL[t.sev]}</span>
                  <b>{t.text}</b>
                  <small>{t.action}</small>
                </button>
              </li>
            ))}
            {todo.length === 0 && <li className="muted">Nothing left to do.</li>}
          </ul>
          {!confirm ? (
            <button className="btn primary wide" onClick={() => (blockers ? setConfirm(true) : dispatch({ type: 'handoff', visitId: visit.id, status: 'submitted', toast: 'Submitted to the planner' }))}>Submit to planner</button>
          ) : (
            <div className="warn-box">
              <p><b>{blockers} blocker{blockers > 1 ? 's' : ''} remain.</b> The planner will see this visit as blocked.</p>
              <div className="row">
                <button className="btn" onClick={() => setConfirm(false)}>Go back</button>
                <button className="btn primary" onClick={() => { setConfirm(false); dispatch({ type: 'handoff', visitId: visit.id, status: 'submitted', toast: 'Submitted with blockers' }) }}>Submit anyway</button>
              </div>
            </div>
          )}
        </section>
)}

{show('questions') && (
        <section className="card">
          <h2 className="sec-title">Planner questions <span className="count">{mine.filter((q) => q.status === 'open').length}</span></h2>
          {mine.length === 0 && <p className="muted">No questions yet. They land here when the planner asks.</p>}
          {mine.map((q) => (
            <div key={q.id} className={`inbox ${q.status}`}>
              <p className="muted small">{q.askedAt} · {q.fieldLabel}</p>
              <p>{q.asked}</p>
              {q.status === 'open' ? (
                <div className="row">
                  <input placeholder="Type your answer" value={answers[q.id] || ''} onChange={(e) => setAnswers({ ...answers, [q.id]: e.target.value })} aria-label="Answer" />
                  <button className="btn primary" disabled={!answers[q.id]} onClick={() => answer(q)}>Answer</button>
                </div>
              ) : <p className="ans">Answered: “{q.answer.text}”</p>}
            </div>
          ))}
        </section>
)}
      </div>

{show('checklist') && (
      <div className="c-mid card">
        <h2 className="sec-title">Filled checklist <span className="muted">Tap a value for its evidence</span></h2>
        {SEGMENTS.map((seg) => (
          <div key={seg.name} className="seg">
            <h3>{seg.name}</h3>
            {seg.keys.map((k) => fields.find((f) => f.k === k)).filter(Boolean).map((f) => (
              <button key={f.k} className="ck-row" onClick={() => onOpen(f.k)}>
                <span className="ck-l">{f.label}{f.changed && <em className="upd">Updated</em>}</span>
                <span className="ck-v">{f.value ? (f.mask ? <span className="masked">{f.value}</span> : f.value) : <span className="muted">Empty</span>}</span>
                <StatusPill status={f.status} />
              </button>
            ))}
            <div className="ck-row sig"><span className="ck-l">Consultant's signature</span><span className="ck-v muted">Left empty. You sign.</span><span className="pill na">✎ Sign</span></div>
          </div>
        ))}
      </div>
)}

{show('photos') && (
      <div className="c-right card">
        <h2 className="sec-title">Photo board <span className="muted">Drag photos between slots</span></h2>
        <PhotoBoard />
      </div>
)}
    </div>
    </div>
  )
}
