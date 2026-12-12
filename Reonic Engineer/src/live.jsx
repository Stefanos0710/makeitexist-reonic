import { useEffect, useState } from 'react'

/** Reads a live Langfuse view now and every `every` ms while the window is visible. */
export function useLive(url, every = 30000) {
  const [state, setState] = useState({ url: null, data: null, error: null })
  useEffect(() => {
    if (!url) return
    let on = true
    const load = () => !document.hidden && fetch(url)
      .then(async (r) => { const j = await r.json(); if (!r.ok || j.error) throw new Error(j.error || 'Could not read Langfuse'); return j })
      .then((data) => on && setState({ url, data, error: null }))
      .catch((e) => on && setState((s) => ({ url, data: s.url === url ? s.data : null, error: e.message })))
    load()
    const t = setInterval(load, every)
    document.addEventListener('visibilitychange', load)
    return () => { on = false; clearInterval(t); document.removeEventListener('visibilitychange', load) }
  }, [url, every])
  return state.url === url ? state : { data: null, error: null }
}

export function LiveBadge({ live }) {
  const at = live.data && new Date(live.data.fetchedAt).toLocaleTimeString()
  const tone = live.error ? 'off' : at ? 'on' : 'wait'
  return (
    <p className={`lf-live ${tone}`} role="status">
      <i aria-hidden />
      {live.error ? `${live.error}. Showing ${at ? `what was read at ${at}` : 'the saved copy'}.` : at ? `Live from Langfuse · read at ${at}` : 'Reading Langfuse…'}
    </p>
  )
}
