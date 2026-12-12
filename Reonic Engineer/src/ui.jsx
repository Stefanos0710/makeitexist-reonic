import { Icon } from './icons'
import { useState } from 'react'
import { STATUS, confidence, mmss, SEV_LABEL, FLAG_LABEL } from './engine'
import { photoById } from './data/photos'
import { useApp, useSegment, who } from './store'

export const StatusPill = ({ status }) => {
  const s = STATUS[status]
  return <span className={`pill ${s.cls}`}><Icon n={s.icon} />{s.label}</span>
}

export const ConfBadge = ({ field }) => {
  const c = confidence(field)
  if (c.level === 'none') return null
  return <span className={`conf ${c.level}`} title={c.reasons.join('. ')}><i />{c.label} confidence</span>
}

export const FlagChip = ({ flag }) => (
  <span className={`flag ${flag.sev}`}><b><Icon n={flag.sev === 'info' ? 'info' : 'alert'} />{SEV_LABEL[flag.sev]}</b>{FLAG_LABEL[flag.code] || flag.code}</span>
)

export function Thumb({ id, size = 'md', onClick, badge }) {
  const p = photoById[id]
  if (!p) return null
  return (
    <button className={`thumb ${size}`} onClick={onClick || (() => window.__openPhoto && window.__openPhoto(id))} title={p.title}>
      <img src={p.src} alt={p.title} loading="lazy" />
      {p.issues.length > 0 && <span className="thumb-warn"><Icon n="alert" />{p.issues[0]}</span>}
      {badge && <span className="thumb-badge">{badge}</span>}
    </button>
  )
}

/** A photo shown with an answer; the caption says what it does and does not prove. */
export function FieldPic({ pic, proof }) {
  if (!pic || !photoById[pic.id] || (pic.proofOnly && !proof)) return null
  return <figure className="field-pic"><Thumb id={pic.id} /><figcaption>{pic.caption}</figcaption></figure>
}

export function Lightbox({ id, onClose }) {
  const p = photoById[id]
  if (!p) return null
  return (
    <div className="lightbox" onClick={onClose} role="dialog" aria-label={p.title}>
      <div className="lb-card" onClick={(e) => e.stopPropagation()}>
        <img src={p.src} alt={p.title} />
        <div className="lb-meta">
          <h4>{p.title}</h4>
          <p>{p.facts}</p>
          <p className="muted">{p.note || <>Draft label by the vision step. {p.visit === 'unknown' ? 'Visit not matched.' : `Matched to visit ${p.visit} by eye, unconfirmed.`}</>}</p>
          {p.issues.length > 0 && <p className="issue">Quality: {p.issues.join(', ')}</p>}
          <button className="btn" onClick={onClose}><Icon n="close" />Close</button>
        </div>
      </div>
    </div>
  )
}

/** One transcript quote with an inline "open in transcript" context view. */
export function Quote({ ev, onJump }) {
  const find = useSegment()
  const [open, setOpen] = useState(false)
  const r = find(ev.t)
  if (!r) return <div className="quote muted">Loading transcript…</div>
  const { seg, i, segs } = r
  const ctx = segs.slice(Math.max(0, i - 3), i + 4)
  return (
    <div className={`quote cert-${ev.cert}`}>
      <div className="q-head">
        <span className="q-who">{who(seg.speaker)}</span>
        <span className="q-time">{mmss(seg.timeSeconds)}</span>
        <span className={`q-cert ${ev.cert}`}>{{ stated: 'Stated', hedged: 'Hedged', hearsay: 'Hearsay', deferred: 'Deferred' }[ev.cert]}</span>
      </div>
      <p>“{seg.text}”</p>
      {ev.note && <p className="muted small">{ev.note}</p>}
      <button className="link" onClick={() => setOpen(!open)}><Icon n="chat" />{open ? 'Hide context' : 'Open in transcript'}</button>
      {open && (
        <ol className="ctx">
          {ctx.map((s) => (
            <li key={s.timeSeconds} className={s === seg ? 'hit' : ''}>
              <span>{mmss(s.timeSeconds)}</span><b>{who(s.speaker)}</b> {s.text}
            </li>
          ))}
        </ol>
      )}
    </div>
  )
}

export function EvidenceItem({ ev }) {
  if (ev.kind === 'transcript') return <Quote ev={ev} />
  if (ev.kind === 'answer')
    return (
      <div className="quote cert-stated">
        <div className="q-head"><span className="q-who">Consultant answer</span><span className="q-time">{ev.at}</span><span className="q-cert stated">After the visit</span></div>
        <p>“{ev.text}”</p>
      </div>
    )
  const p = photoById[ev.photoId]
  return (
    <div className="photo-ev">
      <Thumb id={ev.photoId} />
      <div>
        <b>{p && p.title}</b>
        <p>{ev.observation}</p>
        <p className={`small ${ev.issues.length ? 'issue' : 'muted'}`}>{ev.issues.length ? `Quality: ${ev.issues.join(', ')}` : 'Quality: no issues found'}</p>
      </div>
    </div>
  )
}

export function Toast() {
  const { state } = useApp()
  return state.toast ? <div className="toast" role="status">{state.toast}</div> : null
}
