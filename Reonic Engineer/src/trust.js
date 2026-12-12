import { confidence } from './engine'
import { AGENT_KEY } from '../server/agentmap.mjs'

const norm = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9.]+/g, ' ').trim()
const num = (s) => { const m = String(s ?? '').match(/\d+(?:\.\d+)?/); return m ? m[0] : null }
/** Do two answers say the same thing? Loose on purpose: "28°" equals "28", "Yes (probably)" equals "Yes". */
export function same(a, b) {
  if (a == null || b == null) return false
  const x = norm(a), y = norm(b)
  if (!x || !y) return false
  if (x.includes(y) || y.includes(x)) return true
  const nx = num(a), ny = num(b)
  return nx !== null && nx === ny
}

/** The assistant's second reading of a field, from the live run (if there is one). */
export const agentFact = (run, key) => { const k = AGENT_KEY[key]; return k && run?.facts?.[k] ? { field: k, ...run.facts[k] } : null }

/**
 * One plain verdict per fact: good (reliable), check (please look), none (missing).
 * Built from the file's own evidence plus the assistant's independent second reading.
 */
export function trustOf(f, run) {
  const c = confidence(f)
  const a = agentFact(run, f.k)
  const aHas = a && a.status === 'filled' && a.value
  const differs = aHas && f.value && !same(f.value, a.value)
  const why = []
  if (f.status === 'missing') return { level: 'none', label: 'Missing', why: ['Nobody said it and there is no photo.'], a, differs: false }
  if (f.status === 'conflict') why.push('Two sources disagree.')
  if (f.status === 'needs_check') why.push('Needs a look before you rely on it.')
  if (f.status === 'deferred') why.push('Left for someone else to decide later.')
  if (differs) why.push(`The assistant's second reading says "${a.value}".`)
  if (aHas && a.judge && !a.judge.supports) why.push('The quote behind it is weak.')
  if (c.level === 'low') why.push(...c.reasons.slice(0, 1))
  if (why.length) return { level: 'check', label: 'Please check', why, a, differs }
  const good = []
  if (c.reasons.length) good.push(c.reasons[0])
  if (aHas && !differs) good.push('The assistant read it the same way.')
  return { level: 'good', label: 'Reliable', why: good, a, differs: false }
}
