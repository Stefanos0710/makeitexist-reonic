import { Icon } from './icons'
import { useState } from 'react'
import { useApp, useSegment, who } from './store'
import { READY_LABEL, STATUS, mmss, REQUIRED_SLOTS, exportChecklist } from './engine'
import { StatusPill, ConfBadge, FlagChip, Thumb, FieldPic } from './ui'
import House3D from './House3D'
import { FactCard } from './FactCard'
import { trustOf } from './trust'
import { SUMMARY } from './data/summary'

const GROUPS = [
  { key: 'roof', title: 'Roof', icon: '⌂' },
  { key: 'building', title: 'Building and scaffolding', icon: '▥' },
  { key: 'cabinet', title: 'Meter cabinet', icon: '▣' },
  { key: 'meter', title: 'Meters and connection', icon: '◉' },
  { key: 'pv', title: 'PV, grid and paperwork', icon: '☼' },
]
const HEAD = { draft: 'Draft', submitted: 'Submitted', in_planner_review: 'In review', needs_info: 'Needs info', accepted: 'Accepted' }

function download(name, text, type = 'application/json') {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([text], { type }))
  a.download = name
  a.click()
}

export function evidenceReport(visit, fields, flags, ready) {
  const rows = fields.map((f) => `<tr><td>${f.label}</td><td>${f.mask ? '[masked]' : f.value || 'Not provided'}</td><td>${STATUS[f.status].label}</td><td>${f.source}</td><td>${f.ev.length}</td></tr>`).join('')
  const fl = flags.map((x) => `<li><b>${x.sev}</b> ${x.msg} <i>${x.action}</i></li>`).join('')
  return `<!doctype html><meta charset="utf-8"><title>Evidence report, ${visit.title}</title><style>body{font:14px system-ui;max-width:880px;margin:32px auto;color:#1b2420}table{border-collapse:collapse;width:100%}td,th{border-bottom:1px solid #ddd;padding:6px;text-align:left}</style><h1>${visit.site}</h1><p>${visit.title}, ${visit.date}. Readiness: <b>${READY_LABEL[ready.state]}</b>. ${ready.reasons.join(' ')}</p><h2>Fields</h2><table><tr><th>Field</th><th>Answer</th><th>Status</th><th>Source</th><th>Evidence</th></tr>${rows}</table><h2>Flags</h2><ul>${fl}</ul><p>Signatures are left empty. Dates of birth and meter numbers are masked.</p>`
}

function Fact({ f, onOpen, seen }) {
  const { state } = useApp()
  const isNew = f.changed
  return (
    <button className={`fact ${STATUS[f.status].cls} ${isNew ? 'updated' : ''}`} onClick={() => onOpen(f.k)} aria-label={`${f.label}, ${STATUS[f.status].label}. Open evidence`}>
      <span className="f-ico" aria-hidden><Icon n={STATUS[f.status].icon} /></span>
      <span className="f-main">
        <span className="f-label">{f.label}{isNew && <em className="upd">Updated</em>}{f.history.some((h) => h.by === 'planner') && <em className="ovr">Override</em>}</span>
        <span className="f-val">{f.value ? (f.mask ? <span className="masked">{f.value}</span> : f.value) : <span className="muted">Not provided</span>}</span>
        <span className="f-src">{f.source}</span>
      </span>
      <span className="f-side"><StatusPill status={f.status} /><ConfBadge field={f} /></span>
    </button>
  )
}

const ESSENTIAL = {
  Roof: ['tile', 'pitch', 'cover', 'nocover', 'scaffold'],
  Electrical: ['replace', 'cabnum', 'meters', 'meternum', 'm14a', 'control'],
}

function Row({ f, onOpen }) {
  return (
    <button className={`row-s ${STATUS[f.status].cls}`} onClick={() => onOpen(f.k)} aria-label={`${f.label}: ${f.value || 'Not provided'}. Open evidence`}>
      <span className="dot" title={STATUS[f.status].label} aria-hidden><Icon n={STATUS[f.status].icon} /></span>
      <span className="rl">{f.label}{f.changed && <em className="upd">Updated</em>}</span>
      <span className="rv">{f.value ? (f.mask ? <span className="masked">{f.value}</span> : f.value) : <span className="muted">Not provided</span>}</span>
      <span className="rs">{STATUS[f.status].label}</span>
    </button>
  )
}

export default function Planner({ onOpen, onAsk, onTranscript }) {
  const { visit, fields, flags, ready, photos, state, dispatch, run, photoRuns } = useApp()
  const find = useSegment()
  const [note, setNote] = useState('')
  const [more, setMore] = useState(false)
  const hs = state.handoff[visit.id]
  const asked = (k) => state.questions.find((q) => q.visitId === visit.id && q.fieldKey === k)
  const risks = flags.filter((f) => ['POSSIBLE_ASBESTOS', 'OUTDATED_CABINET', 'EXTRA_METER', 'WRONG_BUILDING'].includes(f.code))
  const notes = state.plannerNotes.filter((n) => n.visitId === visit.id)
  const setStatus = (status, toast) => dispatch({ type: 'handoff', visitId: visit.id, status, toast })
  const done = (f) => state.confirmed?.[`${visit.id}:${f.k}`]

  const rows = fields.filter((f) => f.status !== 'not_applicable').map((f) => ({ f, t: trustOf(f, run) }))
  const check = rows.filter(({ f, t }) => t.level === 'check' && !done(f)).sort((a, b) => (b.f.blocking - a.f.blocking) || ({ conflict: 0, deferred: 1, needs_check: 2 }[a.f.status] ?? 3) - ({ conflict: 0, deferred: 1, needs_check: 2 }[b.f.status] ?? 3))
  const missing = rows.filter(({ t }) => t.level === 'none')
  const good = rows.filter(({ f, t }) => t.level === 'good' || (t.level === 'check' && done(f)))
  const retakes = (photoRuns[visit.id]?.photos || []).filter((p) => !p.usable)
  const askPhoto = (p) => onAsk({ k: `photo-${p.id}`, label: `Photo ${p.id}`, status: 'missing', flags: [{ action: `Please retake this photo (${p.issues.filter((i) => i !== 'none').join(', ') || 'not usable'}).` }] })
  const nb = ready.blockers.length
  const next = ready.state === 'blocked' ? `${nb} required answer${nb === 1 ? '' : 's'} still open` : check.length ? `${check.length} answer${check.length === 1 ? '' : 's'} to check` : 'Everything is checked'

  return (
    <div className="planner simple split">
      <div className="split-l">
        <House3D onOpen={onOpen} />
      </div>
      <div className="split-r">
        <section className="p-head">
          <div>
            <p className="eyebrow">Visit · {visit.date}</p>
            <h1>{visit.site}</h1>
          </div>
          <span className={`hs hs-${hs.status}`}>{HEAD[hs.status]}</span>
        </section>

        <section className={`banner ${ready.state}`}>
          <div className="b-ico" aria-hidden><Icon n={ready.state === 'blocked' ? 'stop' : ready.state === 'ready' ? 'checkCircle' : 'alert'} size={26} /></div>
          <div className="b-body">
            <h2>{ready.state === 'blocked' ? 'Not ready to design yet' : ready.state === 'ready' ? 'Ready to design' : 'Ready, with risks'}</h2>
            <p>{ready.state === 'blocked' ? `Missing: ${ready.blockers.map((b) => b.label.toLowerCase()).join(', ')}.` : ready.reasons.join(' ')}</p>
          </div>
        </section>

        <section className="steps3" aria-label="Progress">
          <div className={check.length ? 'on' : ''}><b>{check.length}</b><span><Icon n="eye" />to check</span></div>
          <div className={missing.length ? 'on' : ''}><b>{missing.length + retakes.length}</b><span><Icon n="question" />missing</span></div>
          <div><b>{good.length}</b><span><Icon n="checkCircle" />checked or reliable</span></div>
        </section>

        <section className="card">
          <h2 className="sec-title"><Icon n="eye" />1 · Please check <span className="count">{check.length}</span><span className="muted">Where a second look helps</span></h2>
          {check.length === 0 && <p className="muted">Nothing needs a second look.</p>}
          <div className="fcs">{(more ? check : check.slice(0, 4)).map(({ f }) => <FactCard key={f.k} f={f} onOpen={onOpen} onAsk={onAsk} asked={asked(f.k)} />)}</div>
          {check.length > 4 && <button className="link more" onClick={() => setMore(!more)}>{more ? 'Show fewer' : `Show ${check.length - 4} more`}</button>}
        </section>

        <section className="card">
          <h2 className="sec-title"><Icon n="question" />2 · Missing <span className="count">{missing.length + retakes.length}</span><span className="muted">Ask the consultant</span></h2>
          {missing.length + retakes.length === 0 && <p className="muted">Nothing missing.</p>}
          <div className="miss">
            {missing.map(({ f }) => {
              const q = asked(f.k)
              return (
                <div key={f.k} className="miss-row">
                  <div><b>{f.label}</b>{f.blocking && <em className="req">Needed to design</em>}<p className="muted small">{(f.flags[0] && f.flags[0].action) || 'Nobody mentioned it.'}</p><FieldPic pic={f.pic} /></div>
                  {q ? <span className={`q-state ${q.status}`}>{q.status === 'open' ? 'Asked' : 'Answered'}</span> : <button className="btn sm" onClick={() => onAsk(f)}><Icon n="chat" />Ask consultant</button>}
                </div>
              )
            })}
            {retakes.map((p) => {
              const q = asked(`photo-${p.id}`)
              return (
                <div key={p.id} className="miss-row">
                  <div className="miss-ph"><img src={`${import.meta.env.BASE_URL}photos/${p.id}.jpg`} alt="" onClick={() => window.__openPhoto && window.__openPhoto(p.id)} /><div><b>Photo needs a retake</b><p className="muted small">{p.title}: {p.issues.filter((i) => i !== 'none').join(', ') || 'not usable'}.</p></div></div>
                  {q ? <span className={`q-state ${q.status}`}>{q.status === 'open' ? 'Asked' : 'Answered'}</span> : <button className="btn sm" onClick={() => askPhoto(p)}><Icon n="camera" />Ask for retake</button>}
                </div>
              )
            })}
          </div>
        </section>

        <section className="card how">
          <h2 className="sec-title"><Icon n="steps" />How the assistant worked on this visit <button className="link small" onClick={() => window.__goLog && window.__goLog()}><Icon n="list" />Open the full log</button></h2>
          {run && run.trace ? (
            <ol className="how-steps">
              {run.steps.filter((s) => ['ingest', 'transcript_extract', 'cross_check', 'checklist_fill', 'judge'].includes(s.name)).map((s) => (
                <li key={s.name}><b>{{ ingest: 'Read', transcript_extract: 'Listened', cross_check: 'Compared', checklist_fill: 'Filled', judge: 'Double-checked' }[s.name]}</b><span>{{ ingest: 'the conversation and photo list', transcript_extract: `to find ${run.rawFacts.length} statements`, cross_check: 'what was said and settled conflicts', checklist_fill: 'only boxes that have a quote', judge: 'that each quote supports its answer' }[s.name]}</span></li>
              ))}
              <li className="you"><b>You</b><span>{Object.keys(state.confirmed || {}).filter((k) => k.startsWith(visit.id + ':')).length} answers confirmed or changed</span></li>
            </ol>
          ) : <p className="muted">No recorded run for this visit.</p>}
        </section>

        <section className="card sum">
          <h2 className="sec-title"><Icon n="chat" />What was said <span className="muted">Short summary</span></h2>
          <p className="sum-head">{SUMMARY[visit.id].headline}</p>
          <ul className="sum-list">
            {SUMMARY[visit.id].points.slice(0, 3).map(([text, t]) => (
              <li key={t}>{text} <button className="link ts" onClick={() => onTranscript(t)}>{mmss(t)}</button></li>
            ))}
          </ul>
          <button className="link small" onClick={() => onTranscript(0)}><Icon n="chat" />Read the full conversation</button>
        </section>

        {risks.length > 0 && (
          <section className="card">
            <h2 className="sec-title"><Icon n="alert" />3 · Watch out for</h2>
            <div className="risks">
              {risks.map((r, i) => (
                <div key={i} className="risk">
                  {r.photo ? <Thumb id={r.photo} size="sm" /> : <div className="risk-ico" aria-hidden><Icon n="alert" size={18} /></div>}
                  <p>{r.msg}</p>
                </div>
              ))}
            </div>
          </section>
        )}

        <details className="card fold">
          <summary><Icon n="checkCircle" />Reliable answers <span className="muted">({good.length})</span></summary>
          {good.map(({ f, t }) => (
            <button key={f.k} className="row-s" onClick={() => onOpen(f.k)}>
              <span className="dot ok" aria-hidden><Icon n="check" /></span>
              <span className="rl">{f.label}</span>
              <span className="rv">{f.value ? (f.mask ? <span className="masked">{f.value}</span> : f.value) : '–'}</span>
              <span className="rs">{done(f) ? 'Assistant + you' : 'Assistant, with proof'}</span>
            </button>
          ))}
        </details>

        <details className="card fold">
          <summary><Icon n="camera" />Photos and consultant notes</summary>
          <div className="strip">
            {REQUIRED_SLOTS.map((s) => {
              const ps = photos.filter((p) => p.slot === s.key)
              return (
                <div key={s.key} className="slot">
                  <h4>{s.label}</h4>
                  <div className="thumbs">
                    {ps.map((p) => <Thumb key={p.id} id={p.id} size="sm" />)}
                    {ps.length === 0 && <div className="ph-empty">Not provided</div>}
                  </div>
                </div>
              )
            })}
          </div>
          <p className="notes">{visit.notes}</p>
          {notes.map((n, i) => <p key={i} className="pnote"><span>{n.at}</span>{n.text}</p>)}
          <div className="row">
            <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Add a note for yourself" aria-label="Planner note" />
            <button className="btn" disabled={!note} onClick={() => { dispatch({ type: 'note', note: { visitId: visit.id, at: new Date().toLocaleString(), text: note } }); setNote('') }}><Icon n="plus" />Add</button>
          </div>
        </details>

        <section className="actions">
          <span className="next">{next}</span>
          <button className="btn primary" onClick={() => setStatus('accepted', 'Handoff accepted')}><Icon n="check" />Accept handoff</button>
          <button className="btn" onClick={() => setStatus('needs_info', 'Marked as needs info')}><Icon n="question" />Need more info</button>
          <details className="more"><summary className="btn ghost"><Icon n="menu" />More</summary><div className="more-menu">
            <button className="btn ghost sm" onClick={() => { const w = window.open('', '_blank'); w.document.write(evidenceReport(visit, fields, flags, ready)); w.document.close() }}><Icon n="file" />Evidence report</button>
            <button className="btn ghost sm" onClick={() => download(`${visit.id}-checklist.json`, JSON.stringify(exportChecklist(visit, fields), null, 2))}><Icon n="upload" />Export JSON</button>
          </div></details>
        </section>
      </div>
    </div>
  )
}
