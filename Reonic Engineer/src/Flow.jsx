// The consultant app's whole agent flow, drawn once and filled in with what happened on this visit.
import { useState } from 'react'

// id, title, x, y, width, kind
const NODES = [
  ['photos', 'Photos', 110, 10, 150, 'fixed'],
  ['conversation', 'Conversation', 342, 10, 150, 'fixed'],
  ['address', 'Address', 510, 10, 130, 'fixed'],
  ['photo_sorter', 'Photo sorter', 110, 106, 150, 'ai'],
  ['electrical', 'Electrical agent', 40, 206, 135, 'ai'],
  ['roof', 'Roof agent', 195, 206, 135, 'ai'],
  ['voice', 'Voice agent', 350, 206, 135, 'ai'],
  ['site_geo', 'Site agent', 505, 206, 135, 'ai'],
  ['crosscheck', 'Cross-check', 190, 310, 270, 'fixed'],
  ['confidence_gate', 'Confidence gate', 190, 410, 270, 'fixed'],
  ['review', 'Consultant review', 190, 510, 270, 'person'],
  ['followup', 'Follow-up (Lena)', 500, 510, 140, 'ai'],
  ['finish', 'Finish check, then export', 190, 610, 270, 'fixed'],
  ['judge', 'Judge agent', 190, 710, 270, 'ai'],
  ['engineer', 'Engineer evaluation', 190, 810, 270, 'person'],
]
const LINES = [
  'M185 66V106', 'M185 162V184H107V206', 'M185 184H262V206', 'M417 66V206', 'M575 66V206',
  'M107 262V286H572V262M262 262V286M417 262V286', 'M325 286V310', 'M325 366V410', 'M325 466V510', 'M460 538H500', 'M325 566V610', 'M325 666V710', 'M325 766V810',
]
const show = (v) => (v == null || v === '' ? '—' : Array.isArray(v) ? (v.length ? v.join(', ') : 'none') : typeof v === 'object' ? Object.values(v).flat().join(', ') : String(v))
const dur = (ms) => (ms >= 1000 ? `${(ms / 1000).toFixed(1)} s` : `${ms} ms`)
const time = (t) => new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`

function summarise(visit) {
  const run = visit.runs[visit.runs.length - 1]
  const step = (id) => run?.steps.find((s) => s.agent === id)
  const events = (kind) => visit.events.filter((e) => e.kind === kind)
  const sorted = visit.photos.filter((p) => p.category).length
  const reviews = events('review'), asked = events('followup_asked'), answered = events('followup_answers'), finish = events('finish')
  const replies = answered.reduce((n, e) => n + (e.answers?.length || 0), 0)
  const said = visit.transcript.length + visit.voice_notes.length
  const last = finish[finish.length - 1]

  const out = {
    photos: [plural(visit.photos.length, 'photo'), visit.photos.length > 0],
    conversation: [said ? `${visit.transcript.length} parts, ${plural(visit.voice_notes.length, 'note')}` : 'Nothing yet', said > 0],
    address: [visit.address ? 'Entered' : 'Not entered', Boolean(visit.address)],
    photo_sorter: [sorted ? plural(sorted, 'photo') + ' sorted' : 'Nothing to sort', sorted > 0],
    review: [reviews.length ? plural(reviews.length, 'decision') : 'Not started', reviews.length > 0],
    followup: [replies ? `${replies} answered` : asked.length ? `${asked[asked.length - 1].questions.length} open` : 'Not started', asked.length + answered.length > 0],
    finish: [last ? (last.ready ? 'Handed over' : `Blocked: ${last.reasons.length} open`) : 'Not tried', Boolean(last)],
  }
  const checks = Object.values(visit.judge?.results || {})
  out.judge = [checks.length ? `${checks.filter((c) => c.supports).length} of ${checks.length} supported` : 'Not run yet', checks.length > 0]
  const mine = visit.verdicts
  out.engineer = [mine.length ? `${mine.filter((v) => v.verdict === 'accepted').length} of ${mine.length} agreed` : 'Not started', mine.length > 0]
  for (const id of ['electrical', 'roof', 'voice', 'site_geo']) {
    const s = step(id), n = s?.output?.answers.length || 0, w = s?.output?.warnings.length || 0
    out[id] = n || w ? [`${plural(n, 'answer')} · ${dur(s.ms)}`, true] : ['No answers', false]
  }
  for (const id of ['crosscheck', 'confidence_gate']) {
    const s = step(id)
    out[id] = [s?.output?.summary || 'Not run', Boolean(s)]
  }
  return { out, run, step }
}

function Detail({ id, title, visit, run, step }) {
  const events = (...kinds) => visit.events.filter((e) => kinds.includes(e.kind))
  const s = step(id)
  let body
  if (id === 'photos') body = visit.photos.length
    ? <div className="cs-photos big">{visit.photos.map((p) => <a key={p.name} href={`/api/consult/photo?id=${visit.id}&file=${encodeURIComponent(p.name)}`} target="_blank" rel="noreferrer"><img src={`/api/consult/photo?id=${visit.id}&file=${encodeURIComponent(p.name)}`} alt={p.name} /><span>{(p.category || 'photo').replace(/_/g, ' ')}</span></a>)}</div>
    : <p className="muted">No photos yet.</p>
  else if (id === 'conversation') body = <>
    {visit.voice_notes.map((n, i) => <p key={i} className="cs-quote">{n}</p>)}
    {visit.transcript.map((t, i) => <p key={`t${i}`} className="small"><b>{t.speaker}</b> {t.text}</p>)}
    {!visit.voice_notes.length && !visit.transcript.length && <p className="muted">Nothing said yet.</p>}
  </>
  else if (id === 'address') body = <p>{visit.address || <span className="muted">No address entered.</span>}</p>
  else if (id === 'review') body = events('review').length
    ? events('review').map((e, i) => <p key={i}><span>{time(e.at)}</span>{e.text}</p>)
    : <p className="muted">The consultant has not confirmed or changed anything yet.</p>
  else if (id === 'followup') body = events('followup_asked', 'followup_answers').length
    ? events('followup_asked', 'followup_answers').map((e, i) => <div key={i}><p><span>{time(e.at)}</span><b>{e.text}</b></p>{(e.questions || e.answers || []).map((q, j) => <p key={j} className="cs-quote">{q}</p>)}</div>)
    : <p className="muted">Lena has not been opened on this visit.</p>
  else if (id === 'finish') body = events('finish', 'export').length
    ? events('finish', 'export').map((e, i) => <div key={i}><p><span>{time(e.at)}</span><b>{e.text}</b></p>{e.reasons?.length > 0 && <ul>{e.reasons.map((r) => <li key={r}>{r}</li>)}</ul>}</div>)
    : <p className="muted">The consultant has not tried to finish yet.</p>
  else if (id === 'judge') body = visit.judge
    ? Object.entries(visit.judge.results).map(([k, c]) => <p key={k}><span>{c.title}</span><b>{c.supports ? '✓ Supported' : '✕ Weak'}</b> <small>{c.reason}</small></p>)
    : <p className="muted">Not run yet. Start it under “Evaluate answers”.</p>
  else if (id === 'engineer') body = visit.verdicts.length
    ? visit.verdicts.map((v) => <p key={v.itemId}><span>{visit.items.find((i) => i.id === v.itemId)?.title}</span><b>{{ accepted: 'Correct', corrected: 'Wrong', rejected: 'Should be empty' }[v.verdict]}</b>{v.humanValue ? ` → ${v.humanValue}` : ''}</p>)
    : <p className="muted">You have not evaluated any answer yet.</p>
  else if (id === 'photo_sorter') body = <>
    {visit.photos.map((p) => <p key={p.name}><span>{p.name}</span>{(p.category || 'not sorted').replace(/_/g, ' ')}{p.quality_issues.length ? ` · ${p.quality_issues.join(', ')}` : ''}</p>)}
    {!visit.photos.length && <p className="muted">No photos to sort.</p>}
  </>
  else if (!s) body = <p className="muted">This step has not run.</p>
  else body = <>
    {Object.entries(s.input || {}).map(([k, v]) => <p key={k}><span>Went in: {k.replace(/_/g, ' ')}</span>{show(v)}</p>)}
    <h4>Came out</h4>
    {s.output?.summary && <p>{s.output.summary}</p>}
    {!s.output?.answers.length && !s.output?.warnings.length && !s.output?.summary && <p className="muted">Nothing.</p>}
    {s.output?.answers.map((a, i) => <p key={i}><span>{a.question}</span><b>{a.answer == null ? a.status.replace('_', ' ') : show(a.answer)}</b> <small>{Math.round(a.confidence * 100)}%{a.proof?.length ? ` · ${a.proof.join(', ')}` : ''}</small></p>)}
    {s.output?.warnings.map((w, i) => <p key={`w${i}`} className="cs-warn">⚠ {w.text}</p>)}
  </>
  return (
    <aside className="card flow-detail" aria-live="polite">
      <h3>{title}</h3>
      {s && run && <p className="muted small">Latest run ({run.trigger}) · {dur(s.ms)}</p>}
      {body}
    </aside>
  )
}

export default function Flow({ visit }) {
  const [pick, setPick] = useState('crosscheck')
  const { out, run, step } = summarise(visit)
  const title = NODES.find((n) => n[0] === pick)[1]
  return (
    <>
      <p className="muted small">
        Click a box to see what happened there. Faded boxes have nothing from this visit yet.{' '}
        {visit.trace_url ? <a href={visit.trace_url} target="_blank" rel="noreferrer">Open the whole flow in Langfuse ↗</a> : 'This visit was not sent to Langfuse.'}
      </p>
      <div className="flow">
        <section className="card">
          <svg viewBox="0 0 680 876" role="group" aria-label="Agent flow of this visit">
            <defs><marker id="flow-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M2 1L8 5L2 9" fill="none" stroke="context-stroke" strokeWidth="1.5" /></marker></defs>
            {LINES.map((d) => <path key={d} d={d} className="flow-line" markerEnd={d.startsWith('M107 262') ? undefined : 'url(#flow-arrow)'} />)}
            <path d="M570 510V338H462" className="flow-line back" markerEnd="url(#flow-arrow)" />
            <text x="562" y="404" textAnchor="end" className="flow-note">Answers come back</text>
            <path d="M190 638H140V538H188" className="flow-line back" markerEnd="url(#flow-arrow)" />
            <text x="132" y="592" textAnchor="end" className="flow-note">Blocked</text>
            {NODES.map(([id, name, x, y, w, kind]) => {
              const [sub, ran] = out[id]
              return (
                <g key={id} className={`flow-node ${kind} ${ran ? '' : 'idle'} ${pick === id ? 'on' : ''}`} role="button" tabIndex={0} aria-label={`${name}: ${sub}`} aria-pressed={pick === id}
                  onClick={() => setPick(id)} onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), setPick(id))}>
                  <rect x={x} y={y} width={w} height="56" rx="10" />
                  <text x={x + w / 2} y={y + 22} className="t">{name}</text>
                  <text x={x + w / 2} y={y + 42} className="s" style={w < 140 && sub.length > 22 ? { fontSize: 10.5 } : undefined}>{sub}</text>
                </g>
              )
            })}
          </svg>
          <p className="flow-key"><i className="ai" />AI agent<i className="person" />Person<i className="fixed" />Input or fixed rule</p>
        </section>
        <Detail id={pick} title={title} visit={visit} run={run} step={step} />
      </div>
    </>
  )
}
