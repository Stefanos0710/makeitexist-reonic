import { Icon } from './icons'
import { LiveBadge } from './live'
import { useEffect, useMemo, useState } from 'react'
import { useApp, useSegment } from './store'
import { buildReport } from './buildReport'

const BADGE = { confirmed: <><Icon n="check" />Confirmed by planner</>, proof: <><Icon n="search" />From the visit, with proof</>, check: <><Icon n="alert" />Check on site</>, missing: <><Icon n="question" />Not known</> }
const STATE = { ready: 'Ready to install', ready_with_risks: 'Ready, with points to watch', blocked: 'Not cleared: required answers are missing' }
const img = (id) => `${import.meta.env.BASE_URL}photos/${id}.jpg`

/** The document itself. Used for the planner's preview and for the installer's published page. */
export function ReportDoc({ r }) {
  return (
    <article className="doc" data-ask="Installer report">
      <header className="doc-head">
        <p className="eyebrow">Installer report · Visit {r.n} · {r.date}</p>
        <h1>{r.site}</h1>
        <p className={`doc-state ${r.state}`}><b>{STATE[r.state]}</b>{r.blockers?.length ? ` (${r.blockers.join(', ')})` : ''}. {r.open ? `${r.open} point${r.open === 1 ? '' : 's'} to check on site.` : 'Nothing left to check.'}</p>
        <p className="muted small">{r.version ? `Version ${r.version}, published ${new Date(r.publishedAt).toLocaleString()}` : 'Preview, not published yet'}</p>
      </header>

      {r.risks.length > 0 && (
        <section className="doc-sec"><h2><Icon n="alert" />Watch out for</h2>
          <ul>{r.risks.map((x, i) => <li key={i} data-ask="Risk">{x.msg}{x.action && <span className="muted"> {x.action}</span>}</li>)}</ul>
        </section>
      )}

      {r.groups.map((g, gi) => (
        <section key={g.name} className="doc-sec"><h2><Icon n="list" />{gi + 1}. {g.name}</h2>
          {g.items.map((i) => (
            <div key={i.k} className={`doc-item ${i.status}`} data-ask={i.label}>
              <span className="box" aria-hidden>☐</span>
              <div>
                <div className="doc-t"><b>{i.title}</b><span className={`tag ${i.status}`}>{BADGE[i.status]}</span></div>
                {i.todo && <p className="doc-todo">{i.todo}</p>}
                {i.why && <p><em>Why:</em> {i.why}</p>}
                {i.quote && <blockquote>“{i.quote}”{i.at && <span> ({i.at})</span>}</blockquote>}
                {i.seen && <p className="muted small">Seen in photo: {i.seen}</p>}
              </div>
              {i.photo && <img src={img(i.photo)} alt={i.seen || i.label} />}
            </div>
          ))}
        </section>
      ))}

      <section className="doc-sec"><h2><Icon n="camera" />Site photos</h2>
        <div className="doc-photos">{r.photos.map((s) => (
          <figure key={s.label}>{s.ids.length ? s.ids.slice(0, 3).map((id) => <img key={id} src={img(id)} alt={s.label} />) : <span className="ph-empty">Not provided</span>}<figcaption>{s.label}</figcaption></figure>
        ))}</div>
      </section>

      {r.notes.length > 0 && <section className="doc-sec"><h2><Icon n="note" />Notes</h2>{r.notes.map((n, i) => <p key={i}>{n}</p>)}</section>}

      <section className="doc-sec"><h2><Icon n="edit" />Installer sign-off</h2>
        <p className="muted small">This report collects what was said and seen on the visit. It is not an electrical design and does not replace checks by a qualified electrician.</p>
        <div className="sign"><span>Name</span><span>Date</span><span>Signature</span></div>
        <div className="sign tall"><span>What was different on site</span></div>
      </section>
    </article>
  )
}

export default function Report() {
  const app = useApp()
  const { visit } = app
  const find = useSegment()
  const draft = useMemo(() => buildReport({ ...app, find }), [app.visit, app.fields, app.flags, app.ready, app.photos, app.state, app.run, find])
  const [saved, setSaved] = useState(null)
  const [msg, setMsg] = useState('')
  useEffect(() => { setMsg(''); setSaved(null); fetch(`/api/report?visit=${visit.id}`).then((r) => r.json()).then(setSaved).catch(() => {}) }, [visit.id])
  const published = app.live.data?.scores.find((s) => s.name === 'report_published')?.value
  const link = `${location.origin}/report/${visit.id}`
  const changed = saved && JSON.stringify(saved.groups) !== JSON.stringify(draft.groups)

  const publish = async () => {
    if (draft.state === 'blocked' && !window.confirm(`Required answers are still missing: ${draft.blockers.join(', ')}. Publish anyway? The report will say it is not cleared.`)) return
    try {
      const res = await fetch('/api/report', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ visitId: visit.id, report: draft }) })
      if (!res.ok) throw new Error()
      setSaved(await res.json()); setMsg('Published.')
    } catch { setMsg('Could not publish. Is the app still running?') }
  }

  return (
    <div className="report">
      <section className="rep-bar">
        <div>
          <p className="eyebrow">Final document for the installer</p>
          <p>{saved ? <>Version {saved.version} is published{changed ? '. The file has changed since then.' : '.'}</> : 'Check the preview below, then publish it.'} {msg}</p>
          {saved && <><LiveBadge live={app.live} />{published != null && <p className="small muted">Langfuse shows version {published} as published.</p>}</>}
          {saved && <p className="small"><a href={link} target="_blank" rel="noreferrer">{link} <Icon n="external" /></a> <span className="muted">(opens on this computer)</span></p>}
        </div>
        <button className="btn primary" onClick={publish}><Icon n="upload" />{saved ? 'Publish new version' : 'Publish report'}</button>
      </section>
      <ReportDoc r={draft} />
    </div>
  )
}
