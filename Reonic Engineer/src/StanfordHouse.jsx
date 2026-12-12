import { Icon } from './icons'
import { useEffect, useRef, useState } from 'react'
import { useApp } from './store'
import { STATUS } from './engine'
import { Thumb } from './ui'
import { Viewer } from './stanford/viewer'
import { buildHouse } from './stanford/house'

const BASE = `${import.meta.env.BASE_URL}models/stanford/`
// Where the markers sit on this model (metres). Illustrative: the model is not the visited house.
const SPOTS = [
  { key: 'pitch', label: 'Pitch', pos: [0, 8.5, -1] },
  { key: 'tile', label: 'Tile', pos: [3.2, 6.8, 1.4] },
  { key: 'cover', label: 'Roof to cover', pos: [-3.2, 6.9, -3.3] },
  { key: 'cabnum', label: 'Cabinet', pos: [-6.1, 2.1, 4.6] },
  { key: 'meters', label: 'Meters', pos: [-6.1, 0.7, 2.6] },
  { key: 'scaffold', label: 'Scaffold', pos: [2.4, 0.4, 7.5] },
]

/** Point the camera for one of the views. */
function frame(viewer, house, view) {
  const xs = house.rooms.flatMap((r) => [r.x, r.x + r.w]), zs = house.rooms.flatMap((r) => [r.z, r.z + r.d])
  const centre = [(Math.min(...xs) + Math.max(...xs)) / 2, 1.4, (Math.min(...zs) + Math.max(...zs)) / 2]
  const size = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...zs) - Math.min(...zs)) / 2
  const floor = view === 'ground' || view === 'upstairs', level = view === 'upstairs' ? 1 : 0
  const walk = view === 'walk'
  viewer.setHouse(buildHouse(house, walk ? 'walk' : floor ? 'floor' : 'outside', level), {
    centre, size, indoors: walk, radius: size * 2.6, photoBase: BASE,
    lamps: walk ? house.rooms.filter((r) => r.level === level).slice(0, 12).map((r) => [r.x, r.z, r.x + r.w, r.z + r.d]) : [],
  })
  if (walk) {
    const room = house.rooms.find((r) => r.name === 'Living room') || house.rooms[0]
    viewer.mode = 'walk'
    viewer.eye = [room.x + room.w - 0.45 - centre[0], 1.6 - centre[1], room.z + room.d - 0.45 - centre[2]]
    viewer.yaw = Math.atan2(room.w * 0.7, room.d * 0.7)
    viewer.pitch = 0.14
    return
  }
  viewer.overview()
  viewer.yaw = view === 'back' ? Math.PI + 0.35 : 0.45
  viewer.pitch = floor ? 1.0 : view === 'top' ? 1.45 : 0.22
  viewer.distance = size * (floor ? 3.2 : view === 'top' ? 4.2 : 4.3)
}

export default function StanfordHouse({ onOpen }) {
  const { visit, fields, photos } = useApp()
  const canvas = useRef(null)
  const viewer = useRef(null)
  const spots = useRef({})
  const [house, setHouse] = useState(null)
  const [view, setView] = useState('front')
  const [spin, setSpin] = useState(false)
  const [error, setError] = useState('')
  const outside = ['front', 'back', 'top'].includes(view)

  useEffect(() => {
    let gone = false
    fetch(`${BASE}house.json`).then((r) => r.json()).then((h) => !gone && setHouse(h)).catch(() => !gone && setError('The house model could not be loaded.'))
    return () => { gone = true }
  }, [])

  useEffect(() => {
    const el = canvas.current
    const v = new Viewer(el)
    v.onFrame = () => SPOTS.forEach((s) => {
      const b = spots.current[s.key]
      if (!b) return
      const p = v.project(s.pos)
      b.style.opacity = p ? 1 : 0
      if (p) b.style.transform = `translate(${p[0]}px, ${p[1]}px) translate(-50%,-50%)`
    })
    viewer.current = v
    return () => { v.dead = true; v.clear(); viewer.current = null }
  }, [])

  useEffect(() => {
    if (!house || !viewer.current) return
    try { frame(viewer.current, house, view) } catch { setError('This browser cannot draw the 3D model (WebGL2 is needed).') }
  }, [house, view])
  useEffect(() => { if (viewer.current) viewer.current.spin = spin }, [spin])

  return (
    <div className="h3d">
      <div className="h3d-view">
        <canvas ref={canvas} className="stanford" aria-label="3D house model. Drag to turn, scroll to zoom." />
        {outside && SPOTS.map((s) => {
          const f = fields.find((x) => x.k === s.key)
          return (
            <button key={s.key} ref={(el) => (spots.current[s.key] = el)} className={`spot ${f ? STATUS[f.status].cls : 'na'}`} onClick={() => onOpen(s.key)} aria-label={`${s.label}: open evidence`}>
              <span className="spot-dot">{f ? <Icon n={STATUS[f.status].icon} /> : '•'}</span>
              <span className="spot-lbl">{s.label}{f?.value && ['pitch', 'tile'].includes(s.key) ? ` · ${String(f.value).slice(0, 22)}` : ''}</span>
            </button>
          )
        })}
        {error && <div className="h3d-hint">{error}</div>}
        <div className="h3d-tools">
          {[['front', 'Front'], ['back', 'Back'], ['top', 'Top'], ['ground', 'Ground floor'], ['upstairs', 'Upstairs'], ['walk', 'Walk inside']].map(([k, l]) => <button key={k} className={view === k ? 'on' : ''} onClick={() => setView(k)}>{l}</button>)}
          <button className={spin ? 'on' : ''} onClick={() => setSpin(!spin)}>⟳ Spin</button>
        </div>
      </div>
      <div className="h3d-legend">
        <span className="stand-in">Stand-in model (Stanford house), built from other photos. It is not this visit’s house: check shapes, sizes and marker places against the site photos.</span>
      </div>
      <div className="h3d-refs">
        <span className="muted small">Site photos of this visit</span>
        <div className="thumbs">{photos.filter((p) => ['cover', 'nocover', 'tile', 'scaffold'].includes(p.slot) && p.visit === visit.n).slice(0, 6).map((p) => <Thumb key={p.id} id={p.id} size="sm" />)}</div>
      </div>
    </div>
  )
}
