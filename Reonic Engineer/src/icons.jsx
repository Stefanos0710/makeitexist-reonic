// The portal's icons: one thick-line set drawn on a 24 grid. Colour follows the text around it.
const c = (cx, cy, r) => `M${cx - r} ${cy}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0`
const P = {
  home: 'M3 11l9-8 9 8M5 10v10h5v-6h4v6h5V10',
  bulb: 'M9 18h6M10 21h4M12 3a6 6 0 0 0-4 10.500c.800.700 1 1.500 1 2.500h6c0-1 .200-1.800 1-2.500A6 6 0 0 0 12 3',
  list: 'M9 6h11M12 12h8M12 18h8M4 6h.010M7 12h.010M7 18h.010',
  shield: 'M12 3l8 3v6c0 5-3.500 8-8 9-4.500-1-8-4-8-9V6zM8.500 12l2.500 2.500 4.500-5',
  file: 'M6 3h8l5 5v13H6zM14 3v5h5M9 13h7M9 17h7',
  plus: 'M12 5v14M5 12h14',
  menu: 'M4 6h16M4 12h16M4 18h16',
  panel: 'M4 4h16v16H4zM10 4v16',
  close: 'M6 6l12 12M18 6L6 18',
  check: 'M4 12.500l5 5L20 6.500',
  checkCircle: `${c(12, 12, 9)}M8 12.500l3 3 5-6`,
  stop: `${c(12, 12, 9)}M7.500 12h9`,
  alert: 'M12 4l9.500 16h-19zM12 10v4M12 17h.010',
  info: `${c(12, 12, 9)}M12 11v5M12 8h.010`,
  question: `${c(12, 12, 9)}M9.500 9.500a2.500 2.500 0 1 1 3.500 2.300c-.700.300-1 .900-1 1.700M12 17h.010`,
  eye: `M2 12s3.500-7 10-7 10 7 10 7-3.500 7-10 7-10-7-10-7z${c(12, 12, 3)}`,
  edit: 'M4 20h4l11-11-4-4L4 16zM13.500 6.500l4 4',
  chat: 'M4 5h16v11H9l-5 4z',
  send: 'M21 3L3 10.500l7 3 3 7zM10 13.500L21 3',
  arrow: 'M5 12h14M13 6l6 6-6 6',
  down: 'M12 5v14M6 13l6 6 6-6',
  up: 'M12 19V5M6 11l6-6 6 6',
  external: 'M14 4h6v6M20 4l-9 9M18 14v6H4V6h6',
  clock: `${c(12, 12, 9)}M12 7v5l3.500 2`,
  swap: 'M7 8h13M16 4l4 4-4 4M17 16H4M8 12l-4 4 4 4',
  minus: 'M5 12h14',
  ban: `${c(12, 12, 9)}M6 6l12 12`,
  camera: `M3 8h4l2-3h6l2 3h4v12H3z${c(12, 13.5, 3.5)}`,
  steps: 'M4 20h4v-5h4v-5h4V5h4',
  spark: 'M12 3l2.200 6.800L21 12l-6.800 2.200L12 21l-2.200-6.800L3 12l6.800-2.200z',
  coins: `${c(12, 6, 3)}M5 12c0 2 3 3 7 3s7-1 7-3M5 17c0 2 3 3 7 3s7-1 7-3`,
  search: `${c(10.5, 10.5, 6.5)}M16 16l5 5`,
  user: `${c(12, 8, 4)}M4 21c0-4 4-6 8-6s8 2 8 6`,
  note: 'M5 4h14v16H5zM9 9h6M9 13h6M9 17h3',
  upload: 'M12 15V4M7 9l5-5 5 5M5 15v5h14v-5',
  refresh: 'M20 11a8 8 0 1 0-2.300 6M20 5v6h-6',
  mic: 'M9 6a3 3 0 0 1 6 0v5a3 3 0 0 1-6 0zM5 11a7 7 0 0 0 14 0M12 18v3',
}

export function Icon({ n, size }) {
  if (!P[n]) return null
  return (
    <svg className="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.800" strokeLinecap="round" strokeLinejoin="round" style={size ? { width: size, height: size } : undefined} aria-hidden="true">
      <path d={P[n]} />
    </svg>
  )
}
