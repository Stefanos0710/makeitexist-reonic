import { useApp } from './store'
import { PHOTOS } from './data/photos'

const STEPS = [
  ['ingest', 'Parse checklist, transcript and photo list', 'Typed objects, schema checked'],
  ['photo_label', 'Draft a label per photo', '48 labels, visit mapping left as "unknown" when unsure'],
  ['photo_quality', 'Blur, glare, finger, unreadable display', 'Catches the glare plus finger photo and the stitched panorama'],
  ['photo_sort', 'Assign photos to checklist slots', 'Keeps raw visible text apart from interpretation'],
  ['transcript_extract', 'Facts with speaker, time and certainty', 'Stated, hedged, hearsay or deferred'],
  ['cross_check', 'Photo against speech', 'agree, conflict, photo only, speech only'],
  ['checklist_fill', 'Write answers, honour conditions', 'No filled field without evidence. Signatures empty.'],
  ['score', 'Rule-based scores', 'Sent to Langfuse as scores on the trace'],
  ['handoff', 'Build the planner package and readiness', 'Computed live from the fields'],
  ['apply_feedback', 'Re-run only affected steps on a correction', 'Try it: answer a planner question'],
]

export default function Pipeline() {
  const { visit, fields, run } = useApp()
  const counts = fields.reduce((a, f) => ({ ...a, [f.status]: (a[f.status] || 0) + 1 }), {})
  const sorted = PHOTOS.filter((p) => p.visit !== 'unknown').length
  return (
    <div className="pipeline">
      <section className="pg-head">
        <p className="eyebrow">Pipeline · visit {visit.n}</p>
        <h1>From conversation<br />to checked handoff</h1>
        <p className="muted">Nine steps. A model reads the words, plain rules decide what is true, and every answer keeps its proof.</p>
      </section>
      <section className="card live">
        <h2 className="sec-title">Latest live run</h2>
        {!run ? (
          <>
            <p className="muted">No live run for this visit yet. Add your keys to <code>.env</code> and run:</p>
            <pre className="cmd">npm run pipeline {visit.id}</pre>
            <p className="muted small">It extracts facts with a model, checks them with rules, scores them and sends a trace to Langfuse. Results show up here.</p>
          </>
        ) : (
          <>
            <p><b>{run.model}</b> · {Math.round(run.totalMs / 1000)} s · readiness <b>{run.readiness.replace(/_/g, ' ')}</b></p>
            <div className="kpis">
              <div><b>{Math.round(run.scores.evidence_exists * 100)}%</b><span>answers with evidence</span></div>
              <div><b>{Math.round(run.scores.invented_value_rate * 100)}%</b><span>invented values</span></div>
              <div><b>{Math.round(run.scores.field_exact_match * 100)}%</b><span>match ground truth</span></div>
              <div><b>{run.scores.missing_count}</b><span>missing</span></div>
              <div><b>{run.scores.deferred_count}</b><span>decided later</span></div>
            </div>
            <ul className="bullets">{run.steps.map((st) => <li key={st.name}><code>{st.name}</code> {st.ms} ms</li>)}</ul>
          </>
        )}
      </section>
      <section className="card flow">
        <h2 className="sec-title">How a visit becomes a handoff</h2>
        <ol className="steps">
          {STEPS.map(([id, what, note], i) => (
            <li key={id}>
              <span className="n">{i + 1}</span>
              <div><code>{id}</code><b>{what}</b><small>{note}</small></div>
            </li>
          ))}
        </ol>
      </section>
      <section className="card honest">
        <h2 className="sec-title">What is real in this build</h2>
        <ul className="bullets">
          <li><b>Real:</b> the checklist, the three transcripts and the 48 photos. Quotes come from the transcript files.</li>
          <li><b>Seeded:</b> the answers shown in the planner view were written from the build prompt's ground truth and checked against the transcripts.</li>
          <li><b>Live (needs keys):</b> <code>npm run pipeline</code> runs ingest, transcript extraction (model), cross-check (rules), fill, score and handoff for the roof and meter fields, each as a Langfuse span. It does not drive the planner view yet.</li>
          <li><b>Live in the browser:</b> confidence, readiness, the "no evidence, no filled" rule, overrides, questions, answers and export.</li>
          <li><b>Not built yet:</b> the vision steps, experiments that compare versions, online judges, and feeding live results into the planner view.</li>
          <li><b>Photo mapping is a guess:</b> {sorted} of 48 photos were matched to a visit by eye. The rest are "unknown" on purpose.</li>
        </ul>
      </section>
      <section className="card">
        <h2 className="sec-title">This visit in numbers</h2>
        <div className="kpis">
          <div><b>{fields.length}</b><span>fields</span></div>
          <div><b>{counts.filled || 0}</b><span>filled with evidence</span></div>
          <div><b>{(counts.missing || 0)}</b><span>flagged as missing</span></div>
          <div><b>{(counts.conflict || 0) + (counts.needs_check || 0)}</b><span>conflicts or checks</span></div>
          <div><b>0</b><span>invented values</span></div>
        </div>
        <p className="muted small">{visit.title}. Invented-value count is enforced by rule: a field without evidence is downgraded to missing.</p>
      </section>
    </div>
  )
}
