import { Icon } from './icons'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useApp } from './store'
import { trustOf } from './trust'

const Speech = typeof window !== 'undefined' && (window.SpeechRecognition || window.webkitSpeechRecognition)
const BLOCKS = '[data-ask], .fc, .ex-stage, .miss-row, .risk, .al-row, .al-detail, .io-block, .row-s, .how, .banner, .card, section, article, li, tr'
const post = (url, body) => fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then((r) => r.json())

function useVoice(onText) {
  const [on, setOn] = useState(false)
  const [error, setError] = useState('')
  const rec = useRef(null)
  const stop = useCallback(() => rec.current?.stop(), [])
  useEffect(() => () => rec.current?.abort(), [])
  const start = () => {
    if (!Speech) return setError('Voice input is not available in this browser. Open the page in Chrome, or type.')
    const r = new Speech()
    r.lang = navigator.language?.startsWith('de') ? 'de-DE' : 'en-US'; r.interimResults = true; r.continuous = false
    r.onresult = (e) => onText([...e.results].map((x) => x[0].transcript).join(' '))
    r.onerror = (e) => setError(e.error === 'not-allowed' ? 'The microphone is blocked. Allow it in the browser, or type.' : 'Voice input did not work here. Try Chrome, or type.')
    r.onend = () => setOn(false)
    rec.current = r; setError(''); setOn(true)
    try { r.start() } catch { setOn(false) }
  }
  return { on, error, start, stop }
}

/** "Ask why": switch it on, click anything, and ask the assistant about it by voice or typing. */
export default function CommentLayer({ page, pins = true, subject }) {
  const app = useApp()
  const { fields, run } = app
  // On a consultant visit the server builds the record itself; on visits 1-3 the screen sends the checklist.
  const visit = subject ? { id: subject.id, label: subject.name } : { id: app.visit.id, label: app.visit.site }
  const [mode, setMode] = useState(false)
  const [list, setList] = useState([])
  const [open, setOpen] = useState(null)
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const voice = useVoice(setText)
  const end = useRef(null)

  useEffect(() => { fetch('/api/comments').then((r) => r.json()).then((x) => Array.isArray(x) && setList(x)).catch(() => {}) }, [])
  useEffect(() => { document.body.classList.toggle('asking', mode); return () => document.body.classList.remove('asking') }, [mode])
  useEffect(() => { end.current?.scrollIntoView({ block: 'nearest' }) }, [open, busy])

  useEffect(() => {
    if (!mode) return
    const pick = (e) => {
      if (e.target.closest('.ask-ui')) return
      e.preventDefault(); e.stopPropagation()
      const el = e.target.closest(BLOCKS) || e.target
      const label = el.dataset?.ask || el.querySelector('h1,h2,h3,b,.fc-label')?.innerText || el.innerText.split('\n')[0]
      setOpen({
        id: `c${Date.now()}`, visitId: visit.id, page, label: (label || 'This part').slice(0, 70),
        screen: el.innerText.replace(/\n{2,}/g, '\n').slice(0, 1500),
        x: e.pageX / document.documentElement.scrollWidth, y: e.pageY, messages: [],
      })
      setText(''); setMode(false)
    }
    const esc = (e) => e.key === 'Escape' && setMode(false)
    document.addEventListener('click', pick, true); document.addEventListener('keydown', esc)
    return () => { document.removeEventListener('click', pick, true); document.removeEventListener('keydown', esc) }
  }, [mode, page, visit.id])

  const changed = () => window.dispatchEvent(new Event('svc-comments-changed'))
  const save = (c) => { setList((l) => [...l.filter((x) => x.id !== c.id), c]); post('/api/comments', c).then(changed).catch(() => {}) }
  const remove = (c) => { setList((l) => l.filter((x) => x.id !== c.id)); post('/api/comments', { id: c.id, remove: true }).then(changed).catch(() => {}); setOpen(null) }

  // The sidebar starts new chats and reopens old ones.
  useEffect(() => {
    const reopen = (e) => { setOpen(e.detail); setText(''); setMode(false) }
    const fresh = () => {
      const main = document.querySelector('.split-r') || document.querySelector('main')
      setOpen({ id: `c${Date.now()}`, visitId: visit.id, page, label: visit.label, screen: (main?.innerText || '').slice(0, 1500), messages: [] })
      setText(''); setMode(false)
    }
    window.addEventListener('svc-open-chat', reopen); window.addEventListener('svc-new-chat', fresh)
    // A chat picked in the sidebar before this screen was open.
    if (window.__pendingChat?.visitId === visit.id) { reopen({ detail: window.__pendingChat }); window.__pendingChat = null }
    return () => { window.removeEventListener('svc-open-chat', reopen); window.removeEventListener('svc-new-chat', fresh) }
  }, [visit.id, visit.label, page])

  const send = async (q) => {
    const question = (q ?? text).trim()
    if (!question || busy) return
    voice.stop()
    const asked = { ...open, messages: [...open.messages, { role: 'user', text: question }] }
    setOpen(asked); setText(''); setBusy(true)
    const checklist = subject ? undefined : fields.map((f) => { const t = trustOf(f, run); return { label: f.label, value: f.value, status: f.status, reasons: f.reasons, howMuchToTrust: t.label, note: t.why.join(' ') } })
    let reply, note = false
    try {
      const r = await post('/api/ask', { visitId: asked.visitId, screen: asked.screen, question, history: open.messages.filter((m) => !m.note), checklist })
      if (r.configured === false) { reply = 'The assistant is not switched on yet. Add an OpenAI key as OPENAI_API_KEY in the .env file, then ask again.'; note = true }
      else if (r.error) { reply = r.error; note = true }
      else reply = r.answer
    } catch { reply = 'Could not reach the assistant. Is the app still running?'; note = true }
    const done = { ...asked, messages: [...asked.messages, { role: 'assistant', text: reply, note }] }
    setOpen((cur) => (cur?.id === done.id ? done : cur)); setBusy(false)
    save(done)
  }

  const here = list.filter((c) => c.visitId === visit.id && c.page === page && c.x != null)
  return (
    <div className="ask-ui">
      <button className={`ask-btn ${mode ? 'on' : ''}`} onClick={() => { setMode(!mode); setOpen(null) }} aria-pressed={mode}>
        {mode ? <><Icon n="close" />Click what you mean (Esc)</> : <><img className="ask-ico" src="/cursor-ask.svg" alt="" />Ask why</>}{!mode && here.length > 0 && <i>{here.length}</i>}
      </button>
      {pins && here.map((c, i) => <button key={c.id} className="pin" style={{ left: `${c.x * 100}%`, top: c.y }} title={c.label} onClick={() => { setOpen(c); setText('') }}>{i + 1}</button>)}
      {open && (
        <aside className="chat-panel" role="dialog" aria-label="Ask the assistant">
          <header><div><p className="eyebrow">Ask about</p><h3>{open.label}</h3></div><button className="icon-btn" onClick={() => setOpen(null)} aria-label="Close"><Icon n="close" /></button></header>
          <div className="chat-msgs">
            {open.messages.length === 0 && (
              <div className="chat-start">
                <p className="muted">Ask why this is so. Speak or type.</p>
                {['Why was this decided?', 'What is this based on?', 'What should I check on site?'].map((s) => <button key={s} onClick={() => send(s)}>{s}</button>)}
              </div>
            )}
            {open.messages.map((m, i) => <p key={i} className={`bubble ${m.role} ${m.note ? 'note' : ''}`}>{m.text}</p>)}
            {busy && <p className="bubble assistant">Looking at the record…</p>}
            <span ref={end} />
          </div>
          {voice.error && <p className="chat-err">{voice.error}</p>}
          <form className="chat-in" onSubmit={(e) => { e.preventDefault(); send() }}>
            <button type="button" className={`mic ${voice.on ? 'on' : ''}`} onClick={voice.on ? voice.stop : voice.start} aria-label={voice.on ? 'Stop listening' : 'Speak your question'}><Icon n="mic" /></button>
            <input value={text} onChange={(e) => setText(e.target.value)} placeholder={voice.on ? 'Listening…' : 'Your question'} aria-label="Your question" />
            <button className="btn primary sm" disabled={!text.trim() || busy}><Icon n="send" />Ask</button>
          </form>
          <p className="chat-foot">Answers come from OpenAI (GPT-4.1 mini) using this visit’s record. Voice is turned into text by your browser’s speech service.{open.messages.length > 0 && <button className="link small" onClick={() => remove(open)}>Delete</button>}</p>
        </aside>
      )}
    </div>
  )
}
