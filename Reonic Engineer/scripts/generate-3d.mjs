#!/usr/bin/env node
// Turns one site photo into a textured 3D model (GLB) with Meshy's image-to-3D API.
// Usage: MESHY_API_KEY=... node scripts/generate-3d.mjs v2 [p11]
// The photo is uploaded to Meshy. Output: public/models/<visit>.glb
import fs from 'node:fs'
import path from 'node:path'

const DEFAULTS = { v1: 'p09', v2: 'p11', v3: 'p21' } // by-eye guesses, override with the second argument
const visit = process.argv[2]
const photo = process.argv[3] || DEFAULTS[visit]
const key = process.env.MESHY_API_KEY
if (!visit || !photo) { console.error('Usage: node scripts/generate-3d.mjs <v1|v2|v3> [photoId]'); process.exit(1) }
if (!key) { console.error('Set MESHY_API_KEY in your shell first. Never commit it.'); process.exit(1) }

const file = path.resolve('public/photos', `${photo}.jpg`)
const dataUri = `data:image/jpeg;base64,${fs.readFileSync(file).toString('base64')}`
const api = 'https://api.meshy.ai/openapi/v1/image-to-3d'
const headers = { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' }

const start = await fetch(api, { method: 'POST', headers, body: JSON.stringify({ image_url: dataUri, enable_pbr: true, should_texture: true, should_remesh: true, target_polycount: 60000 }) })
if (!start.ok) { console.error('Meshy refused the request:', start.status, await start.text()); process.exit(1) }
const { result: id } = await start.json()
console.log(`Task ${id} started for photo ${photo}. Waiting…`)

for (;;) {
  await new Promise((r) => setTimeout(r, 8000))
  const r = await (await fetch(`${api}/${id}`, { headers })).json()
  console.log(r.status, `${r.progress ?? 0}%`)
  if (r.status === 'SUCCEEDED') {
    const out = path.resolve('public/models', `${visit}.glb`)
    fs.writeFileSync(out, Buffer.from(await (await fetch(r.model_urls.glb)).arrayBuffer()))
    fs.writeFileSync(out.replace('.glb', '.json'), JSON.stringify({ photo, source: 'Meshy image-to-3D', at: new Date().toISOString() }))
    console.log('Saved', out)
    break
  }
  if (r.status === 'FAILED' || r.status === 'CANCELED') { console.error('Failed:', r.task_error); process.exit(1) }
}
