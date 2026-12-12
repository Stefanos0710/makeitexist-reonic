import { useCallback, useEffect, useState } from 'react'
import Flow from './Flow'
import CommentLayer from './CommentLayer'

const APP_URL = 'http://127.0.0.1:5174/'
const STATUS = { filled: ['Answered', 'good'], conflict: ['Conflict', 'bad'], needs_human: ['Unsure', 'warn'], missing: ['Missing', 'off'] }
const AGENT = { photo_sorter: 'Photo sorter', electrical: 'Electrical agent', roof: 'Roof agent', site_geo: 'Site agent', voice: 'Voice agent', crosscheck: 'Cross-check', confidence_gate: 'Confidence gate', user: 'Consultant' }
const REVIEW = { ai_estimate: 'AI estimate', confirmed_by_user: 'Consultant confirmed', corrected_by_user: 'Consultant changed' }
const time = (t) => new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
const show = (v) => (v == null || v === '' ? '—' : Array.isArray(v) ? v.join(', ') : typeof v === 'object' ? Object.values(v).flat().join(', ') : String(v))
const dur = (ms) => (ms >= 1000 ? `${(ms / 1000).toFixed(1)} s` : `${ms} ms`)

export function useConsultList() {
  const [list, setList] = useState([])
  useEffect(() => {
    const load = () => fetch('/api/consult').then((r) => r.json()).then((x) => Array.isArray(x) && setList(x)).catch(() => {})
    load()
    const t = setInterval(load, 4000)
    return () => clearInterval(t)
  }, [])
  return list
}

function Answer({ item, visit, verdict, onJudge }) {
  const check = visit.judge?.results[item.id]
  const judged = check && check.value === JSON.stringify(item.value) ? check : null
  const [fix, setFix] = useState(null)
  const [label, tone] = STATUS[item.status] || STATUS.missing
  const photos = [...new Set(item.evidence.map((e) => e.file).filter(Boolean))]
  const quotes = [...new Set(item.evidence.map((e) => e.quote).filter(Boolean))].slice(0, 2)
  return (
    <article className="cs-item">
      <header><span>{item.title}</span><em className={`cs-tag ${tone}`}>{label}</em></header>
      <b>{show(item.value)}</b>
      <p className="muted small">
        {[AGENT[item.source_agent] || item.source_agent, item.confidence ? `${Math.round(item.confidence * 100)}% sure` : null, REVIEW[item.review_state]].filter(Boolean).join(' · ')}
      </p>
      {quotes.map((q) => <p key={q} className="cs-quote">“{q}”</p>)}
      {item.note && <p className="muted small">{item.note}</p>}
      {judged && <p className={`cs-ai ${judged.supports ? 'good' : 'bad'}`}><b>{judged.supports ? '✓ Judge: the proof supports it' : '✕ Judge: the proof is weak'}</b> {judged.reason}</p>}
      {photos.length > 0 && <div className="cs-photos">{photos.map((f) => <a key={f} href={`/api/consult/photo?id=${visit.id}&file=${encodeURIComponent(f)}`} target="_blank" rel="noreferrer"><img src={`/api/consult/photo?id=${visit.id}&file=${encodeURIComponent(f)}`} alt={f} /></a>)}</div>}
      {item.status !== 'missing' && (fix === null ? (
        <div className="cs-judge">
          <span className="muted small">Your evaluation</span>
          <button className={verdict?.verdict === 'accepted' ? 'on good' : ''} onClick={() => onJudge(item, 'accepted')}>Correct</button>
          <button className={verdict?.verdict === 'corrected' ? 'on warn' : ''} onClick={() => setFix(verdict?.humanValue || '')}>Wrong</button>
          <button className={verdict?.verdict === 'rejected' ? 'on bad' : ''} onClick={() => onJudge(item, 'rejected')}>Should be empty</button>
          {verdict?.humanValue && <span className="small">Right answer: <b>{verdict.humanValue}</b></span>}
        </div>
      ) : (
        <form className="cs-judge" onSubmit={(e) => { e.preventDefault(); onJudge(item, 'corrected', fix); setFix(null) }}>
          <input autoFocus value={fix} onChange={(e) => setFix(e.target.value)} placeholder="What is the right answer?" aria-label="Right answer" />
          <button className="on warn" disabled={!fix}>Save</button>
          <button type="button" onClick={() => setFix(null)}>Cancel</button>
        </form>
      ))}
    </article>
  )
}

function Trace({ visit }) {
  const [pick, setPick] = useState(null)
  const [open, setOpen] = useState(null)
  const run = visit.runs.find((r) => r.id === pick) || visit.runs[visit.runs.length - 1]
  if (!run) return <p className="muted">No agent runs recorded yet.</p>
  const max = Math.max(1, ...run.steps.map((s) => s.ms))
  return (
    <section className="card">
      <label className="cs-runs">Run
        <select value={run.id} onChange={(e) => { setPick(e.target.value); setOpen(null) }}>
          {visit.runs.map((r, i) => <option key={r.id} value={r.id}>{i + 1}. {r.trigger} · {time(r.at)}</option>)}
        </select>
      </label>
      <p className="muted small">The agents took {dur(run.ms)}.{' '}
        {run.trace_url ? <a href={run.trace_url} target="_blank" rel="noreferrer">Open this trace in Langfuse ↗</a> : 'This run was not sent to Langfuse.'}
      </p>
      <ol className="cs-steps">
        {run.steps.map((s) => (
          <li key={s.agent}>
            <button onClick={() => setOpen(open === s.agent ? null : s.agent)} aria-expanded={open === s.agent}>
              <span>{AGENT[s.agent] || s.agent}</span>
              <i><u style={{ width: `${Math.max(3, (s.ms / max) * 100)}%` }} /></i>
              <small>{dur(s.ms)} · {s.output?.summary || `${s.output?.answers.length || 0} answers`}</small>
            </button>
            {open === s.agent && (
              <div className="cs-io">
                <div>
                  <h4>Went in</h4>
                  {Object.entries(s.input || {}).map(([k, v]) => <p key={k}><span>{k.replace(/_/g, ' ')}</span>{Array.isArray(v) ? (v.length ? v.join(', ') : 'none') : String(v)}</p>)}
                </div>
                <div>
                  <h4>Came out</h4>
                  {s.output?.summary && <p>{s.output.summary}</p>}
                  {!s.output?.answers.length && !s.output?.warnings.length && !s.output?.summary && <p className="muted">Nothing.</p>}
                  {s.output?.answers.map((a, i) => <p key={i}><span>{a.question}</span><b>{a.answer == null ? a.status?.replace('_', ' ') : show(a.answer)}</b> <small>{Math.round(a.confidence * 100)}%{a.proof?.length ? ` · ${a.proof.join(', ')}` : ''}</small></p>)}
                  {s.output?.warnings.map((w, i) => <p key={`w${i}`} className="cs-warn">⚠ {w.text}</p>)}
                </div>
              </div>
            )}
          </li>
        ))}
      </ol>
    </section>
  )
}

export default function Consult({ id, onPick }) {
  const list = useConsultList()
  const current = id || list[0]?.id
  const [visit, setVisit] = useState(null)
  const [view, setView] = useState('flow')
  const [all, setAll] = useState(false)
  const [note, setNote] = useState('')
  const [judging, setJudging] = useState(false)

  const load = useCallback(() => {
    if (!current) return
    fetch(`/api/consult/visit?id=${current}`).then((r) => (r.ok ? r.json() : null)).then(setVisit).catch(() => {})
  }, [current])
  useEffect(() => { load(); const t = setInterval(load, 4000); return () => clearInterval(t) }, [load])

  const judge = async (item, verdict, humanValue) => {
    const r = await fetch('/api/consult/verdict', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ visitId: visit.id, itemId: item.id, verdict, humanValue }) }).then((x) => x.json())
    setNote(r.error ? `Saved here, but Langfuse did not accept it: ${r.error}` : r.langfuse ? 'Saved and sent to Langfuse' : 'Saved on this computer only')
    load()
  }

  const runJudge = async () => {
    setJudging(true); setNote('')
    const r = await fetch('/api/consult/judge', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ visitId: visit.id }) }).then((x) => x.json()).catch(() => ({ error: 'the app did not answer' }))
    setNote(r.error ? `The judge could not run: ${r.error}` : `The judge checked ${Object.keys(r.judge.results).length} answers${r.judge.failed ? `, ${r.judge.failed} failed` : ''}.`)
    setJudging(false); load()
  }

  if (!current) return <div className="consult"><section className="card"><h2>No consultant visits yet</h2><p className="muted">Create a customer in the <a href={APP_URL} target="_blank" rel="noreferrer">consultant app</a>. It appears here within a few seconds.</p></section></div>
  if (!visit || visit.id !== current) return <div className="consult"><p className="muted">Loading…</p></div>

  // The checklist repeats some questions in several blocks: show each question and answer once.
  const unique = [...new Map(visit.items.map((i) => [`${i.title}|${JSON.stringify(i.value)}|${i.status}`, i])).values()]
  const answered = unique.filter((i) => i.status !== 'missing')
  const missing = unique.filter((i) => i.status === 'missing' && i.required)
  const rank = { conflict: 0, needs_human: 1, filled: 2, missing: 3 }
  const rows = [...(all ? [...answered, ...missing] : answered)].sort((a, b) => rank[a.status] - rank[b.status])
  const judged = visit.verdicts.length
  const agreed = visit.verdicts.filter((v) => v.verdict === 'accepted').length
  const checks = unique.map((i) => [i, visit.judge?.results[i.id]]).filter(([i, j]) => j && j.value === JSON.stringify(i.value)).map(([, j]) => j)
  const weak = checks.filter((j) => !j.supports).length

  return (
    <div className="consult">
      <header className="cs-head">
        <div>
          <p className="eyebrow">From the consultant app</p>
          <h1>{visit.name}</h1>
          <p className="muted small">{visit.address || 'No address entered'} · updated {time(visit.updated)}</p>
        </div>
        <select value={visit.id} onChange={(e) => onPick(e.target.value)} aria-label="Consultant visit">{list.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}</select>
      </header>
      <div className="cs-nums">
        <span className={visit.finished ? 'good' : 'warn'}><b>{visit.finished ? 'Handed over' : 'In progress'}</b>consultant visit</span>
        <span><b>{answered.length}</b>answers</span>
        <span><b>{visit.photos.length}</b>photos</span>
        <span className={weak ? 'warn' : ''}><b>{checks.length ? `${checks.length - weak} of ${checks.length}` : '—'}</b>judge found supported</span>
        <span><b>{judged ? `${agreed} of ${judged}` : '—'}</b>you agreed with</span>
      </div>
      <div className="cs-tabs" role="tablist">
        {[['flow', 'Agent flow'], ['answers', 'Evaluate answers'], ['happened', 'What happened'], ['trace', 'Agent trace']].map(([k, l]) => <button key={k} role="tab" aria-selected={view === k} className={view === k ? 'on' : ''} onClick={() => setView(k)}>{l}</button>)}
      </div>
      {note && <p className="muted small" role="status">{note}</p>}

      {view === 'flow' && <Flow key={visit.id} visit={visit} />}

      {view === 'answers' && <>
        <section className="card cs-judgebar">
          <div><b>Check the answers with the judge agent</b><p className="muted small">A second AI reads each quote or photo and says whether it supports the answer. Fixed rules, map data and the consultant's own answers are skipped. You still decide.</p></div>
          <button className="btn primary sm" onClick={runJudge} disabled={judging || !visit.judgeReady}>{judging ? 'Checking…' : visit.judge ? 'Check again' : 'Run the check'}</button>
        </section>
        {visit.flags.length > 0 && <section className="card cs-flags"><h3>Warnings raised on site</h3><ul>{visit.flags.map((f, i) => <li key={i}>{f.text}</li>)}</ul></section>}
        {rows.length === 0 && <p className="muted">No answers yet. Photos, voice notes and the conversation fill this in.</p>}
        <div className="cs-grid">{rows.map((i) => <Answer key={i.id} item={i} visit={visit} verdict={visit.verdicts.find((v) => v.itemId === i.id)} onJudge={judge} />)}</div>
        {missing.length > 0 && <button className="link" onClick={() => setAll(!all)}>{all ? 'Hide' : 'Show'} {missing.length} required questions still missing</button>}
      </>}

      {view === 'happened' && <>
        <section className="card">
          <h3>Timeline of the visit</h3>
          <ol className="cs-time">{visit.events.map((e, i) => <li key={i} className={e.kind}><time>{time(e.at)}</time><span>{e.kind === 'run' ? `Agents ran: ${e.text}` : e.kind === 'review' ? `Consultant ${e.text}` : e.text}</span></li>)}</ol>
        </section>
        {visit.photos.length > 0 && <section className="card"><h3>Photos taken</h3><div className="cs-photos big">{visit.photos.map((p) => <a key={p.name} href={`/api/consult/photo?id=${visit.id}&file=${encodeURIComponent(p.name)}`} target="_blank" rel="noreferrer"><img src={`/api/consult/photo?id=${visit.id}&file=${encodeURIComponent(p.name)}`} alt={p.name} /><span>{(p.category || 'photo').replace(/_/g, ' ')}{p.quality_issues.length ? ` · ${p.quality_issues.join(', ')}` : ''}</span></a>)}</div></section>}
        {visit.voice_notes.length > 0 && <section className="card"><h3>Voice notes and follow-up answers</h3>{visit.voice_notes.map((n, i) => <p key={i} className="cs-quote">{n}</p>)}</section>}
        {visit.transcript.length > 0 && <details className="card"><summary>Conversation ({visit.transcript.length} parts)</summary>{visit.transcript.map((s, i) => <p key={i} className="small"><b>{s.speaker}</b> {s.text}</p>)}</details>}
      </>}

      {view === 'trace' && <Trace visit={visit} />}
      <CommentLayer key={`ask-${visit.id}`} page="consult" pins={false} subject={{ id: visit.id, name: visit.name }} />
    </div>
  )
}
