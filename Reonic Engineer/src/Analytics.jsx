import { confidence } from './engine'

export function Gauge({ pct, color }) {
  return <span className="gauge" style={{ '--p': Math.max(0, Math.min(100, pct)), '--c': color }}><i /></span>
}

const Arrow = () => <span className="arr" aria-hidden>↗</span>

const count = (fields) => {
  const asked = fields.filter((f) => f.status !== 'not_applicable')
  const filled = asked.filter((f) => ['filled', 'confirmed', 'needs_check'].includes(f.status) || (f.value && f.status !== 'missing' && f.status !== 'deferred'))
  return { asked, filled, pct: Math.round((filled.length / Math.max(asked.length, 1)) * 100) }
}
export const answeredPct = (fields) => count(fields).pct

export function GaugeCards({ fields, run, ready, wide }) {
  const { asked, filled, pct: answered } = count(fields)
  const withEv = filled.filter((f) => f.ev.length > 0).length
  const evidence = Math.round((withEv / Math.max(filled.length, 1)) * 100)
  const blockers = ready.blockers.length
  const readyPct = Math.max(0, 100 - blockers * 34)
  const cards = [
    { t: 'Fields answered', v: `${answered}%`, d: `${filled.length} of ${asked.length}`, up: true, g: answered, c: '#1d6ff2', icon: '☰' },
    { t: 'Answers with proof', v: `${evidence}%`, d: run ? `Model run ${Math.round(run.scores.field_exact_match * 100)}% match` : 'Quote or photo', up: true, g: evidence, c: '#22a877', icon: '◎' },
    { t: 'Ready to design', v: blockers ? `${blockers} blocker${blockers > 1 ? 's' : ''}` : 'Ready', d: blockers ? 'Missing facts' : 'Nothing blocking', up: !blockers, g: readyPct, c: blockers ? '#d8344f' : '#22a877', icon: '✓' },
  ]
  return (
    <div className={`gcards ${wide ? 'wide' : ''}`}>
      {cards.map((c, i) => (
        <div key={c.t} className={`gcard ${i === 0 ? 'active' : ''}`}>
          <div className="gc-top"><span className="gc-ico">{c.icon}</span><b>{c.t}</b><Arrow /></div>
          <div className="gc-body">
            <div><span className={`delta ${c.up ? 'up' : 'down'}`}>{c.d} {c.up ? '▲' : '▼'}</span><strong>{c.v}</strong></div>
            <Gauge pct={c.g} color={c.c} />
          </div>
        </div>
      ))}
    </div>
  )
}

export function StrengthChart({ fields }) {
  const bars = fields.map((f) => ({ k: f.k, label: f.label, s: f.status === 'missing' ? 0.06 : confidence(f).score, miss: f.status === 'missing' || f.status === 'deferred' }))
  const avg = Math.round((bars.reduce((a, b) => a + b.s, 0) / Math.max(bars.length, 1)) * 100)
  return (
    <section className="card chart"><h2 className="sec-title">How sure are we? <span className="muted">One bar per checklist field</span></h2>
      <div className="ch-top"><span /><span className="legend"><i />Confidence</span></div>
      <div className="ch-big">{avg}%<small>average confidence</small></div>
      <div className="bars" role="img" aria-label="Confidence per field">
        {bars.map((b) => <span key={b.k} className={b.miss ? 'miss' : ''} style={{ height: `${Math.max(b.s * 100, 6)}%` }} title={`${b.label}: ${Math.round(b.s * 100)}%`} />)}
      </div>
      <div className="range"><i /></div>
    </section>
  )
}
