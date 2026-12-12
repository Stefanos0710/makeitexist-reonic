// Loads an agent skill from Langfuse (through its MCP server), with the file in skills/ as the fallback.
import fs from 'node:fs'

export async function loadSkill(name, { baseUrl, publicKey, secretKey }) {
  const local = () => ({ name, source: 'file', version: null, text: fs.readFileSync(`skills/${name}/SKILL.md`, 'utf8') })
  if (!publicKey || !secretKey) return local()
  const rpc = async (tool, args) => {
    const r = await fetch(`${baseUrl}/api/public/mcp`, {
      method: 'POST', signal: AbortSignal.timeout(20000),
      headers: { Authorization: `Basic ${Buffer.from(`${publicKey}:${secretKey}`).toString('base64')}`, 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: tool, arguments: args } }),
    })
    const body = await r.text()
    const json = JSON.parse(/^(event|data)/.test(body) ? body.split('\n').filter((l) => l.startsWith('data:')).at(-1).slice(5) : body)
    if (!r.ok || json.error || json.result?.isError) throw new Error(`${tool} failed (${r.status})`)
    return json.result.content.map((c) => c.text || '').join('')
  }
  try {
    const meta = JSON.parse(await rpc('getSkill', { name }))
    const version = meta.version ?? meta.skill?.version
    const raw = await rpc('loadSkill', { name, ...(version ? { version } : {}) })
    let text = raw
    try { const j = JSON.parse(raw); text = j.content ?? j.skillMd ?? j.text ?? raw } catch { /* already plain text */ }
    if (!text.includes('# ')) throw new Error('unexpected skill content')
    return { name, source: 'langfuse', version: version ?? null, text }
  } catch (e) {
    console.warn(`Skill ${name}: using the local file (${e.message})`)
    return local()
  }
}
