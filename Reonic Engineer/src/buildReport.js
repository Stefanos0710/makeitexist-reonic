// Builds the installer report from what is in the file. Plain rules, no AI text: nothing is invented.
import { trustOf } from './trust'
import { mmss, REQUIRED_SLOTS } from './engine'

const GROUPS = [
  ['Before you start', ['scaffold', 'heritage', 'ownership', 'poa', 'pv']],
  ['Roof', ['tile', 'pitch', 'cover', 'nocover']],
  ['Electrical changes', ['replace', 'merge', 'change', 'servicebox', 'control', 'm14a']],
  ['Meter data', ['cabnum', 'meternum', 'm180', 'm280', 'meters']],
]
const yes = (v) => /^yes/i.test(v), no = (v) => /^no\b/i.test(v)
const TITLE = {
  replace: (v) => (yes(v) ? 'Replace the meter cabinet' : no(v) ? 'Keep the existing meter cabinet' : `Meter cabinet: ${v}`),
  merge: (v) => (yes(v) ? `Merge the meters${v.length > 3 ? ` – ${v.replace(/^yes\s*/i, '')}` : ''}` : `Meter merge: ${v}`),
  change: (v) => (yes(v) ? 'Change the meter' : `Meter change: ${v}`),
  cover: (v) => `Put modules on: ${v}`,
  nocover: (v) => `Keep these clear: ${v}`,
}

export function buildReport({ visit, fields, flags, ready, photos, state, run, find }) {
  const byKey = Object.fromEntries(fields.map((f) => [f.k, f]))
  const item = (k) => {
    const f = byKey[k]
    if (!f || f.status === 'not_applicable') return null
    const t = trustOf(f, run)
    const checked = state.confirmed?.[`${visit.id}:${k}`]
    const status = checked ? 'confirmed' : t.level === 'none' ? 'missing' : t.level === 'good' ? 'proof' : 'check'
    const said = f.ev.filter((e) => e.kind === 'transcript').at(-1)
    const answer = f.ev.filter((e) => e.kind === 'answer').at(-1)
    const quote = answer?.text || (said && find(said.t)?.seg?.text) || (t.a?.quote ?? null)
    const seen = f.ev.find((e) => e.kind === 'photo')
    return {
      k, label: f.label, status,
      title: !f.value ? `${f.label}: not known` : TITLE[k] ? TITLE[k](f.value) : `${f.label}: ${f.value}`,
      why: (t.a?.value && !checked && t.a.reasoning) || f.reasons?.[0] || '',
      quote, at: !answer && said ? mmss(said.t) : null,
      seen: seen ? seen.observation : null, photo: seen ? seen.photoId : null,
      todo: status === 'missing' ? (f.flags?.[0]?.action || 'Check this on site and note it below.') : status === 'check' ? 'Not confirmed by the planner. Check on site before you rely on it.' : null,
    }
  }
  const groups = GROUPS.map(([name, keys]) => ({ name, items: keys.map(item).filter(Boolean) })).filter((g) => g.items.length)
  const all = groups.flatMap((g) => g.items)
  return {
    site: visit.site, n: visit.n, date: visit.date,
    state: ready.state,
    open: all.filter((i) => i.status === 'missing' || i.status === 'check').length,
    blockers: ready.blockers.map((b) => b.label),
    groups,
    risks: flags.map((f) => ({ msg: f.msg, action: f.action })).filter((f) => f.msg),
    photos: REQUIRED_SLOTS.map((s) => ({ label: s.label, ids: photos.filter((p) => p.slot === s.key).map((p) => p.id) })),
    notes: [visit.notes, ...state.plannerNotes.filter((n) => n.visitId === visit.id).map((n) => n.text)].filter(Boolean),
  }
}
