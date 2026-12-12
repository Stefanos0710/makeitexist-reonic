import { useState } from 'react'
import { useApp } from './store'
import { AGENT_KEY } from '../server/agentmap.mjs'

const pct = (n) => `${Math.round((n ?? 0) * 100)}%`
export const levelOf = (c) => (c >= 0.85 ? 'high' : c >= 0.6 ? 'medium' : 'low')
const REV = Object.fromEntries(Object.entries(AGENT_KEY).map(([k, v]) => [v, k]))

/** One agent answer with its reasoning, and the planner's decision on it. */
export function AgentAnswer({ visitId, agentField, fact, onStep, compact }) {
  const { verdicts, sendVerdict, fields, dispatch } = useApp()
  const v = verdicts.find((x) => x.visitId === visitId && x.agentField === agentField)
  const [mode, setMode] = useState(null)
  const [val, setVal] = useState('')
  const [why, setWhy] = useState('')
  const [busy, setBusy] = useState(false)
  const has = fact && fact.status === 'filled' && fact.value
  const agentValue = has ? String(fact.value) : null

  const send = async (verdict, humanValue) => {
    setBusy(true)
    try {
      await sendVerdict({ visitId, agentField, agentValue, agentConfidence: fact?.confidence ?? null, verdict, humanValue: humanValue || null, reason: why || null, by: 'planner' })
      const key = REV[agentField]
      const f = fields.find((x) => x.k === key)
      if (verdict === 'corrected' && f && humanValue) {
        dispatch({ type: 'mod', visitId, key, patch: { value: humanValue, status: 'filled' }, addEv: [{ kind: 'answer', text: `Planner: ${why || 'corrected the agent'}`, at: new Date().toLocaleTimeString().slice(0, 5) }], history: { at: new Date().toLocaleString(), by: 'planner', old: f.value, new: humanValue, reason: why || 'Corrected the agent' }, conflictResolved: true, clearFlags: false })
      }
      setMode(null); setVal(''); setWhy('')
    } finally { setBusy(false) }
  }

  return (
    <div className={`agent ${compact ? 'compact' : ''}`}>
      <div className="ag-top">
        <span className="ag-tag">Agent</span>
        {has ? <b className="ag-val">{agentValue}</b> : <b className="ag-val muted">{fact?.status === 'deferred' ? 'Decided later' : 'Found nothing'}</b>}
        {has && <span className={`ag-conf ${levelOf(fact.confidence)}`} title="How sure the agent says it is"><i style={{ width: pct(fact.confidence) }} />{pct(fact.confidence)} sure</span>}
        {fact?.judge && <span className={`ag-judge ${fact.judge.supports ? 'ok' : 'no'}`} title={fact.judge.reason}>{fact.judge.supports ? '✓ Quote supports it' : '✕ Quote is weak'}</span>}
      </div>
      {fact?.reasoning && <p className="ag-why"><b>Why:</b> {fact.reasoning}</p>}
      {fact?.quote && <p className="ag-quote">“{fact.quote}”</p>}
      {fact?.obsId && <button className="link small" onClick={() => onStep && onStep(fact.obsId)}>See the step that produced this ({fact.chunk})</button>}

      {v ? (
        <div className={`ag-decision ${v.verdict}`}>
          <b>{v.verdict === 'accepted' ? '✓ You agreed' : v.verdict === 'corrected' ? `✎ You corrected it to “${v.humanValue}”` : '✕ You said the agent should not have answered'}</b>
          {v.reason && <span className="muted small"> · {v.reason}</span>}
          <button className="link small" onClick={() => setMode('disagree')}>Change</button>
        </div>
      ) : null}

      {(!v || mode) && has && (
        mode === 'disagree' ? (
          <div className="ag-form">
            <input value={val} onChange={(e) => setVal(e.target.value)} placeholder="Correct value (empty = agent should not answer)" aria-label="Correct value" />
            <input value={why} onChange={(e) => setWhy(e.target.value)} placeholder="Why? (optional, helps us improve the agent)" aria-label="Reason" />
            <div className="row"><button className="btn primary sm" disabled={busy} onClick={() => send(val ? 'corrected' : 'rejected', val)}>{val ? 'Save correction' : 'Reject answer'}</button><button className="btn ghost sm" onClick={() => setMode(null)}>Cancel</button></div>
          </div>
        ) : (
          <div className="row ag-actions"><button className="btn primary sm" disabled={busy} onClick={() => send('accepted')}>Agree</button><button className="btn sm" onClick={() => setMode('disagree')}>Disagree</button></div>
        )
      )}
    </div>
  )
}
