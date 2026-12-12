import { Icon } from './icons'
import { useEffect, useRef, useState } from 'react'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { useApp } from './store'
import { STATUS } from './engine'
import { Thumb } from './ui'
import StanfordHouse from './StanfordHouse'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'

const W = 6, D = 8, H = 3 // width (x), depth (z, ridge direction), wall height
const TILE_COLOR = { 'Frankfurt pan tile': '#55514f', Pantile: '#b4553a', 'Beaver tail': '#9a5a46' }

const mat = (c, o = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.85, ...o })
function box(w, h, d, c, x, y, z, parent, o = {}) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), c && c.isMaterial ? c : mat(c, o))
  m.position.set(x, y, z); m.castShadow = m.receiveShadow = true
  parent.add(m); return m
}
const rnd = (() => { let s = 7; return () => ((s = (s * 16807) % 2147483647) / 2147483647) })()

function canvasTex(w, h, draw, rx = 1, ry = 1) {
  const c = document.createElement('canvas'); c.width = w; c.height = h
  draw(c.getContext('2d'), w, h)
  const t = new THREE.CanvasTexture(c)
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(rx, ry); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4
  return t
}
function speckle(x, w, h, n, base, amt) {
  for (let i = 0; i < n; i++) { const v = (rnd() - 0.5) * amt; x.fillStyle = `rgba(${v > 0 ? 255 : 0},${v > 0 ? 255 : 0},${v > 0 ? 255 : 0},${Math.abs(v) / 255})`; x.fillRect(rnd() * w, rnd() * h, 2 + rnd() * 3, 2 + rnd() * 3) }
}
/** Roof tile textures. Colours are matched to the site photos. */
function tileTexture(kind, base, rx, ry) {
  return canvasTex(256, 256, (x, w, h) => {
    x.fillStyle = base; x.fillRect(0, 0, w, h)
    const rows = 10, rh = h / rows
    for (let r = 0; r < rows; r++) {
      if (kind === 'Beaver tail') {
        const cw = 26
        for (let c = -1; c < w / cw + 1; c++) {
          const cx = c * cw + (r % 2) * cw / 2
          x.fillStyle = `hsla(${12 + rnd() * 10},45%,${34 + rnd() * 10}%,1)`
          x.beginPath(); x.moveTo(cx, r * rh); x.lineTo(cx + cw, r * rh); x.arc(cx + cw / 2, r * rh + rh * 1.1, cw / 2, 0, Math.PI); x.closePath(); x.fill()
          x.strokeStyle = 'rgba(0,0,0,.35)'; x.lineWidth = 1.2; x.stroke()
        }
      } else {
        const period = kind === 'Pantile' ? 32 : 28
        for (let c = 0; c < w / period + 1; c++) {
          const g = x.createLinearGradient(c * period, 0, (c + 1) * period, 0)
          g.addColorStop(0, 'rgba(255,255,255,.18)'); g.addColorStop(0.45, 'rgba(255,255,255,0)'); g.addColorStop(0.5, 'rgba(0,0,0,.3)'); g.addColorStop(1, 'rgba(255,255,255,.08)')
          x.fillStyle = g; x.fillRect(c * period, r * rh, period, rh)
        }
        x.fillStyle = 'rgba(0,0,0,.45)'; x.fillRect(0, r * rh + rh - 2, w, 2.5)
      }
    }
    speckle(x, w, h, 900, base, 70)
    for (let i = 0; i < 40; i++) { x.fillStyle = 'rgba(70,95,45,.35)'; x.fillRect(rnd() * w, rnd() * h, 3 + rnd() * 6, 2 + rnd() * 3) } // moss
  }, rx, ry)
}
const stuccoTex = (base, rx = 3, ry = 2) => canvasTex(256, 256, (x, w, h) => { x.fillStyle = base; x.fillRect(0, 0, w, h); speckle(x, w, h, 2200, base, 60) }, rx, ry)
const grassTex = () => canvasTex(256, 256, (x, w, h) => {
  x.fillStyle = '#6f9a4a'; x.fillRect(0, 0, w, h)
  for (let i = 0; i < 3500; i++) { x.fillStyle = `hsl(${85 + rnd() * 25},${35 + rnd() * 20}%,${28 + rnd() * 22}%)`; x.fillRect(rnd() * w, rnd() * h, 2, 5 + rnd() * 5) }
}, 14, 14)
const pvTex = () => canvasTex(128, 192, (x, w, h) => {
  x.fillStyle = '#16294a'; x.fillRect(0, 0, w, h)
  x.strokeStyle = 'rgba(180,200,235,.55)'; x.lineWidth = 1
  for (let i = 1; i < 6; i++) { x.beginPath(); x.moveTo(i * w / 6, 0); x.lineTo(i * w / 6, h); x.stroke() }
  for (let j = 1; j < 10; j++) { x.beginPath(); x.moveTo(0, j * h / 10); x.lineTo(w, j * h / 10); x.stroke() }
  const g = x.createLinearGradient(0, 0, w, h); g.addColorStop(0, 'rgba(255,255,255,.18)'); g.addColorStop(0.5, 'rgba(255,255,255,0)'); x.fillStyle = g; x.fillRect(0, 0, w, h)
})

/** Hotspots per visit: position in the scene and the field they open. */
function hotspotsFor(visitId, pitch) {
  const rise = 3 * Math.tan((pitch * Math.PI) / 180)
  const top = H + rise
  const base = [
    { key: 'tile', label: 'Tile', pos: [3.2, H + rise * 0.45, 1.5] },
    { key: 'pitch', label: 'Pitch', pos: [0, top + 0.9, 0] },
    { key: 'cabnum', label: 'Cabinet', pos: [-1.5, 1.3, D / 2 + 0.3] },
    { key: 'meters', label: 'Meters', pos: [0.4, 0.3, D / 2 + 0.3] },
  ]
  if (visitId === 'v1') base.push({ key: 'nocover', label: 'Garage roof', pos: [-7, 3.1, 1.5] }, { key: 'scaffold', label: 'Scaffold', pos: [3.6, 0.2, -2.5] })
  if (visitId === 'v2') base.push({ key: 'cover', label: 'Solar thermal', pos: [-3, H + rise * 0.5, -1.5] }, { key: 'scaffold', label: 'Scaffold', pos: [0, 0.3, D / 2 + 2.4] })
  if (visitId === 'v3') base.push({ key: 'cover', label: 'Solar thermal', pos: [-3, H + rise * 0.5, 0] }, { key: 'replace', label: 'Cabinet', pos: [1.8, 1.4, D / 2 + 0.3] })
  return base
}

function window3(parent, x, y, z, side, w = 1, h = 1.1, shutter = true) {
  // side: 'z+' front, 'x+' east, 'x-' west. Builds frame, glass, sill and roller shutter box.
  const g = new THREE.Group(); g.position.set(x, y, z)
  if (side === 'x+') g.rotation.y = Math.PI / 2; if (side === 'x-') g.rotation.y = -Math.PI / 2
  box(w + 0.16, h + 0.16, 0.08, '#5b4030', 0, 0, 0.02, g)
  box(w, h, 0.06, new THREE.MeshStandardMaterial({ color: '#7e97a6', roughness: 0.15, metalness: 0.6 }), 0, 0, 0.06, g)
  box(0.04, h, 0.07, '#5b4030', 0, 0, 0.08, g); box(w, 0.04, 0.07, '#5b4030', 0, h * 0.15, 0.08, g)
  box(w + 0.3, 0.07, 0.22, '#c9c3b3', 0, -h / 2 - 0.1, 0.1, g)
  if (shutter) box(w + 0.16, 0.2, 0.16, '#d8d2c0', 0, h / 2 + 0.2, 0.06, g)
  parent.add(g)
}

function buildHouse(scene, visit, pitch, tileKind) {
  const v = visit.id
  const g = new THREE.Group(); scene.add(g)
  const p = (pitch * Math.PI) / 180
  const rise = 3 * Math.tan(p)
  const wallCol = v === 'v3' ? '#ddd3bd' : v === 'v2' ? '#e9e2cd' : '#eee9dc'
  const wallTex = stuccoTex(wallCol)
  const wallMat = new THREE.MeshStandardMaterial({ map: wallTex, roughness: 0.95 })

  box(W, H, D, wallMat, 0, H / 2, 0, g)
  box(W + 0.12, 0.5, D + 0.12, '#8e8f8c', 0, 0.25, 0, g)             // grey plinth
  box(W + 0.05, 0.06, D + 0.05, '#b8b4a8', 0, H / 2 + 0.02, 0, g)    // floor band

  // front (+z) wall: door and windows
  box(1.05, 2.1, 0.12, '#3f2a1c', 1.5, 1.05 + 0.1, D / 2 + 0.04, g)
  box(1.25, 0.1, 0.35, '#b8b4a8', 1.5, 0.2, D / 2 + 0.2, g)
  ;[-1.9, 0.0].forEach((x) => window3(g, x, 1.7, D / 2, 'z+'))
  ;[-1.9, 0.0, 1.5].forEach((x) => window3(g, x, 4.0 > H ? H - 0.1 : 3, D / 2, 'z+', 0.8, 0.6, false))
  // side walls windows
  ;[-2.4, 0.2, 2.4].forEach((z) => { window3(g, W / 2, 1.7, z, 'x+', 0.9, 1.1); window3(g, -W / 2, 1.7, z, 'x-', 0.9, 1.1) })

  // gable ends with window in the attic
  const tri = new THREE.Shape([new THREE.Vector2(-W / 2, 0), new THREE.Vector2(W / 2, 0), new THREE.Vector2(0, rise)])
  ;[D / 2, -D / 2].forEach((z) => {
    const m = new THREE.Mesh(new THREE.ShapeGeometry(tri), wallMat.clone()); m.material.side = THREE.DoubleSide; m.material.map = wallTex
    m.position.set(0, H, z); g.add(m)
    if (rise > 1.5) window3(g, 0, H + rise * 0.35, z, z > 0 ? 'z+' : 'z+', 0.8, 0.9, false)
  })
  // rear wall window rotated
  window3(g, 0, 1.7, -D / 2, 'z+', 0.9, 1.1)

  // roof faces
  const run = W / 2 + 0.35, L = Math.hypot(run, run * Math.tan(p))
  const baseCol = TILE_COLOR[tileKind] || '#6b6764'
  const faces = {}
  ;[1, -1].forEach((s) => {
    const face = new THREE.Group()
    face.position.set(s * (run / 2), H + rise - (run * Math.tan(p)) / 2 + 0.05, 0)
    face.rotation.z = -s * p
    face.userData.s = s
    const roofMat = new THREE.MeshStandardMaterial({ map: tileTexture(tileKind, baseCol, L / 1.6, (D + 0.6) / 1.6), roughness: 0.9 })
    const slab = new THREE.Mesh(new THREE.BoxGeometry(L, 0.14, D + 0.6), roofMat); slab.castShadow = slab.receiveShadow = true; face.add(slab)
    // fascia on both rakes and gutter at the eave
    ;[1, -1].forEach((e) => box(L, 0.2, 0.08, '#3a2a22', 0, -0.02, e * (D / 2 + 0.3), face))
    const gut = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, D + 0.5, 10), mat('#a3a8a9', { metalness: 0.5, roughness: 0.4 }))
    gut.rotation.x = Math.PI / 2; gut.position.set(s * (L / 2 - 0.02), -0.08, 0); face.add(gut)
    g.add(face); faces[s] = face
    // downpipe
    const dp = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, H - 0.1, 8), mat('#9aa0a2', { metalness: 0.5 }))
    dp.position.set(s * (W / 2 + 0.28), (H - 0.1) / 2 + 0.1, D / 2 - 0.4); dp.castShadow = true; g.add(dp)
  })

  const s_ = (face) => face.userData.s
  const addPV = (face, x0, x1, z0, z1) => {
    const pm = new THREE.MeshStandardMaterial({ map: pvTex(), roughness: 0.25, metalness: 0.35 })
    for (let x = x0; x < x1; x += 1.08) for (let z = z0; z < z1; z += 1.75) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.05, 1.65), pm)
      m.position.set(x * s_(face), 0.11, z); m.castShadow = true; face.add(m)
      const fr = new THREE.Mesh(new THREE.BoxGeometry(1.04, 0.03, 1.69), mat('#b9bfc4', { metalness: 0.6 })); fr.position.set(x * s_(face), 0.09, z); face.add(fr)
    }
  }
  const addThermal = (face, n, z0) => {
    const glass = new THREE.MeshStandardMaterial({ color: '#1d3558', roughness: 0.18, metalness: 0.5 })
    for (let i = 0; i < n; i++) {
      const z = z0 + i * 1.95
      box(1.05, 0.08, 1.85, '#aab0b4', -0.2 * s_(face), 0.13, z, face, { metalness: 0.6 })
      const m = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.05, 1.75), glass); m.position.set(-0.2 * s_(face), 0.18, z); face.add(m)
    }
    const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, n * 1.95, 8), mat('#b87333', { metalness: 0.8, roughness: 0.4 }))
    pipe.rotation.x = Math.PI / 2; pipe.position.set(0.45 * s_(face), 0.2, z0 + (n - 1) * 0.975); face.add(pipe)
  }
  const dormer = (face, z) => {
    const sg = s_(face), dg = new THREE.Group(); dg.position.set(0.45 * sg, 0.07, z); face.add(dg)
    box(1.0, 0.95, 1.2, wallMat, 0, 0.5, 0, dg)
    window3(dg, 0.52 * sg, 0.5, 0, sg > 0 ? 'x+' : 'x-', 0.6, 0.55, false)
    ;[1, -1].forEach((e) => { const r = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.09, 0.95), mat('#47403c')); r.position.set(0, 1.1, e * 0.36); r.rotation.x = e * -0.65; r.castShadow = true; dg.add(r) })
  }
  const skylight = (face, x, z) => { box(0.7, 0.05, 0.9, new THREE.MeshStandardMaterial({ color: '#7f9fb5', metalness: 0.5, roughness: 0.15 }), x * s_(face), 0.12, z, face); box(0.78, 0.04, 0.98, '#8d8f90', x * s_(face), 0.1, z, face) }
  const chimney = (x, z) => {
    const c = box(0.55, 1.4, 0.55, mat('#8a5b4b'), x, H + rise + 0.1, z, g)
    box(0.7, 0.1, 0.7, '#6e6a68', x, H + rise + 0.85, z, g)
    for (let i = 0; i < 6; i++) box(0.57, 0.015, 0.57, '#c9b8a8', x, H + rise - 0.4 + i * 0.25, z, g)
  }
  const tree = (x, z, sc = 1) => {
    const t = new THREE.Group(); t.position.set(x, 0, z); t.scale.setScalar(sc); g.add(t)
    const tr = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.3, 3, 8), mat('#5a4332')); tr.position.y = 1.5; tr.castShadow = true; t.add(tr)
    ;[[0, 4.2, 0, 1.9], [0.9, 3.6, 0.4, 1.4], [-0.9, 3.8, -0.3, 1.5], [0.2, 5.2, 0.2, 1.3]].forEach(([a, b, c, r]) => {
      const f = new THREE.Mesh(new THREE.IcosahedronGeometry(r, 1), new THREE.MeshStandardMaterial({ color: `hsl(${95 + rnd() * 25},38%,${26 + rnd() * 8}%)`, flatShading: true })); f.position.set(a, b, c); f.castShadow = true; t.add(f)
    })
  }
  const bush = (x, z, r = 0.6) => { const b = new THREE.Mesh(new THREE.IcosahedronGeometry(r, 1), new THREE.MeshStandardMaterial({ color: `hsl(${90 + rnd() * 30},40%,${24 + rnd() * 10}%)`, flatShading: true })); b.position.set(x, r * 0.8, z); b.scale.y = 0.8; b.castShadow = true; g.add(b) }
  const hedge = (x, z, len) => { for (let i = 0; i < len / 0.8; i++) bush(x, z - len / 2 + i * 0.8, 0.55) }
  const fence = (x1, z1, x2, z2) => {
    const n = Math.round(Math.hypot(x2 - x1, z2 - z1) / 0.9)
    for (let i = 0; i <= n; i++) box(0.06, 1.1, 0.06, '#8a6e4e', x1 + (x2 - x1) * i / n, 0.55, z1 + (z2 - z1) * i / n, g)
    const m = new THREE.Mesh(new THREE.BoxGeometry(Math.hypot(x2 - x1, z2 - z1), 0.08, 0.04), mat('#8a6e4e')); m.position.set((x1 + x2) / 2, 0.8, (z1 + z2) / 2); m.rotation.y = -Math.atan2(z2 - z1, x2 - x1); g.add(m)
  }

  if (v === 'v1') {
    ;[1, -1].forEach((s) => { addPV(faces[s], 0.5, 2.6, -3.6, 0.2); dormer(faces[s], 2.3); dormer(faces[s], -2.9); skylight(faces[s], -0.1, 0.9) })
    chimney(-0.3, -1.2)
    box(0.05, 1.6, 0.05, '#555', 0, H + rise + 0.8, 2.4, g); box(0.9, 0.04, 0.04, '#555', 0, H + rise + 1.3, 2.4, g) // antenna
    box(3, 2.4, 4.2, mat('#d9d3c3'), -7, 1.2, 1.5, g)
    const gr = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.16, 4.6), new THREE.MeshStandardMaterial({ map: canvasTex(128, 128, (x, w, h) => { x.fillStyle = '#9c9e96'; x.fillRect(0, 0, w, h); for (let i = 0; i < 12; i++) { x.fillStyle = i % 2 ? 'rgba(255,255,255,.2)' : 'rgba(0,0,0,.18)'; x.fillRect(i * 10.7, 0, 5, h) } speckle(x, w, h, 300, '', 50) }, 2, 2) })); gr.position.set(-7, 2.5, 1.5); g.add(gr)
    hedge(4.3, 0, 7); tree(-3.5, -8.5, 1.1); tree(8, -6, 1.3); fence(-9.5, 6.5, 9.5, 6.5)
  }
  if (v === 'v2') {
    addThermal(faces[-1], 2, -0.9); addPV(faces[-1], 1.0, 2.4, -3.6, 3.6)
    for (let i = 0; i < 4; i++) dormer(faces[1], -3 + i * 2)
    addPV(faces[1], -2.0, -0.9, -3.6, 3.6); skylight(faces[-1], -0.4, 2.6)
    chimney(0.3, -2.2); chimney(0.3, 2.6)
    box(3, 2.4, 4.2, mat('#d9d3c3'), 7, 1.2, 1.5, g); box(3.4, 0.16, 4.6, '#6a6764', 7, 2.5, 1.5, g)
    tree(-8, -4, 1.2); tree(9, -8, 1.4); bush(-4, 4.8); bush(-3.2, 4.9, 0.5); bush(4.2, 5, 0.7); fence(-10, 7.8, 10, 7.8)
  }
  if (v === 'v3') {
    addThermal(faces[-1], 3, -2.9); addPV(faces[1], 0.6, 2.4, -3.6, 3.6)
    dormer(faces[1], 0.2); chimney(0.3, 2.8)
    const dish = new THREE.Mesh(new THREE.SphereGeometry(0.5, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2.4), mat('#e7e7e7', { side: THREE.DoubleSide })); dish.position.set(-0.4, H + rise + 0.5, -2); dish.rotation.set(-0.9, 0.4, 0); g.add(dish)
    ;[-1, 1].forEach((s) => {
      const z = s * (D / 2 + 3.2)
      box(W, H, 6.2, wallMat, 0, H / 2, z, g)
      const nr = new THREE.Mesh(new THREE.BoxGeometry(W + 0.3, 0.2, 6.6), new THREE.MeshStandardMaterial({ map: tileTexture(tileKind, baseCol, 3, 4) })); nr.position.set(0, H + rise * 0.55, z); g.add(nr)
    })
    tree(7, -6, 1.2); bush(-2, 5.2); bush(3.4, 5.1, 0.55)
  }

  // meter cabinet on the front wall
  const cx = v === 'v3' ? 1.8 : -1.5
  const cab = box(0.95, 1.25, 0.2, '#efe6cc', cx, 1.3, D / 2 + 0.12, g); cab.material.emissive = new THREE.Color(0x225544); cab.material.emissiveIntensity = 0.3
  box(0.22, 0.32, 0.05, '#2d2d2d', cx, 1.5, D / 2 + 0.25, g)

  // path to the door
  box(1.2, 0.04, 4, '#b9b5ab', 1.5, 0.02, D / 2 + 2.2, g)

  // scaffold
  if (v !== 'v3') {
    const sx = v === 'v1' ? 3.8 : 0, sz = v === 'v1' ? 0 : D / 2 + 1.6
    for (let i = -3; i <= 3; i++) v === 'v1' ? box(0.06, 3.8, 0.06, '#d9852a', sx, 1.9, i * 1.2, g) : box(0.06, 3.8, 0.06, '#d9852a', i * 1.4, 1.9, sz, g)
    ;[1, 2.6].forEach((y) => v === 'v1' ? box(0.06, 0.06, 8.4, '#d9852a', sx, y, 0, g) : box(8.4, 0.06, 0.06, '#d9852a', 0, y, sz, g))
  }
  return rise
}


/** Visit 2 uses the Stanford house model; the other visits use the schematic house. */
export default function House3D(props) {
  const { visit } = useApp()
  return visit.id === 'v2' ? <StanfordHouse {...props} /> : <SchematicHouse {...props} />
}

function SchematicHouse({ onOpen }) {
  const { visit, fields, photos } = useApp()
  const host = useRef(null)
  const api = useRef({})
  const spotRefs = useRef({})
  const [auto, setAuto] = useState(false)
  const [hint, setHint] = useState(true)
  const [model, setModel] = useState(null) // generated model info, if a GLB exists

  const pitch = parseFloat((fields.find((f) => f.k === 'pitch') || {}).value) || 30
  const tile = (fields.find((f) => f.k === 'tile') || {}).value
    const spots = hotspotsFor(visit.id, pitch)

  useEffect(() => {
    const el = host.current
    const scene = new THREE.Scene()
    scene.background = canvasTex(8, 256, (x, w, h) => { const gr = x.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, '#8fb8dd'); gr.addColorStop(0.7, '#dfe9ef'); gr.addColorStop(1, '#eef0e8'); x.fillStyle = gr; x.fillRect(0, 0, w, h) })
    scene.fog = new THREE.Fog(0xdde6e6, 35, 80)
    const cam = new THREE.PerspectiveCamera(42, 1, 0.1, 100)
    cam.position.set(14, 8, 17)
    const r = new THREE.WebGLRenderer({ antialias: true })
    r.setPixelRatio(Math.min(devicePixelRatio, 2)); r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFSoftShadowMap; r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 1.05
    el.prepend(r.domElement)
    scene.add(new THREE.HemisphereLight(0xdfeaff, 0x8a9a78, 0.9))
    const sun = new THREE.DirectionalLight(0xffffff, 1.4); sun.position.set(10, 16, 11); sun.castShadow = true
    sun.shadow.mapSize.set(2048, 2048); sun.shadow.camera.far = 70; sun.shadow.camera.left = -18; sun.shadow.camera.right = 18; sun.shadow.camera.top = 18; sun.shadow.camera.bottom = -18
    scene.add(sun)
    const ground = new THREE.Mesh(new THREE.CircleGeometry(40, 48), new THREE.MeshStandardMaterial({ map: grassTex(), roughness: 1 })); ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; scene.add(ground)
    const road = new THREE.Mesh(new THREE.PlaneGeometry(80, 5), mat(0x55585a)); road.rotation.x = -Math.PI / 2; road.position.set(0, 0.012, D / 2 + 9.5); scene.add(road)
    const pave = new THREE.Mesh(new THREE.PlaneGeometry(80, 2), mat(0xa9a8a2)); pave.rotation.x = -Math.PI / 2; pave.position.set(0, 0.014, D / 2 + 6.2); scene.add(pave)
    let procedural = new THREE.Group(); const before = scene.children.length
    buildHouse(scene, visit, pitch, tile)
    const houseNodes = scene.children.slice(before)
    let cancelled = false
    fetch(`${import.meta.env.BASE_URL}models/${visit.id}.json`).then((r) => (r.ok && (r.headers.get('content-type') || '').includes('json') ? r.json() : null)).then((info) => {
      if (!info || cancelled) return
      new GLTFLoader().load(`${import.meta.env.BASE_URL}models/${visit.id}.glb`, (gltf) => {
        if (cancelled) return
        const m = gltf.scene
        const bb = new THREE.Box3().setFromObject(m), size = bb.getSize(new THREE.Vector3()), ctr = bb.getCenter(new THREE.Vector3())
        const k = 11 / Math.max(size.x, size.y, size.z)
        m.scale.setScalar(k); m.position.set(-ctr.x * k, -bb.min.y * k, -ctr.z * k)
        m.traverse((o) => { if (o.isMesh) { o.castShadow = o.receiveShadow = true } })
        houseNodes.forEach((n) => (n.visible = false)); scene.add(m)
        setModel(info)
      })
    }).catch(() => {})
    // compass
    const mk = (t, x, z) => { const c = document.createElement('canvas'); c.width = c.height = 64; const x2 = c.getContext('2d'); x2.fillStyle = '#18221e'; x2.font = 'bold 44px sans-serif'; x2.textAlign = 'center'; x2.fillText(t, 32, 48); const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c) })); s.position.set(x, 0.3, z); s.scale.set(1.4, 1.4, 1); scene.add(s) }
    mk('E', 9, -6); mk('W', -9, -6); mk('N', 0, -12)

    const ctl = new OrbitControls(cam, r.domElement)
    ctl.target.set(0, 3, 0); ctl.enableDamping = true; ctl.maxPolarAngle = Math.PI / 2.05; ctl.minDistance = 10; ctl.maxDistance = 44
    ctl.addEventListener('start', () => setHint(false))
    const resize = () => { const w = el.clientWidth, h = el.clientHeight; r.setSize(w, h); cam.aspect = w / h; cam.updateProjectionMatrix() }
    const ro = new ResizeObserver(resize); ro.observe(el); resize()
    api.current = { ctl, cam, scene }
    const v3 = new THREE.Vector3()
    let raf
    const loop = () => {
      raf = requestAnimationFrame(loop)
      ctl.update()
      spots.forEach((s) => {
        const b = spotRefs.current[s.key + s.label]; if (!b) return
        v3.set(...s.pos).project(cam)
        b.style.transform = `translate(${(v3.x * 0.5 + 0.5) * el.clientWidth}px, ${(-v3.y * 0.5 + 0.5) * el.clientHeight}px) translate(-50%,-50%)`
        b.style.opacity = v3.z < 1 ? 1 : 0
      })
      r.render(scene, cam)
    }
    loop()
    return () => {
      cancelled = true; setModel(null); cancelAnimationFrame(raf); ro.disconnect(); ctl.dispose(); r.dispose()
      scene.traverse((o) => { if (o.geometry) o.geometry.dispose() })
      el.removeChild(r.domElement)
    }
  }, [visit.id, pitch, tile])

  useEffect(() => { if (api.current.ctl) { api.current.ctl.autoRotate = auto; api.current.ctl.autoRotateSpeed = 1.6 } }, [auto, visit.id])

  const view = (x, y, z) => { const { cam, ctl } = api.current; cam.position.set(x, y, z); ctl.target.set(0, 3, 0); ctl.update() }

  return (
    <div className="h3d">
      <div className="h3d-view" ref={host}>
        {!model && spots.map((s) => {
          const f = fields.find((x) => x.k === s.key)
          const cls = f ? STATUS[f.status].cls : 'na'
          return (
            <button key={s.key + s.label} ref={(el) => (spotRefs.current[s.key + s.label] = el)} className={`spot ${cls}`} onClick={() => onOpen(s.key)} aria-label={`${s.label}: open evidence`}>
              <span className="spot-dot">{f ? <Icon n={STATUS[f.status].icon} /> : '•'}</span>
              <span className="spot-lbl">{s.label}{f && f.value && ['pitch', 'tile'].includes(s.key) ? ` · ${String(f.value).slice(0, 22)}` : ''}</span>
            </button>
          )
        })}
        {model && (
          <div className="h3d-ai">
            AI model generated from photo {model.photo}
            <span>{['tile', 'pitch', 'cabnum', 'meters'].map((k) => { const f = fields.find((x) => x.k === k); return f ? <button key={k} onClick={() => onOpen(k)}>{f.label}</button> : null })}</span>
          </div>
        )}
        {hint && <div className="h3d-hint">Drag to rotate · scroll to zoom · tap a marker for proof</div>}
        <div className="h3d-tools">
          <button onClick={() => view(14, 8, 17)}><Icon n="home" />Front</button>
          <button onClick={() => view(19, 6, 0.1)}><Icon n="home" />East</button>
          <button onClick={() => view(-19, 6, 0.1)}><Icon n="home" />West</button>
          <button onClick={() => view(0.1, 24, 0.5)}><Icon n="up" />Top</button>
          <button className={auto ? 'on' : ''} onClick={() => setAuto(!auto)}><Icon n="refresh" />Spin</button>
        </div>
      </div>
      <div className="h3d-legend">
        <span><i style={{ background: '#1b3a63' }} />PV area</span>
        <span><i style={{ background: '#2a5d9c' }} />Solar thermal</span>
        <span><i style={{ background: '#8c8a88' }} />Left uncovered</span>
        <span><i style={{ background: '#e08a1e' }} />Scaffold</span>
        <span className="muted">{model ? 'Generated by AI from one photo. Hidden sides are guessed.' : 'Schematic model, not to scale. Roof angle follows the pitch.'}</span>
      </div>
      <div className="h3d-refs">
        <span className="muted small">Site photos for comparison</span>
        <div className="thumbs">{photos.filter((p) => ['cover', 'nocover', 'tile', 'scaffold'].includes(p.slot) && p.visit === visit.n).slice(0, 6).map((p) => <Thumb key={p.id} id={p.id} size="sm" />)}</div>
      </div>
    </div>
  )
}
