// Rule-based post-processing (steps 6 to 9). No model output decides confidence or readiness.
import { VISITS, visitById } from './data/visits'
import { photoById } from './data/photos'

export const STATUS = {
  filled: { label: 'Filled', icon: 'check', cls: 'ok' },
  conflict: { label: 'Conflict', icon: 'swap', cls: 'bad' },
  missing: { label: 'Not provided', icon: 'minus', cls: 'miss' },
  needs_check: { label: 'Needs check', icon: 'alert', cls: 'warn' },
  deferred: { label: 'Decided later', icon: 'clock', cls: 'defer' },
  not_applicable: { label: 'Not applicable', icon: 'ban', cls: 'na' },
}

export const SEV_ORDER = { blocker: 0, high: 1, medium: 2, info: 3 }
export const SEV_LABEL = { blocker: 'Blocker', high: 'High', medium: 'Medium', info: 'Info' }

export const FLAG_LABEL = {
  MISSING_PHOTO: 'Missing photo', CONFLICT: 'Conflict', LOW_CONFIDENCE: 'Low confidence',
  POOR_PHOTO_QUALITY: 'Poor photo', POSSIBLE_ASBESTOS: 'Possible asbestos', OUTDATED_CABINET: 'Outdated cabinet',
  EXTRA_METER: 'Extra meter', EXISTING_PV: 'Existing equipment', DEFERRED: 'Decided later',
  READING_MISMATCH: 'Reading mismatch', WRONG_BUILDING: 'Wrong building', FUSE_NOT_VISIBLE: 'Fuse not visible',
}

/** Rule 2: no evidence, no "filled". Applied after every change. */
export function enforceEvidence(f) {
  if (f.status === 'filled' && (!f.ev || f.ev.length === 0)) {
    return { ...f, status: 'missing', value: null, reasons: [...(f.reasons || []), 'Downgraded: a filled answer needs evidence.'] }
  }
  return f
}

/** Confidence is derived from the evidence, never from the model's own claim. */
export function confidence(f) {
  const r = []
  if (f.status === 'missing') return { score: 0, label: 'None', level: 'none', reasons: ['Nothing was provided.'] }
  if (f.status === 'not_applicable') return { score: 1, label: 'High', level: 'high', reasons: ['Follows from other answers.'] }
  let s = 0.5
  const tx = f.ev.filter((e) => e.kind === 'transcript')
  const pt = f.ev.filter((e) => e.kind === 'photo')
  const an = f.ev.filter((e) => e.kind === 'answer')
  if (an.length) { s += 0.35; r.push('Confirmed by the consultant after the visit') }
  if (pt.length && pt.every((p) => p.issues.length === 0)) { s += 0.25; r.push('Photo evidence, no quality issues') }
  if (pt.some((p) => p.issues.length)) { s -= 0.2; r.push('A cited photo has quality problems') }
  if (tx.some((t) => t.cert === 'stated')) { s += 0.2; r.push('Stated clearly in the conversation') }
  if (tx.length && tx.every((t) => t.cert === 'hedged' || t.cert === 'hearsay')) { s -= 0.2; r.push('Only a hedged statement ("I think")') }
  if (pt.length && tx.some((t) => t.cert === 'stated')) { s += 0.05; r.push('Photo and speech agree') }
  if (f.status === 'conflict') { s = Math.min(s, 0.4); r.push('Two sources disagree') }
  if (f.status === 'needs_check') s = Math.min(s, 0.6)
  if (f.status === 'deferred') { s = Math.min(s, 0.5); r.push('The answer was handed to someone else') }
  s = Math.max(0.05, Math.min(0.97, s))
  const level = s >= 0.75 ? 'high' : s >= 0.5 ? 'medium' : 'low'
  return { score: s, level, label: { high: 'High', medium: 'Medium', low: 'Low' }[level], reasons: r }
}

/** Apply consultant corrections, planner overrides and answered questions to the seeded fields. */
export function resolveFields(visit, state) {
  const mod = state.fieldMods || {}
  return visit.fields.map((f0) => {
    let f = { ...f0, ev: [...f0.ev], flags: [...(f0.flags || [])], history: [...(f0.history || [])], changed: false }
    const m = mod[`${visit.id}:${f.k}`]
    if (m) {
      f = { ...f, ...m.patch, ev: [...f.ev, ...(m.addEv || [])], history: [...f.history, ...m.history], changed: true }
      if (m.clearFlags) f.flags = []
      if (m.conflictResolved) f.conflict = undefined
    }
    return enforceEvidence(f)
  })
}

export function allFlags(visit, fields) {
  const out = []
  fields.forEach((f) => (f.flags || []).forEach((fl) => out.push({ ...fl, fieldKey: f.k, fieldLabel: f.label })))
  ;(visit.extraFlags || []).forEach((fl) => out.push({ ...fl, ev: fl.evidence, fieldKey: null, fieldLabel: 'Visit' }))
  return out.sort((a, b) => SEV_ORDER[a.sev] - SEV_ORDER[b.sev])
}

/** Readiness: blocked if a blocking field is missing or in conflict. */
export function readiness(fields, flags) {
  const blockers = fields.filter((f) => f.blocking && (f.status === 'missing' || f.status === 'conflict'))
  if (blockers.length) {
    return {
      state: 'blocked', blockers,
      reasons: [`${blockers.length} required ${blockers.length === 1 ? 'fact is' : 'facts are'} missing or in conflict.`],
    }
  }
  const risky = fields.some((f) => f.status === 'conflict' || f.status === 'deferred') ||
    flags.some((f) => ['POSSIBLE_ASBESTOS', 'OUTDATED_CABINET', 'EXTRA_METER', 'WRONG_BUILDING'].includes(f.code) || f.sev === 'high')
  if (risky) return { state: 'ready_with_risks', blockers: [], reasons: ['Design can start. Open risks are listed below.'] }
  return { state: 'ready', blockers: [], reasons: ['All blocking facts are in.'] }
}

export const READY_LABEL = { ready: 'Ready', ready_with_risks: 'Ready with risks', blocked: 'Blocked' }

/** Photo placement per visit. Starts from the draft labels, then applies moves by the consultant. */
export function photoPlacement(visit, state) {
  const moves = state.photoMoves || {}
  return Object.values(photoById)
    .filter((p) => p.visit === visit.n || p.visit === 'unknown')
    .map((p) => ({ ...p, slot: moves[`${visit.id}:${p.id}`] ?? (p.visit === 'unknown' ? 'pool' : p.slot) }))
}

export const REQUIRED_SLOTS = [
  { key: 'cover', label: 'Roof surfaces to cover' },
  { key: 'nocover', label: 'Roof surfaces not to cover' },
  { key: 'tile', label: 'Roof tile close-up' },
  { key: 'scaffold', label: 'Scaffolding area' },
  { key: 'cabinet', label: 'Open meter cabinet' },
  { key: 'm180', label: 'Meter 1.8.0' },
  { key: 'm280', label: 'Meter 2.8.0' },
  { key: 'box', label: 'Service connection box' },
]

/** "Before you leave": the consultant's list of gaps, most urgent first. */
export function beforeYouLeave(fields, flags) {
  const items = []
  fields.forEach((f) => {
    if (f.status === 'missing' && f.blocking) items.push({ sev: 'blocker', key: f.k, text: `${f.label}: not provided`, action: (f.flags[0] && f.flags[0].action) || 'Ask or photograph this before leaving.' })
    else if (f.status === 'conflict') items.push({ sev: 'blocker', key: f.k, text: `${f.label}: two sources disagree`, action: f.conflict ? f.conflict.hint : 'Decide which source is right.' })
    else if (f.status === 'missing' && f.flags.some((x) => x.code === 'MISSING_PHOTO')) items.push({ sev: 'high', key: f.k, text: `${f.label}: photo missing`, action: f.flags[0].action })
    else if (f.status === 'needs_check') items.push({ sev: 'medium', key: f.k, text: `${f.label}: unconfirmed`, action: (f.flags[0] && f.flags[0].action) || 'Confirm the value.' })
    else if (f.status === 'deferred') items.push({ sev: 'info', key: f.k, text: `${f.label}: decided later`, action: 'Fine to leave, it shows as "decided later" for the planner.' })
    else if (f.status === 'missing') items.push({ sev: 'medium', key: f.k, text: `${f.label}: not provided`, action: 'Ask the homeowner if it affects the design.' })
  })
  return items.sort((a, b) => SEV_ORDER[a.sev] - SEV_ORDER[b.sev])
}

export const mmss = (t) => `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(Math.floor(t % 60)).padStart(2, '0')}`

/** Export in the shape of checklist.types.ts answers, signatures left empty. */
export function exportChecklist(visit, fields) {
  return {
    visitId: visit.id,
    generatedBy: 'site-visit-copilot (seeded demo)',
    signatures: { 'PV: Roof planning': null, 'PV: Meter cabinet': null, 'PV: Building and scaffolding': null },
    fields: fields.map((f) => ({ id: f.k, label: f.label, status: f.status, answer: f.mask ? '[masked]' : f.value, evidence: f.ev.length, blocksDesign: f.blocking && (f.status === 'missing' || f.status === 'conflict') })),
  }
}

export { VISITS, visitById }
