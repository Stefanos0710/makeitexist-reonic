import { useEffect, useState } from 'react'
import { Provider, useApp } from './store'
import { ReportDoc } from './Report'
import CommentLayer from './CommentLayer'

const visitId = location.pathname.split('/')[2] || 'v1'

function Page() {
  const [r, setR] = useState(undefined)
  const { state, dispatch } = useApp()
  useEffect(() => { fetch(`/api/report?visit=${visitId}`).then((x) => (x.ok ? x.json() : null)).then(setR).catch(() => setR(null)) }, [])
  useEffect(() => { if (/^v[123]$/.test(visitId) && state.visitId !== visitId) dispatch({ type: 'visit', id: visitId }) }, [state.visitId, dispatch])
  return (
    <div className="report-page">
      <div className="doc-tools"><a href="/">← Planner website</a>{r && <button className="btn primary" onClick={() => window.print()}>Print or save as PDF</button>}</div>
      {r === undefined ? <p className="muted">Loading…</p> : r ? <ReportDoc r={r} /> : <p className="muted">No report has been published for this visit yet.</p>}
      <CommentLayer page="Installer report" />
    </div>
  )
}

export default function ReportPage() { return <Provider><Page /></Provider> }
