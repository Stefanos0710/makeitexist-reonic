import { createContext, useContext, useEffect, useMemo, useReducer, useState } from 'react'
import { visitById, VISITS } from './data/visits'
import { resolveFields, allFlags, readiness, photoPlacement } from './engine'
import { useLive } from './live'

const KEY = 'svc-state-v1'
const initial = {
  role: 'planner',
  visitId: 'v2',
  fieldMods: {},
  photoMoves: {},
  questions: [],
  plannerNotes: [],
  handoff: { v1: { status: 'submitted' }, v2: { status: 'submitted' }, v3: { status: 'draft' } },
  seen: {},
  confirmed: {},
  toast: null,
}

function reducer(s, a) {
  switch (a.type) {
    case 'role': return { ...s, role: a.role }
    case 'visit': return { ...s, visitId: a.id }
    case 'confirm': return { ...s, confirmed: { ...(s.confirmed || {}), [`${a.visitId}:${a.key}`]: a.on !== false } }
    case 'mod': {
      const k = `${a.visitId}:${a.key}`
      const prev = s.fieldMods[k] || { patch: {}, addEv: [], history: [] }
      return {
        ...s,
        fieldMods: {
          ...s.fieldMods,
          [k]: {
            patch: { ...prev.patch, ...a.patch },
            addEv: [...prev.addEv, ...(a.addEv || [])],
            history: [...prev.history, a.history],
            clearFlags: a.clearFlags || prev.clearFlags,
            conflictResolved: a.conflictResolved || prev.conflictResolved,
          },
        },
        toast: a.toast || null,
      }
    }
    case 'move': return { ...s, photoMoves: { ...s.photoMoves, [`${a.visitId}:${a.photoId}`]: a.slot } }
    case 'ask': return { ...s, questions: [...s.questions, a.q], toast: 'Question sent to the consultant' }
    case 'answer':
      return { ...s, questions: s.questions.map((q) => (q.id === a.id ? { ...q, status: 'answered', answer: a.answer } : q)) }
    case 'note': return { ...s, plannerNotes: [...s.plannerNotes, a.note], toast: 'Note saved' }
    case 'handoff':
      return { ...s, handoff: { ...s.handoff, [a.visitId]: { status: a.status, at: new Date().toISOString() } }, toast: a.toast || null }
    case 'seen': return { ...s, seen: { ...s.seen, [a.visitId]: a.keys } }
    case 'toast': return { ...s, toast: a.text }
    case 'reset': return { ...initial }
    case 'sync': {
      const strip = ({ role, visitId, toast, ...r }) => JSON.stringify(r)
      return strip(s) === strip(a.state) ? s : { ...s, ...a.state, role: s.role, visitId: s.visitId, toast: s.toast }
    }
    default: return s
  }
}

const Ctx = createContext(null)

export function Provider({ children }) {
  const [state, dispatch] = useReducer(reducer, initial, (i) => {
    try {
      const s = { ...i, ...JSON.parse(localStorage.getItem(KEY) || '{}'), toast: null }
      return visitById[s.visitId] ? s : { ...s, visitId: i.visitId } // a browser that last showed a visit no longer listed
    } catch { return i }
  })
  useEffect(() => { localStorage.setItem(KEY, JSON.stringify({ ...state, toast: null })) }, [state])
  useEffect(() => {
    const on = (e) => { if (e.key === KEY && e.newValue) { try { dispatch({ type: 'sync', state: JSON.parse(e.newValue) }) } catch { /* ignore */ } } }
    window.addEventListener('storage', on)
    return () => window.removeEventListener('storage', on)
  }, [])
  useEffect(() => { if (state.toast) { const t = setTimeout(() => dispatch({ type: 'toast', text: null }), 2800); return () => clearTimeout(t) } }, [state.toast])

  const [transcripts, setTranscripts] = useState({})
  useEffect(() => {
    VISITS.forEach((v) =>
      fetch(`${import.meta.env.BASE_URL}data/${v.transcript}`).then((r) => r.json()).then((d) => setTranscripts((t) => ({ ...t, [v.id]: d.segments }))).catch(() => {}),
    )
  }, [])

  const [runs, setRuns] = useState({})
  useEffect(() => {
    VISITS.forEach((v) =>
      fetch(`${import.meta.env.BASE_URL}results/${v.id}.json`).then((r) => (r.ok && (r.headers.get('content-type') || '').includes('json') ? r.json() : null)).then((d) => d && setRuns((x) => ({ ...x, [v.id]: d }))).catch(() => {}),
    )
  }, [])

  // Agent-vs-human review: planner verdicts live on the local API (which forwards them to Langfuse).
  const [verdicts, setVerdicts] = useState([])
  const loadVerdicts = () => fetch('/api/verdicts').then((r) => (r.ok ? r.json() : [])).then(setVerdicts).catch(() => {})
  useEffect(() => { loadVerdicts(); const t = setInterval(loadVerdicts, 4000); return () => clearInterval(t) }, [])
  const sendVerdict = async (p) => {
    const r = await fetch('/api/verdict', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(p) })
    const d = await r.json()
    if (!r.ok) throw new Error(d.error || 'Could not save')
    await loadVerdicts()
    dispatch({ type: 'toast', text: d.langfuse ? 'Decision saved and sent to Langfuse' : d.error ? `Saved here. Langfuse: ${d.error}` : 'Decision saved' })
    return d
  }
  const [extra, setExtra] = useState({ photos: {}, experiments: null })
  useEffect(() => {
    VISITS.forEach((v) => fetch(`${import.meta.env.BASE_URL}results/${v.id}.photos.json`).then((r) => (r.ok && (r.headers.get('content-type') || '').includes('json') ? r.json() : null)).then((d) => d && setExtra((x) => ({ ...x, photos: { ...x.photos, [v.id]: d } }))).catch(() => {}))
    fetch(`${import.meta.env.BASE_URL}results/experiments.json`).then((r) => (r.ok && (r.headers.get('content-type') || '').includes('json') ? r.json() : null)).then((d) => d && setExtra((x) => ({ ...x, experiments: d }))).catch(() => {})
  }, [])

  const saved = runs[state.visitId]
  const live = useLive(saved?.traceId ? `/api/live/trace?id=${saved.traceId}` : null)
  // Scores on screen are the ones Langfuse holds now; the saved copy stands in until they arrive.
  const liveRuns = useMemo(() => {
    const scores = live.data?.scores.filter((s) => s.on === 'trace')
    if (!scores?.length) return runs
    const byName = Object.fromEntries(scores.map((s) => [s.name, s.value]))
    return { ...runs, [state.visitId]: { ...saved, scores: { ...saved.scores, ...byName }, trace: { ...saved.trace, scores: scores, fetchedAt: live.data.fetchedAt } } }
  }, [runs, saved, live.data, state.visitId])
  const visit = visitById[state.visitId]
  const derived = useMemo(() => {
    const fields = resolveFields(visit, state)
    const flags = allFlags(visit, fields)
    return { fields, flags, ready: readiness(fields, flags), photos: photoPlacement(visit, state) }
  }, [visit, state])

  const value = { state, dispatch, visit, transcripts, run: liveRuns[state.visitId] || null, runs: liveRuns, live, verdicts, sendVerdict, photoRuns: extra.photos, experiments: extra.experiments, ...derived }
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export const useApp = () => useContext(Ctx)

/** Resolve a transcript evidence item to its segment (exact second, otherwise the nearest). */
export function useSegment() {
  const { transcripts, visit } = useApp()
  return (t) => {
    const segs = transcripts[visit.id]
    if (!segs) return null
    let best = 0, bd = 1e9
    segs.forEach((s, i) => { const d = Math.abs(Math.floor(s.timeSeconds) - t); if (d < bd) { bd = d; best = i } })
    return { i: best, seg: segs[best], segs }
  }
}

export const WHO = { 'Speaker 1': 'Consultant', 'Speaker 2': 'Homeowner' }
export const who = (sp) => WHO[sp] || 'Other person'
