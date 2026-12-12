import React from "react";
import type { CardId } from "./roofTypes";

export const OPTION_HINTS: Record<string, string> = {
  // Tile types (2-3 word architectural visual cues)
  "Beaver tail": "Rounded flat scales",
  "Flat tile": "Clean flat slabs",
  Pantile: "Smooth S-wave",
  "Frankfurt pan tile": "Flat trough + ridge",
  Other: "Corrugated / Flat",

  // Mossiness
  Clean: "Clean, no growth",
  "Light moss": "Light seam moss",
  "Heavy moss": "Heavy moss & lichen",

  // Roof condition
  Excellent: "Like-new tiles",
  Good: "Mature & intact",
  Mediocre: "Faded & hairline cracks",
  Poor: "Cracked & missing tiles",
};

interface SvgProps {
  className?: string;
}

/**
 * Cohesive Duolingo-inspired illustration system (viewBox 0 0 160 120):
 * - Consistent warm ink outlines (#2D3748 / #3E2723), 3-tone cel shading, cast row shadows
 * - All 5 Tile Types share a 3D pitched roof cutaway + filled front-edge cross-section bar
 * - All 3 Mossiness states share the exact same close-up roof patch across 3 organic stages
 * - All 4 Roof Condition states share a miniature pitched-roof house cutaway + status emblem
 */
export const OptionIllustration: React.FC<{
  cardId: CardId;
  option: string;
  className?: string;
}> = ({ cardId, option, className = "w-full h-20" }) => {
  if (cardId === "tile_type") {
    switch (option) {
      case "Beaver tail":
        return <BeaverTailSvg className={className} />;
      case "Flat tile":
        return <FlatTileSvg className={className} />;
      case "Pantile":
        return <PantileSvg className={className} />;
      case "Frankfurt pan tile":
        return <FrankfurtPanSvg className={className} />;
      default:
        return <OtherRoofSvg className={className} />;
    }
  }
  if (cardId === "mossiness") {
    switch (option) {
      case "Clean":
        return <MossCleanSvg className={className} />;
      case "Light moss":
        return <MossLightSvg className={className} />;
      default:
        return <MossHeavySvg className={className} />;
    }
  }
  switch (option) {
    case "Excellent":
      return <ConditionExcellentSvg className={className} />;
    case "Good":
      return <ConditionGoodSvg className={className} />;
    case "Mediocre":
      return <ConditionMediocreSvg className={className} />;
    default:
      return <ConditionPoorSvg className={className} />;
  }
};

/* ============================================================================
   1. FIVE ROOF TILE TYPES (3D Roof Slope + Architectural Edge Profile)
   ============================================================================ */

const BeaverTailSvg: React.FC<SvgProps> = ({ className }) => (
  <svg viewBox="0 0 160 120" fill="none" className={className} aria-hidden="true">
    <defs>
      <linearGradient id="bt-bg" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stopColor="#FFF5EE" />
        <stop offset="100%" stopColor="#FFE4D4" />
      </linearGradient>
      <linearGradient id="bt-tile-a" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stopColor="#F4845F" />
        <stop offset="100%" stopColor="#D65732" />
      </linearGradient>
      <linearGradient id="bt-tile-b" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stopColor="#E76F49" />
        <stop offset="100%" stopColor="#C14724" />
      </linearGradient>
      <clipPath id="bt-roof-clip">
        <rect x="18" y="12" width="124" height="65" rx="11" />
      </clipPath>
    </defs>

    {/* Stage Card */}
    <rect x="6" y="4" width="148" height="112" rx="16" fill="url(#bt-bg)" />

    {/* Timber eaves fascia underneath roof slope */}
    <rect
      x="22"
      y="72"
      width="116"
      height="11"
      rx="4"
      fill="#7C4A2D"
      stroke="#3E2314"
      strokeWidth="2"
    />
    <line x1="28" y1="77.5" x2="132" y2="77.5" stroke="#5A341E" strokeWidth="1.5" strokeLinecap="round" />

    {/* Clipped Multi-Row Overlapping Beaver-Tail Scales */}
    <g clipPath="url(#bt-roof-clip)">
      <rect x="18" y="12" width="124" height="68" fill="#8C3118" />

      {/* Row 1 (top course) */}
      {[18, 43, 68, 93, 118].map((x) => (
        <g key={`bt-r1-${x}`}>
          <path
            d={`M${x} 10 H${x + 25} V26 A12.5 11 0 0 1 ${x} 26 Z`}
            fill="#5C1D0C"
            opacity="0.35"
            transform="translate(0 3)"
          />
          <path
            d={`M${x} 10 H${x + 25} V25 A12.5 11 0 0 1 ${x} 25 Z`}
            fill="url(#bt-tile-b)"
            stroke="#592212"
            strokeWidth="2"
          />
        </g>
      ))}

      {/* Row 2 (staggered middle course) */}
      {[5, 30, 55, 80, 105, 130].map((x) => (
        <g key={`bt-r2-${x}`}>
          <path
            d={`M${x} 25 H${x + 25} V44 A12.5 11 0 0 1 ${x} 44 Z`}
            fill="#4A170A"
            opacity="0.3"
            transform="translate(0 3.5)"
          />
          <path
            d={`M${x} 25 H${x + 25} V43 A12.5 11 0 0 1 ${x} 43 Z`}
            fill="url(#bt-tile-a)"
            stroke="#592212"
            strokeWidth="2"
          />
          {/* Warm clay highlight arc */}
          <path
            d={`M${x + 6} 45 A7 6 0 0 0 ${x + 19} 45`}
            stroke="#FFC7AF"
            strokeWidth="1.7"
            strokeLinecap="round"
            opacity="0.7"
          />
        </g>
      ))}

      {/* Row 3 (front eaves course) */}
      {[18, 43, 68, 93, 118].map((x) => (
        <g key={`bt-r3-${x}`}>
          <path
            d={`M${x} 43 H${x + 25} V62 A12.5 11 0 0 1 ${x} 62 Z`}
            fill="#3B1207"
            opacity="0.35"
            transform="translate(0 4)"
          />
          <path
            d={`M${x} 43 H${x + 25} V61 A12.5 11 0 0 1 ${x} 61 Z`}
            fill="url(#bt-tile-a)"
            stroke="#592212"
            strokeWidth="2"
          />
          <path
            d={`M${x + 6} 63 A7 6 0 0 0 ${x + 19} 63`}
            stroke="#FFD6C4"
            strokeWidth="1.8"
            strokeLinecap="round"
            opacity="0.85"
          />
        </g>
      ))}
    </g>

    {/* Clean outer border on roof cutaway */}
    <rect x="18" y="12" width="124" height="65" rx="11" stroke="#592212" strokeWidth="2.2" />

    {/* Architectural Edge-Profile Pill */}
    <rect x="16" y="88" width="128" height="22" rx="8" fill="#FFFFFF" stroke="#F4C7B8" strokeWidth="1.8" />
    <text x="23" y="102" fill="#9A3412" fontSize="8.5" fontWeight="900" fontFamily="Nunito, sans-serif">
      EDGE
    </text>
    {/* Double-lapped thin flat overlapping scales profile */}
    <g>
      <rect x="55" y="94" width="24" height="4.5" rx="2.2" fill="#E76F49" stroke="#592212" strokeWidth="1.4" />
      <rect x="73" y="94" width="24" height="4.5" rx="2.2" fill="#E76F49" stroke="#592212" strokeWidth="1.4" />
      <rect x="91" y="94" width="24" height="4.5" rx="2.2" fill="#E76F49" stroke="#592212" strokeWidth="1.4" />
      <rect x="64" y="99" width="24" height="4.5" rx="2.2" fill="#F4845F" stroke="#592212" strokeWidth="1.4" />
      <rect x="82" y="99" width="24" height="4.5" rx="2.2" fill="#F4845F" stroke="#592212" strokeWidth="1.4" />
      <rect x="100" y="99" width="24" height="4.5" rx="2.2" fill="#F4845F" stroke="#592212" strokeWidth="1.4" />
    </g>
  </svg>
);

const FlatTileSvg: React.FC<SvgProps> = ({ className }) => (
  <svg viewBox="0 0 160 120" fill="none" className={className} aria-hidden="true">
    <defs>
      <linearGradient id="ft-bg" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stopColor="#F1F5F9" />
        <stop offset="100%" stopColor="#E2E8F0" />
      </linearGradient>
      <linearGradient id="ft-slate" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stopColor="#64748B" />
        <stop offset="100%" stopColor="#3B4758" />
      </linearGradient>
      <linearGradient id="ft-slate-hi" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stopColor="#7A8BA3" />
        <stop offset="100%" stopColor="#475569" />
      </linearGradient>
      <clipPath id="ft-roof-clip">
        <rect x="18" y="12" width="124" height="65" rx="11" />
      </clipPath>
    </defs>

    <rect x="6" y="4" width="148" height="112" rx="16" fill="url(#ft-bg)" />

    {/* Modern dark metal eaves trim */}
    <rect x="22" y="72" width="116" height="11" rx="4" fill="#1E293B" stroke="#0F172A" strokeWidth="2" />
    <line x1="28" y1="77.5" x2="132" y2="77.5" stroke="#475569" strokeWidth="1.5" strokeLinecap="round" />

    <g clipPath="url(#ft-roof-clip)">
      <rect x="18" y="12" width="124" height="65" fill="#1E293B" />

      {/* 3 Staggered Crisp Interlocking Rectangular Courses */}
      {[
        { y: 12, h: 21, xs: [18, 54, 90, 126], fill: "url(#ft-slate)" },
        { y: 33, h: 22, xs: [0, 36, 72, 108], fill: "url(#ft-slate-hi)" },
        { y: 55, h: 22, xs: [18, 54, 90, 126], fill: "url(#ft-slate)" },
      ].map((row, rIdx) => (
        <g key={`ft-r-${rIdx}`}>
          {/* Cast step shadow under previous course */}
          {rIdx > 0 && <rect x="18" y={row.y} width="124" height="4" fill="#0F172A" opacity="0.35" />}
          {row.xs.map((x) => (
            <g key={`ft-${rIdx}-${x}`}>
              <rect
                x={x}
                y={row.y}
                width="36"
                height={row.h}
                fill={row.fill}
                stroke="#1E293B"
                strokeWidth="2"
              />
              {/* Crisp top beveled highlight */}
              <line
                x1={x + 3}
                y1={row.y + 3}
                x2={x + 33}
                y2={row.y + 3}
                stroke="#CBD5E1"
                strokeWidth="1.4"
                opacity="0.45"
                strokeLinecap="round"
              />
              {/* Subtle side interlock shadow groove */}
              <line
                x1={x + 31.5}
                y1={row.y + 2}
                x2={x + 31.5}
                y2={row.y + row.h - 2}
                stroke="#1E293B"
                strokeWidth="1.2"
                opacity="0.4"
              />
            </g>
          ))}
        </g>
      ))}

      {/* Subtle architectural diagonal sheen */}
      <polygon points="94,12 126,12 88,77 56,77" fill="#FFFFFF" opacity="0.09" />
    </g>

    <rect x="18" y="12" width="124" height="65" rx="11" stroke="#1E293B" strokeWidth="2.2" />

    {/* Edge Profile Pill */}
    <rect x="16" y="88" width="128" height="22" rx="8" fill="#FFFFFF" stroke="#CBD5E1" strokeWidth="1.8" />
    <text x="23" y="102" fill="#334155" fontSize="8.5" fontWeight="900" fontFamily="Nunito, sans-serif">
      EDGE
    </text>
    {/* Crisp interlocking flat slab cross-section */}
    <path
      d="M55 96 H78 V99 H82 V96 H105 V99 H109 V96 H132 V102 H55 Z"
      fill="#475569"
      stroke="#1E293B"
      strokeWidth="1.8"
      strokeLinejoin="round"
    />
    <line x1="58" y1="98" x2="75" y2="98" stroke="#CBD5E1" strokeWidth="1.2" strokeLinecap="round" />
    <line x1="85" y1="98" x2="102" y2="98" stroke="#CBD5E1" strokeWidth="1.2" strokeLinecap="round" />
    <line x1="112" y1="98" x2="129" y2="98" stroke="#CBD5E1" strokeWidth="1.2" strokeLinecap="round" />
  </svg>
);

const PantileSvg: React.FC<SvgProps> = ({ className }) => (
  <svg viewBox="0 0 160 120" fill="none" className={className} aria-hidden="true">
    <defs>
      <linearGradient id="pt-bg" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stopColor="#FFF7ED" />
        <stop offset="100%" stopColor="#FFEDD5" />
      </linearGradient>
      {/* Horizontal 3D cylindrical clay wave shading */}
      <linearGradient id="pt-wave" x1="0" y1="0" x2="1" y2="0">
        <stop offset="0%" stopColor="#9A3412" />
        <stop offset="22%" stopColor="#EA580C" />
        <stop offset="42%" stopColor="#FB923C" />
        <stop offset="68%" stopColor="#EA580C" />
        <stop offset="88%" stopColor="#B93815" />
        <stop offset="100%" stopColor="#7C2D12" />
      </linearGradient>
      <clipPath id="pt-roof-clip">
        <rect x="18" y="12" width="124" height="65" rx="11" />
      </clipPath>
    </defs>

    <rect x="6" y="4" width="148" height="112" rx="16" fill="url(#pt-bg)" />

    {/* Warm timber eaves fascia */}
    <rect x="22" y="72" width="116" height="11" rx="4" fill="#78350F" stroke="#431407" strokeWidth="2" />

    <g clipPath="url(#pt-roof-clip)">
      <rect x="18" y="12" width="124" height="65" fill="#7C2D12" />

      {/* 4 Continuous S-Curve Clay Columns */}
      {[18, 49, 80, 111].map((x) => (
        <g key={`pt-col-${x}`}>
          {/* Top course */}
          <path
            d={`M${x} 10 H${x + 31} V43 C${x + 23} 47, ${x + 15} 39, ${x} 43 Z`}
            fill="url(#pt-wave)"
            stroke="#5C200C"
            strokeWidth="2"
          />
          {/* Cast shadow under top course overlap */}
          <path
            d={`M${x} 43 C${x + 15} 39, ${x + 23} 47, ${x + 31} 43 V47 C${x + 23} 51, ${x + 15} 43, ${x} 47 Z`}
            fill="#431407"
            opacity="0.35"
          />
          {/* Bottom eaves course */}
          <path
            d={`M${x} 43 C${x + 15} 39, ${x + 23} 47, ${x + 31} 43 V76 C${x + 23} 80, ${x + 15} 72, ${x} 76 Z`}
            fill="url(#pt-wave)"
            stroke="#5C200C"
            strokeWidth="2"
          />
          {/* Smooth clay crest specular sheen */}
          <path
            d={`M${x + 11.5} 15 V38 M${x + 11.5} 47 V70`}
            stroke="#FED7AA"
            strokeWidth="2.4"
            strokeLinecap="round"
            opacity="0.7"
          />
        </g>
      ))}
    </g>

    <rect x="18" y="12" width="124" height="65" rx="11" stroke="#5C200C" strokeWidth="2.2" />

    {/* Edge Profile Pill */}
    <rect x="16" y="88" width="128" height="22" rx="8" fill="#FFFFFF" stroke="#FDBA74" strokeWidth="1.8" />
    <text x="23" y="102" fill="#9A3412" fontSize="8.5" fontWeight="900" fontFamily="Nunito, sans-serif">
      EDGE
    </text>
    {/* Continuous flowing S-curve wave with clay thickness */}
    <path
      d="M54 102 C61 91, 69 91, 76 100 C83 107, 91 107, 98 98 C105 91, 113 91, 120 100 C125 105, 130 104, 134 99"
      stroke="#5C200C"
      strokeWidth="6.2"
      strokeLinecap="round"
      fill="none"
    />
    <path
      d="M54 102 C61 91, 69 91, 76 100 C83 107, 91 107, 98 98 C105 91, 113 91, 120 100 C125 105, 130 104, 134 99"
      stroke="#F97316"
      strokeWidth="3.4"
      strokeLinecap="round"
      fill="none"
    />
  </svg>
);

const FrankfurtPanSvg: React.FC<SvgProps> = ({ className }) => (
  <svg viewBox="0 0 160 120" fill="none" className={className} aria-hidden="true">
    <defs>
      <linearGradient id="fp-bg" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stopColor="#EFF6FF" />
        <stop offset="100%" stopColor="#DBEAFE" />
      </linearGradient>
      <linearGradient id="fp-ridge" x1="0" y1="0" x2="1" y2="0">
        <stop offset="0%" stopColor="#475569" />
        <stop offset="35%" stopColor="#94A3B8" />
        <stop offset="60%" stopColor="#CBD5E1" />
        <stop offset="100%" stopColor="#475569" />
      </linearGradient>
      <linearGradient id="fp-trough" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stopColor="#64748B" />
        <stop offset="100%" stopColor="#475569" />
      </linearGradient>
      <clipPath id="fp-roof-clip">
        <rect x="18" y="12" width="124" height="65" rx="11" />
      </clipPath>
    </defs>

    <rect x="6" y="4" width="148" height="112" rx="16" fill="url(#fp-bg)" />

    {/* Concrete eaves & gutter lip */}
    <rect x="22" y="72" width="116" height="11" rx="4" fill="#334155" stroke="#1E293B" strokeWidth="2" />

    <g clipPath="url(#fp-roof-clip)">
      {/* Base flat concrete valleys */}
      <rect x="18" y="12" width="124" height="65" fill="url(#fp-trough)" />

      {/* Horizontal course overlap + cast shadow */}
      <rect x="18" y="43" width="124" height="4.5" fill="#1E293B" opacity="0.35" />
      <line x1="18" y1="43" x2="142" y2="43" stroke="#1E293B" strokeWidth="2.2" />

      {/* Subtle concrete trough water-lock ribs */}
      {[24, 65, 106].map((x) => (
        <line
          key={`fp-groove-${x}`}
          x1={x}
          y1="12"
          x2={x}
          y2="77"
          stroke="#334155"
          strokeWidth="1.2"
          opacity="0.55"
        />
      ))}

      {/* 3 Iconic Symmetric Bold Arched Concrete Ridges separated by WIDE FLAT valleys */}
      {[33, 74, 115].map((x) => (
        <g key={`fp-ridge-${x}`}>
          {/* Right-side ridge drop shadow onto flat valley */}
          <rect x={x + 14} y="12" width="4.5" height="65" fill="#1E293B" opacity="0.28" />
          {/* Bold symmetric concrete ridge body */}
          <rect
            x={x}
            y="12"
            width="15"
            height="65"
            fill="url(#fp-ridge)"
            stroke="#1E293B"
            strokeWidth="2"
          />
          {/* Course step across ridge */}
          <path d={`M${x} 43 Q${x + 7.5} 39.5 ${x + 15} 43`} stroke="#1E293B" strokeWidth="2.2" fill="none" />
          {/* Crisp top highlight along ridge crest */}
          <line
            x1={x + 6.5}
            y1="15"
            x2={x + 6.5}
            y2="39"
            stroke="#F1F5F9"
            strokeWidth="2.2"
            strokeLinecap="round"
            opacity="0.8"
          />
          <line
            x1={x + 6.5}
            y1="47"
            x2={x + 6.5}
            y2="72"
            stroke="#F1F5F9"
            strokeWidth="2.2"
            strokeLinecap="round"
            opacity="0.8"
          />
        </g>
      ))}
    </g>

    <rect x="18" y="12" width="124" height="65" rx="11" stroke="#1E293B" strokeWidth="2.2" />

    {/* Edge Profile Pill */}
    <rect x="16" y="88" width="128" height="22" rx="8" fill="#FFFFFF" stroke="#93C5FD" strokeWidth="1.8" />
    <text x="23" y="102" fill="#1E3A8A" fontSize="8.5" fontWeight="900" fontFamily="Nunito, sans-serif">
      EDGE
    </text>
    {/* Unmistakable FLAT VALLEY + SYMMETRIC ARCHED RIDGE Frankfurt profile */}
    <path
      d="M53 103 H64 Q71 90 78 103 H98 Q105 90 112 103 H134"
      stroke="#1E293B"
      strokeWidth="6"
      strokeLinecap="round"
      strokeLinejoin="round"
      fill="none"
    />
    <path
      d="M53 103 H64 Q71 90 78 103 H98 Q105 90 112 103 H134"
      stroke="#94A3B8"
      strokeWidth="3"
      strokeLinecap="round"
      strokeLinejoin="round"
      fill="none"
    />
  </svg>
);

const OtherRoofSvg: React.FC<SvgProps> = ({ className }) => (
  <svg viewBox="0 0 160 120" fill="none" className={className} aria-hidden="true">
    <defs>
      <linearGradient id="ot-bg" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stopColor="#F5F3FF" />
        <stop offset="100%" stopColor="#EDE9FE" />
      </linearGradient>
      <linearGradient id="ot-corr" x1="0" y1="0" x2="1" y2="0">
        <stop offset="0%" stopColor="#6B7280" />
        <stop offset="50%" stopColor="#D1D5DB" />
        <stop offset="100%" stopColor="#6B7280" />
      </linearGradient>
    </defs>

    <rect x="6" y="4" width="148" height="112" rx="16" fill="url(#ot-bg)" />

    {/* Left mini-panel: Corrugated fibre-cement / sheet metal */}
    <g>
      <rect x="18" y="14" width="58" height="62" rx="9" fill="#9CA3AF" stroke="#374151" strokeWidth="2.2" />
      {[24, 34, 44, 54, 64].map((x) => (
        <rect key={`ot-rib-${x}`} x={x} y="16" width="6" height="58" rx="2" fill="url(#ot-corr)" opacity="0.9" />
      ))}
      {/* Subtle weathering specks + fastener rivets */}
      <circle cx="27" cy="24" r="1.6" fill="#374151" />
      <circle cx="47" cy="24" r="1.6" fill="#374151" />
      <circle cx="67" cy="24" r="1.6" fill="#374151" />
      <circle cx="37" cy="66" r="1.6" fill="#374151" />
      <circle cx="57" cy="66" r="1.6" fill="#374151" />
      <rect x="18" y="14" width="58" height="62" rx="9" stroke="#374151" strokeWidth="2.2" />
    </g>

    {/* Right mini-panel: Flat gravel roof with parapet wall & vent pipe */}
    <g>
      {/* Sky */}
      <rect x="84" y="14" width="58" height="62" rx="9" fill="#E0F2FE" stroke="#334155" strokeWidth="2.2" />
      {/* Tiny vent pipe */}
      <rect x="120" y="25" width="7" height="17" rx="1.5" fill="#94A3B8" stroke="#334155" strokeWidth="1.8" />
      <rect x="118" y="23" width="11" height="4" rx="1.5" fill="#64748B" stroke="#334155" strokeWidth="1.6" />
      {/* Parapet coping wall */}
      <rect x="84" y="39" width="58" height="9" fill="#64748B" stroke="#334155" strokeWidth="2" />
      {/* Gravel bed */}
      <path d="M84 48 H142 V67 A9 9 0 0 1 133 76 H93 A9 9 0 0 1 84 67 Z" fill="#CBD5E1" stroke="#334155" strokeWidth="2" />
      {/* Gravel pebbles */}
      {[
        [93, 56],
        [102, 54],
        [113, 57],
        [124, 54],
        [133, 58],
        [97, 66],
        [108, 64],
        [119, 67],
        [130, 65],
      ].map(([cx, cy], idx) => (
        <circle key={idx} cx={cx} cy={cy} r="2.1" fill={idx % 2 === 0 ? "#64748B" : "#475569"} />
      ))}
    </g>

    {/* Edge Profile Pill */}
    <rect x="16" y="88" width="128" height="22" rx="8" fill="#FFFFFF" stroke="#DDD6FE" strokeWidth="1.8" />
    <text x="23" y="102" fill="#5B21B6" fontSize="8.5" fontWeight="900" fontFamily="Nunito, sans-serif">
      EDGE
    </text>
    {/* Tight corrugated sheet profile + flat roof slab */}
    <path
      d="M54 100 Q58 93 62 100 Q66 106 70 100 Q74 93 78 100 Q82 106 86 100"
      stroke="#5B21B6"
      strokeWidth="3.4"
      strokeLinecap="round"
      fill="none"
    />
    <line x1="93" y1="93" x2="93" y2="105" stroke="#DDD6FE" strokeWidth="1.5" />
    <path d="M100 97 V102 H132 V97" stroke="#5B21B6" strokeWidth="3.4" strokeLinecap="round" strokeLinejoin="round" fill="none" />
  </svg>
);

/* ============================================================================
   2. THREE MOSSINESS STAGES (Shared Close-Up Roof Patch)
   ============================================================================ */

const MossCleanSvg: React.FC<SvgProps> = ({ className }) => (
  <svg viewBox="0 0 160 120" fill="none" className={className} aria-hidden="true">
    <defs>
      <linearGradient id="mc-bg" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stopColor="#E0F7EE" />
        <stop offset="100%" stopColor="#CCFBF1" />
      </linearGradient>
      <linearGradient id="mc-tile" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stopColor="#FB923C" />
        <stop offset="100%" stopColor="#EA580C" />
      </linearGradient>
      <clipPath id="mc-clip">
        <rect x="20" y="26" width="120" height="74" rx="12" />
      </clipPath>
    </defs>

    <rect x="6" y="4" width="148" height="112" rx="16" fill="url(#mc-bg)" />

    {/* Soft warm sun glow behind roof */}
    <circle cx="122" cy="24" r="14" fill="#FDE047" opacity="0.85" />
    <circle cx="122" cy="24" r="9" fill="#FEF08A" />

    {/* Clean sunlit roof patch */}
    <g clipPath="url(#mc-clip)">
      <rect x="20" y="26" width="120" height="74" fill="url(#mc-tile)" />
      {[50, 75].map((y) => (
        <g key={`mc-row-${y}`}>
          <rect x="20" y={y} width="120" height="4" fill="#7C2D12" opacity="0.24" />
          <line x1="20" y1={y} x2="140" y2={y} stroke="#7C2D12" strokeWidth="2.2" />
        </g>
      ))}
      {[50, 80, 110].map((x) => (
        <line key={`mc-v1-${x}`} x1={x} y1="26" x2={x} y2="50" stroke="#7C2D12" strokeWidth="2" />
      ))}
      {[35, 65, 95, 125].map((x) => (
        <line key={`mc-v2-${x}`} x1={x} y1="50" x2={x} y2="75" stroke="#7C2D12" strokeWidth="2" />
      ))}
      {[50, 80, 110].map((x) => (
        <line key={`mc-v3-${x}`} x1={x} y1="75" x2={x} y2="100" stroke="#7C2D12" strokeWidth="2" />
      ))}
      {/* Glossy diagonal sheen */}
      <polygon points="88,26 116,26 76,100 48,100" fill="#FFFFFF" opacity="0.22" />
    </g>
    <rect x="20" y="26" width="120" height="74" rx="12" stroke="#7C2D12" strokeWidth="2.4" />

    {/* Duolingo 4-point sparkle stars */}
    <path d="M34 14 L37 22 L45 25 L37 28 L34 36 L31 28 L23 25 L31 22 Z" fill="#10B981" stroke="#FFFFFF" strokeWidth="1.5" strokeLinejoin="round" />
    <path d="M128 36 L130 41 L135 43 L130 45 L128 50 L126 45 L121 43 L126 41 Z" fill="#FFFFFF" />
    <circle cx="51" cy="18" r="2.8" fill="#34D399" />
  </svg>
);

const MossLightSvg: React.FC<SvgProps> = ({ className }) => (
  <svg viewBox="0 0 160 120" fill="none" className={className} aria-hidden="true">
    <defs>
      <linearGradient id="ml-bg" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stopColor="#FEFCE8" />
        <stop offset="100%" stopColor="#FEF3C7" />
      </linearGradient>
      <linearGradient id="ml-tile" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stopColor="#D97736" />
        <stop offset="100%" stopColor="#B45326" />
      </linearGradient>
      <clipPath id="ml-clip">
        <rect x="20" y="26" width="120" height="74" rx="12" />
      </clipPath>
    </defs>

    <rect x="6" y="4" width="148" height="112" rx="16" fill="url(#ml-bg)" />

    <g clipPath="url(#ml-clip)">
      <rect x="20" y="26" width="120" height="74" fill="url(#ml-tile)" />
      {[50, 75].map((y) => (
        <g key={`ml-row-${y}`}>
          <rect x="20" y={y} width="120" height="4" fill="#5C2812" opacity="0.28" />
          <line x1="20" y1={y} x2="140" y2={y} stroke="#5C2812" strokeWidth="2.2" />
        </g>
      ))}
      {[50, 80, 110].map((x) => (
        <line key={`ml-v1-${x}`} x1={x} y1="26" x2={x} y2="50" stroke="#5C2812" strokeWidth="2" />
      ))}
      {[35, 65, 95, 125].map((x) => (
        <line key={`ml-v2-${x}`} x1={x} y1="50" x2={x} y2="75" stroke="#5C2812" strokeWidth="2" />
      ))}
      {[50, 80, 110].map((x) => (
        <line key={`ml-v3-${x}`} x1={x} y1="75" x2={x} y2="100" stroke="#5C2812" strokeWidth="2" />
      ))}

      {/* Organic scalloped moss tufts peeking along tile seams */}
      <g>
        <path
          d="M44 52 C44 46, 51 44, 55 47 C59 42, 68 44, 69 50 C73 49, 75 53, 71 55 C64 57, 48 56, 44 52 Z"
          fill="#65A30D"
          stroke="#365314"
          strokeWidth="1.8"
        />
        <circle cx="57" cy="48" r="3" fill="#A3E635" />
      </g>

      <g>
        <path
          d="M90 77 C90 71, 97 69, 102 72 C106 67, 115 69, 117 75 C121 75, 121 80, 115 81 C106 82, 94 81, 90 77 Z"
          fill="#65A30D"
          stroke="#365314"
          strokeWidth="1.8"
        />
        <circle cx="105" cy="73" r="3.2" fill="#A3E635" />
        <circle cx="97" cy="75" r="2.2" fill="#84CC16" />
      </g>

      <g>
        <path
          d="M27 77 C27 73, 33 71, 37 74 C40 72, 45 75, 43 79 C38 81, 30 80, 27 77 Z"
          fill="#84CC16"
          stroke="#365314"
          strokeWidth="1.6"
        />
      </g>

      {/* Pale lichen speckles */}
      <circle cx="112" cy="43" r="3" fill="#D9F99D" opacity="0.85" />
      <circle cx="117" cy="46" r="2" fill="#BEF264" opacity="0.85" />
      <circle cx="72" cy="87" r="2.5" fill="#D9F99D" opacity="0.8" />
    </g>

    <rect x="20" y="26" width="120" height="74" rx="12" stroke="#5C2812" strokeWidth="2.4" />

    {/* Little sprouting leaf accent */}
    <path d="M126 17 C131 12, 138 14, 136 21 C131 23, 126 21, 126 17 Z" fill="#84CC16" stroke="#365314" strokeWidth="1.8" />
  </svg>
);

const MossHeavySvg: React.FC<SvgProps> = ({ className }) => (
  <svg viewBox="0 0 160 120" fill="none" className={className} aria-hidden="true">
    <defs>
      <linearGradient id="mh-bg" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stopColor="#ECFCCB" />
        <stop offset="100%" stopColor="#D9F99D" />
      </linearGradient>
      <clipPath id="mh-clip">
        <rect x="20" y="26" width="120" height="74" rx="12" />
      </clipPath>
    </defs>

    <rect x="6" y="4" width="148" height="112" rx="16" fill="url(#mh-bg)" />

    <g clipPath="url(#mh-clip)">
      {/* Weathered muted tile base */}
      <rect x="20" y="26" width="120" height="74" fill="#8B7B6B" />
      {[50, 75].map((y) => (
        <line key={`mh-row-${y}`} x1="20" y1={y} x2="140" y2={y} stroke="#44403C" strokeWidth="2.2" />
      ))}
      {[50, 80, 110].map((x) => (
        <line key={`mh-v1-${x}`} x1={x} y1="26" x2={x} y2="100" stroke="#44403C" strokeWidth="1.8" opacity="0.7" />
      ))}

      {/* Deep moss blanket shadows */}
      <path
        d="M18 56 C22 40, 38 35, 50 43 C60 30, 82 32, 90 44 C104 34, 126 38, 142 52 V64 C122 68, 42 68, 18 60 Z"
        fill="#365314"
        opacity="0.35"
        transform="translate(0 4)"
      />

      {/* Upper lush pillowy moss cluster */}
      <path
        d="M16 54 C20 39, 36 34, 48 42 C58 29, 78 30, 86 43 C98 35, 115 39, 118 52 C102 60, 36 60, 16 54 Z"
        fill="#4D7C0F"
        stroke="#27400B"
        strokeWidth="2.1"
      />
      <circle cx="42" cy="46" r="7" fill="#65A30D" />
      <circle cx="67" cy="41" r="9" fill="#65A30D" />
      <circle cx="69" cy="39" r="5" fill="#A3E635" />
      <circle cx="96" cy="46" r="7" fill="#84CC16" />

      {/* Lower dense moss blanket overhanging courses */}
      <path
        d="M42 84 C44 68, 60 62, 74 70 C84 56, 108 58, 118 71 C130 64, 142 70, 144 84 C126 94, 62 94, 42 84 Z"
        fill="#65A30D"
        stroke="#27400B"
        strokeWidth="2.1"
      />
      <circle cx="64" cy="76" r="8" fill="#84CC16" />
      <circle cx="94" cy="70" r="10" fill="#84CC16" />
      <circle cx="96" cy="67" r="5.5" fill="#BEF264" />
      <circle cx="122" cy="78" r="7.5" fill="#A3E635" />

      {/* Left corner thick cushion */}
      <path
        d="M16 88 C18 75, 32 72, 42 78 C50 76, 54 84, 50 92 C40 97, 22 96, 16 88 Z"
        fill="#4D7C0F"
        stroke="#27400B"
        strokeWidth="2"
      />
      <circle cx="33" cy="83" r="5.5" fill="#84CC16" />

      {/* Lichen rosettes */}
      <circle cx="126" cy="37" r="4.5" fill="#D9F99D" stroke="#3F6212" strokeWidth="1.4" />
      <circle cx="133" cy="42" r="3" fill="#BEF264" stroke="#3F6212" strokeWidth="1.2" />
    </g>

    <rect x="20" y="26" width="120" height="74" rx="12" stroke="#365314" strokeWidth="2.4" />

    {/* Playful moss puffs peeking over the top edge */}
    <path d="M56 26 C57 18, 68 16, 73 22 C78 17, 87 20, 86 26 Z" fill="#65A30D" stroke="#27400B" strokeWidth="1.8" />
    <circle cx="66" cy="22" r="2.5" fill="#BEF264" />
  </svg>
);

/* ============================================================================
   3. FOUR ROOF CONDITION STATES (Miniature Architectural House + Status Badge)
   ============================================================================ */

const ConditionExcellentSvg: React.FC<SvgProps> = ({ className }) => (
  <svg viewBox="0 0 160 120" fill="none" className={className} aria-hidden="true">
    <defs>
      <linearGradient id="ce-bg" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stopColor="#D1FAE5" />
        <stop offset="100%" stopColor="#ECFDF5" />
      </linearGradient>
      <linearGradient id="ce-roof" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stopColor="#F97316" />
        <stop offset="100%" stopColor="#DC4E1B" />
      </linearGradient>
    </defs>

    <rect x="6" y="4" width="148" height="112" rx="16" fill="url(#ce-bg)" />

    {/* Soft ground shadow */}
    <ellipse cx="78" cy="102" rx="50" ry="6" fill="#059669" opacity="0.18" />

    {/* House wall + warm window */}
    <rect x="38" y="68" width="80" height="33" rx="4" fill="#FFFBEB" stroke="#2D3748" strokeWidth="2.3" />
    <rect x="38" y="68" width="80" height="6" fill="#CBD5E1" opacity="0.45" />
    {/* Cute cottage window */}
    <rect x="66" y="77" width="24" height="16" rx="3" fill="#BAE6FD" stroke="#2D3748" strokeWidth="2" />
    <line x1="78" y1="77" x2="78" y2="93" stroke="#2D3748" strokeWidth="1.8" />
    <line x1="66" y1="85" x2="90" y2="85" stroke="#2D3748" strokeWidth="1.8" />

    {/* Chimney */}
    <rect x="96" y="25" width="13" height="22" rx="2" fill="#E2E8F0" stroke="#2D3748" strokeWidth="2.2" />
    <rect x="94" y="23" width="17" height="5" rx="2" fill="#94A3B8" stroke="#2D3748" strokeWidth="2" />

    {/* Gleaming crisp pitched roof */}
    <path
      d="M24 70 L78 24 L132 70 Z"
      fill="url(#ce-roof)"
      stroke="#2D3748"
      strokeWidth="2.6"
      strokeLinejoin="round"
    />
    {/* Crisp roof courses */}
    <line x1="42" y1="55" x2="114" y2="55" stroke="#9A3412" strokeWidth="1.8" opacity="0.65" />
    <line x1="56" y1="43" x2="100" y2="43" stroke="#9A3412" strokeWidth="1.8" opacity="0.65" />
    {/* Diagonal fresh sheen */}
    <path d="M78 27 L93 40 L63 66 L48 66 Z" fill="#FFFFFF" opacity="0.22" />

    {/* Sparkles */}
    <path d="M32 24 L34 30 L40 32 L34 34 L32 40 L30 34 L24 32 L30 30 Z" fill="#10B981" />

    {/* Emerald Shield Check Badge */}
    <g transform="translate(112 22)">
      <path
        d="M16 0 L30 5 V16 C30 24.5 23.5 30 16 33 C8.5 30 2 24.5 2 16 V5 Z"
        fill="#10B981"
        stroke="#FFFFFF"
        strokeWidth="3"
        strokeLinejoin="round"
      />
      <path
        d="M10 16.5 L14.5 21 L23 12"
        stroke="#FFFFFF"
        strokeWidth="3.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </g>
  </svg>
);

const ConditionGoodSvg: React.FC<SvgProps> = ({ className }) => (
  <svg viewBox="0 0 160 120" fill="none" className={className} aria-hidden="true">
    <defs>
      <linearGradient id="cg-bg" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stopColor="#DBEAFE" />
        <stop offset="100%" stopColor="#EFF6FF" />
      </linearGradient>
      <linearGradient id="cg-roof" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stopColor="#C2643A" />
        <stop offset="100%" stopColor="#9A4826" />
      </linearGradient>
    </defs>

    <rect x="6" y="4" width="148" height="112" rx="16" fill="url(#cg-bg)" />
    <ellipse cx="78" cy="102" rx="50" ry="6" fill="#2563EB" opacity="0.16" />

    {/* House body */}
    <rect x="38" y="68" width="80" height="33" rx="4" fill="#F8FAFC" stroke="#2D3748" strokeWidth="2.3" />
    <rect x="38" y="68" width="80" height="6" fill="#94A3B8" opacity="0.35" />
    <rect x="66" y="77" width="24" height="16" rx="3" fill="#BAE6FD" stroke="#2D3748" strokeWidth="2" />
    <line x1="78" y1="77" x2="78" y2="93" stroke="#2D3748" strokeWidth="1.8" />

    {/* Chimney */}
    <rect x="96" y="25" width="13" height="22" rx="2" fill="#CBD5E1" stroke="#2D3748" strokeWidth="2.2" />

    {/* Solid slightly-weathered roof */}
    <path
      d="M24 70 L78 24 L132 70 Z"
      fill="url(#cg-roof)"
      stroke="#2D3748"
      strokeWidth="2.6"
      strokeLinejoin="round"
    />
    <line x1="42" y1="55" x2="114" y2="55" stroke="#5C2812" strokeWidth="1.8" opacity="0.55" />
    <line x1="56" y1="43" x2="100" y2="43" stroke="#5C2812" strokeWidth="1.8" opacity="0.55" />
    {/* Subtle patina strokes */}
    <line x1="60" y1="62" x2="72" y2="62" stroke="#7C3418" strokeWidth="2" strokeLinecap="round" opacity="0.5" />
    <line x1="88" y1="50" x2="96" y2="50" stroke="#7C3418" strokeWidth="2" strokeLinecap="round" opacity="0.5" />

    {/* Soft cloud */}
    <path d="M22 30 H39 C41 30 41 25 37 25 C36 21 29 21 28 25 C24 25 22 27 22 30 Z" fill="#FFFFFF" opacity="0.9" />

    {/* Calm Blue Check Circle Badge */}
    <circle cx="126" cy="36" r="15" fill="#2563EB" stroke="#FFFFFF" strokeWidth="3" />
    <path
      d="M119.5 36.5 L124 41 L133 31.5"
      stroke="#FFFFFF"
      strokeWidth="3.2"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

const ConditionMediocreSvg: React.FC<SvgProps> = ({ className }) => (
  <svg viewBox="0 0 160 120" fill="none" className={className} aria-hidden="true">
    <defs>
      <linearGradient id="cm-bg" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stopColor="#FEF3C7" />
        <stop offset="100%" stopColor="#FFFBEB" />
      </linearGradient>
      <linearGradient id="cm-roof" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stopColor="#A8764C" />
        <stop offset="100%" stopColor="#7C5434" />
      </linearGradient>
    </defs>

    <rect x="6" y="4" width="148" height="112" rx="16" fill="url(#cm-bg)" />
    <ellipse cx="78" cy="102" rx="50" ry="6" fill="#D97706" opacity="0.16" />

    {/* House body */}
    <rect x="38" y="68" width="80" height="33" rx="4" fill="#FAF5EB" stroke="#2D3748" strokeWidth="2.3" />
    <rect x="38" y="68" width="80" height="6" fill="#A8A29E" opacity="0.35" />
    <rect x="66" y="77" width="24" height="16" rx="3" fill="#E2E8F0" stroke="#2D3748" strokeWidth="2" />
    <line x1="78" y1="77" x2="78" y2="93" stroke="#2D3748" strokeWidth="1.8" />

    {/* Aged weathered roof */}
    <path
      d="M24 70 L78 24 L132 70 Z"
      fill="url(#cm-roof)"
      stroke="#2D3748"
      strokeWidth="2.6"
      strokeLinejoin="round"
    />
    <line x1="42" y1="55" x2="114" y2="55" stroke="#4D331E" strokeWidth="1.8" opacity="0.6" />
    <line x1="56" y1="43" x2="100" y2="43" stroke="#4D331E" strokeWidth="1.8" opacity="0.6" />

    {/* Two visibly slipped/tilted weathered tiles + minor hairline wear */}
    <rect
      x="56"
      y="47"
      width="13"
      height="11"
      rx="2"
      fill="#C28D61"
      stroke="#2D3748"
      strokeWidth="1.8"
      transform="rotate(-9 62 52)"
    />
    <rect
      x="85"
      y="56"
      width="13"
      height="10"
      rx="2"
      fill="#8E603B"
      stroke="#2D3748"
      strokeWidth="1.8"
      transform="rotate(8 91 61)"
    />
    {/* Tiny moss edge patch */}
    <circle cx="48" cy="64" r="3.5" fill="#84CC16" />
    <circle cx="53" cy="65" r="2.5" fill="#65A30D" />

    {/* Amber Caution Circle Badge */}
    <circle cx="126" cy="36" r="15" fill="#F59E0B" stroke="#FFFFFF" strokeWidth="3" />
    <line x1="126" y1="28.5" x2="126" y2="37.5" stroke="#FFFFFF" strokeWidth="3.4" strokeLinecap="round" />
    <circle cx="126" cy="43" r="2.1" fill="#FFFFFF" />
  </svg>
);

const ConditionPoorSvg: React.FC<SvgProps> = ({ className }) => (
  <svg viewBox="0 0 160 120" fill="none" className={className} aria-hidden="true">
    <defs>
      <linearGradient id="cp-bg" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stopColor="#FEE2E2" />
        <stop offset="100%" stopColor="#FEF2F2" />
      </linearGradient>
      <linearGradient id="cp-roof" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stopColor="#78716C" />
        <stop offset="100%" stopColor="#57534E" />
      </linearGradient>
    </defs>

    <rect x="6" y="4" width="148" height="112" rx="16" fill="url(#cp-bg)" />
    <ellipse cx="78" cy="102" rx="50" ry="6" fill="#DC2626" opacity="0.16" />

    {/* House body */}
    <rect x="38" y="68" width="80" height="33" rx="4" fill="#F5F5F4" stroke="#2D3748" strokeWidth="2.3" />
    <rect x="38" y="68" width="80" height="6" fill="#78716C" opacity="0.35" />
    <rect x="66" y="77" width="24" height="16" rx="3" fill="#CBD5E1" stroke="#2D3748" strokeWidth="2" />
    <line x1="78" y1="77" x2="78" y2="93" stroke="#2D3748" strokeWidth="1.8" />

    {/* Deteriorated dark weathered roof */}
    <path
      d="M24 70 L78 24 L132 70 Z"
      fill="url(#cp-roof)"
      stroke="#2D3748"
      strokeWidth="2.6"
      strokeLinejoin="round"
    />
    <line x1="42" y1="55" x2="114" y2="55" stroke="#292524" strokeWidth="1.8" opacity="0.55" />

    {/* Missing broken tile gap exposing dark timber battens */}
    <polygon points="56,48 73,48 71,62 54,60" fill="#292524" stroke="#1C1917" strokeWidth="1.6" />
    <line x1="56" y1="54" x2="72" y2="54" stroke="#92400E" strokeWidth="2.2" />

    {/* Jagged lightning crack through roof */}
    <path
      d="M84 32 L77 45 L87 51 L78 65"
      stroke="#FEF2F2"
      strokeWidth="3.2"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <path
      d="M84 32 L77 45 L87 51 L78 65"
      stroke="#EF4444"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
    />

    {/* Fallen broken tile shard near eaves */}
    <polygon
      points="100,66 111,64 114,72 103,75"
      fill="#A8A29E"
      stroke="#2D3748"
      strokeWidth="1.8"
      transform="rotate(14 107 69)"
    />

    {/* Crimson Warning Triangle Hazard Badge */}
    <g transform="translate(108 18)">
      <path
        d="M18 2 L34 30 H2 Z"
        fill="#DC2626"
        stroke="#FFFFFF"
        strokeWidth="3"
        strokeLinejoin="round"
      />
      <line x1="18" y1="12" x2="18" y2="20" stroke="#FFFFFF" strokeWidth="3" strokeLinecap="round" />
      <circle cx="18" cy="25" r="1.9" fill="#FFFFFF" />
    </g>
  </svg>
);
