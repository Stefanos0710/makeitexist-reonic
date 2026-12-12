#!/usr/bin/env node
// Creates the Langfuse dataset "site-visit-ground-truth" from the build prompt's ground truth.
import 'dotenv/config'
import { GROUND_TRUTH } from './groundtruth.mjs'
const base = process.env.LANGFUSE_BASE_URL || 'https://cloud.langfuse.com'
const auth = 'Basic ' + Buffer.from(`${process.env.LANGFUSE_PUBLIC_KEY}:${process.env.LANGFUSE_SECRET_KEY}`).toString('base64')
const call = async (path, body) => { const r = await fetch(base + path, { method: 'POST', headers: { Authorization: auth, 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); if (!r.ok) throw new Error(`${path} ${r.status} ${await r.text()}`); return r.json() }
await call('/api/public/datasets', { name: 'site-visit-ground-truth', description: 'Seeded ground truth for the three visits. Real data, not synthetic.' })
for (const [id, expected] of Object.entries(GROUND_TRUTH)) {
  await call('/api/public/dataset-items', { datasetName: 'site-visit-ground-truth', id: `visit-${id}`, input: { visit: id }, expectedOutput: expected, metadata: { synthetic: false } })
  console.log('added', id)
}
