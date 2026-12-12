// Animated illustrations for the capture guide. Pure SVG + CSS keyframes (see guide.css).
const Frame = ({ x, y, w, h }) => (
  <g className="vf" transform={`translate(${x} ${y})`}>
    <path d={`M0 18V0h18M${w - 18} 0h18v18M${w} ${h - 18}v18h-18M18 ${h}H0v-18`} />
  </g>
)
const Phone = ({ x, y, cls = '' }) => (
  <g className={`phone ${cls}`} transform={`translate(${x} ${y})`}>
    <rect width="34" height="58" rx="7" fill="#f6f3ec" /><rect x="4" y="6" width="26" height="40" rx="3" fill="#14161a" />
    <circle cx="17" cy="52" r="2.5" fill="#bdb8ab" /><circle className="lens" cx="17" cy="26" r="6" fill="#ef7d2d" />
  </g>
)
const Flash = () => <rect className="flash" x="0" y="0" width="400" height="260" fill="#fff" />

const House = () => (
  <g>
    <rect x="95" y="150" width="210" height="80" fill="#d9d4c7" />
    <polygon points="75,152 200,72 325,152" fill="#4a4e57" />
    <rect x="120" y="172" width="34" height="34" fill="#3b4a5c" /><rect x="246" y="172" width="34" height="34" fill="#3b4a5c" />
    <rect x="182" y="180" width="36" height="50" fill="#8a5a3a" />
    <rect x="258" y="94" width="16" height="30" fill="#8d8478" />
  </g>
)

const SCENES = {
  roof: () => (<g><House /><Frame x={60} y={58} w={280} h={110} /><g className="back"><Phone x={28} y={168} /></g><text className="hint" x="200" y="252" textAnchor="middle">Step back until the whole roof fits</text><Flash /></g>),
  nocover: () => (
    <g><House />
      <rect x="318" y="140" width="64" height="90" fill="#a8a294" /><polygon points="312,142 350,112 388,142" fill="#8a847a" />
      {[0, 1, 2, 3, 4].map((i) => <line key={i} x1={322 + i * 12} y1="124" x2={322 + i * 12} y2="142" stroke="#c9c4b8" strokeWidth="2" />)}
      <g className="pop x1"><circle cx="350" cy="96" r="15" fill="#d8344f" /><path d="M343 89l14 14M357 89l-14 14" stroke="#fff" strokeWidth="3" strokeLinecap="round" /></g>
      <g className="pop x2"><circle cx="200" cy="52" r="15" fill="#22a877" /><path d="M192 52l6 6 11-12" stroke="#fff" strokeWidth="3" fill="none" strokeLinecap="round" /></g>
      <Frame x={304} y={96} w={90} h={96} /><text className="hint" x="200" y="252" textAnchor="middle">Photograph what stays uncovered, and say why</text><Flash />
    </g>),
  tile: () => (
    <g>
      <rect x="40" y="30" width="320" height="190" rx="16" fill="#3a3e46" />
      {[0, 1, 2, 3, 4].map((r) => [0, 1, 2, 3, 4, 5].map((c) => <rect key={r + '-' + c} x={56 + c * 50 + (r % 2) * 25} y={44 + r * 36} width="46" height="40" rx="10" fill={r % 2 ? '#5b5f69' : '#6a6e78'} stroke="#2a2d33" strokeWidth="2" />))}
      <circle className="lens-move" cx="200" cy="125" r="52" fill="rgba(239,125,45,.14)" stroke="#ef7d2d" strokeWidth="3" /><Frame x={110} y={70} w={180} h={110} />
      <text className="hint" x="200" y="248" textAnchor="middle">Sharp, edges and overlap visible</text><Flash />
    </g>),
  scaffold: () => (
    <g>
      <rect x="40" y="40" width="80" height="180" fill="#d9d4c7" /><rect x="52" y="70" width="26" height="34" fill="#3b4a5c" /><rect x="52" y="130" width="26" height="34" fill="#3b4a5c" />
      {[0, 1, 2, 3].map((i) => <circle key={i} cx={300 + (i % 2) * 40} cy={70 + i * 36} r="30" fill="#4f7a49" />)}
      <rect x="120" y="205" width="180" height="14" fill="#c9c4b8" rx="3" />
      <line className="tape" x1="120" y1="190" x2="300" y2="190" stroke="#f0b429" strokeWidth="7" strokeLinecap="round" />
      <g className="pop x1"><rect x="168" y="150" width="84" height="28" rx="14" fill="#14161a" /><text x="210" y="169" textAnchor="middle" fill="#fff" fontSize="14" fontWeight="600">150 cm</text></g>
      <text className="hint" x="200" y="248" textAnchor="middle">Tape from wall to hedge, say the number</text>
    </g>),
  cabinet: () => (
    <g>
      <rect x="110" y="30" width="180" height="200" rx="8" fill="#b9b3a4" />
      <rect x="122" y="42" width="156" height="176" rx="4" fill="#2a2d33" />
      <circle cx="160" cy="98" r="24" fill="#f6f3ec" /><circle className="disc" cx="160" cy="98" r="14" fill="none" stroke="#ef7d2d" strokeWidth="3" strokeDasharray="12 8" />
      <rect x="205" y="76" width="54" height="44" rx="5" fill="#14161a" stroke="#ef7d2d" /><text x="232" y="103" textAnchor="middle" fill="#ef7d2d" fontSize="12">kWh</text>
      {[0, 1, 2, 3, 4].map((i) => <rect key={i} x={132 + i * 28} y="150" width="20" height="48" rx="4" fill="#d9d4c7" />)}
      <g className="tag"><rect x="124" y="204" width="86" height="20" rx="10" fill="#ef7d2d" /><text x="167" y="218" textAnchor="middle" fill="#fff" fontSize="11" fontWeight="600">Cabinet no. 4711</text></g>
      <rect className="door" x="110" y="30" width="180" height="200" rx="8" fill="#cfc9ba" stroke="#a49e90" strokeWidth="2" />
      <Frame x={96} y={18} w={208} h={224} /><Flash />
    </g>),
  m180: () => (
    <g>
      <rect x="70" y="60" width="260" height="130" rx="14" fill="#cfc9ba" />
      <rect x="92" y="82" width="216" height="62" rx="6" fill="#14161a" />
      <text x="200" y="125" textAnchor="middle" fill="#ff5a4d" fontSize="30" fontFamily="monospace" fontWeight="700">1.8.0 48312.7</text>
      <rect className="glare" x="80" y="82" width="46" height="62" fill="rgba(255,255,255,.55)" transform="skewX(-18)" />
      <Frame x={80} y={72} w={240} h={82} />
      <g className="tilt"><Phone x={340} y={170} /></g>
      <text className="hint" x="200" y="252" textAnchor="middle">Tilt slightly: the glare slides off</text><Flash />
    </g>),
  m280: () => (
    <g>
      <circle cx="150" cy="120" r="64" fill="#f6f3ec" /><circle cx="150" cy="120" r="50" fill="#e4dfd2" />
      <rect x="132" y="108" width="36" height="22" rx="3" fill="#14161a" /><text x="150" y="124" textAnchor="middle" fill="#ff5a4d" fontSize="10" fontFamily="monospace">2.8.0</text>
      <line className="needle" x1="150" y1="120" x2="150" y2="76" stroke="#ef7d2d" strokeWidth="4" strokeLinecap="round" />
      <rect x="250" y="84" width="96" height="64" rx="10" fill="#14161a" />
      <text x="298" y="112" textAnchor="middle" fill="#f6f3ec" fontSize="12">Press to scroll</text>
      <circle className="press" cx="298" cy="132" r="9" fill="#ef7d2d" />
      <text className="hint" x="200" y="228" textAnchor="middle">No 2.8.0 on the meter? Say it out loud</text>
    </g>),
  box: () => (
    <g>
      <rect x="110" y="50" width="180" height="170" rx="8" fill="#9aa0a8" />
      <rect x="124" y="64" width="152" height="142" rx="4" fill="#2a2d33" />
      {[0, 1, 2].map((i) => <rect key={i} x={134 + i * 48} y="78" width="40" height="70" rx="5" fill="#d9d4c7" />)}
      <text x="200" y="182" textAnchor="middle" fill="#ffd2ae" fontSize="18" fontWeight="700">3 x 35 A</text>
      <rect className="door" x="110" y="50" width="180" height="170" rx="8" fill="#b4bac2" stroke="#8c929a" strokeWidth="2" />
      <Frame x={100} y={40} w={200} h={190} /><Flash />
    </g>),
  talk: () => (
    <g>
      {[['Who owns the house?', 40, 36, 'a1'], ['Heritage-listed?', 150, 90, 'a2'], ['§14a module 1?', 40, 144, 'a3']].map(([t, x, y, c]) => (
        <g key={t} className={`bub ${c}`}><rect x={x} y={y} width="190" height="38" rx="19" fill="#f6f3ec" /><text x={x + 95} y={y + 24} textAnchor="middle" fill="#14161a" fontSize="14">{t}</text></g>
      ))}
      {[['Yes, I live here', 170, 62, 'b1'], ['No', 270, 116, 'b2'], ['Yes, module 1', 170, 170, 'b3']].map(([t, x, y, c]) => (
        <g key={t} className={`bub ${c}`}><rect x={x} y={y} width={t.length * 8 + 28} height="34" rx="17" fill="#ef7d2d" /><text x={x + (t.length * 8 + 28) / 2} y={y + 22} textAnchor="middle" fill="#fff" fontSize="13" fontWeight="600">{t}</text></g>
      ))}
      <g className="mic"><circle cx="360" cy="214" r="20" fill="#ef7d2d" /><rect x="354" y="202" width="12" height="18" rx="6" fill="#fff" /></g>
      <text className="hint" x="200" y="250" textAnchor="middle">Ask clearly, repeat the answer back</text>
    </g>),
}

export default function Scene({ type, tick }) {
  const S = SCENES[type] || SCENES.roof
  return (
    <svg key={`${type}-${tick}`} className={`scene sc-${type}`} viewBox="0 0 400 260" role="img" aria-label={`Animation: ${type}`}>
      <S />
    </svg>
  )
}
