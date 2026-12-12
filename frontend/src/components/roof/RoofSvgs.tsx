import type { CardId } from "./roofTypes";

export const OPTION_HINTS: Record<string, string> = {
  "Beaver tail": "Rounded flat scales",
  "Flat tile": "Flat rectangular slabs",
  Pantile: "Smooth S-wave",
  "Frankfurt pan tile": "Flat trough with raised ridge",
  Other: "Other profile",
  Clean: "Clean, no growth",
  "Light moss": "Light seam moss",
  "Heavy moss": "Heavy moss and lichen",
  Excellent: "Like-new tiles",
  Good: "Mature and intact",
  Mediocre: "Fading and hairline cracks",
  Poor: "Cracked or missing tiles",
};

const tileProfiles: Record<string, string> = {
  "Beaver tail": "M22 35h23v10c0 12-23 12-23 0z M45 35h23v10c0 12-23 12-23 0z M68 35h23v10c0 12-23 12-23 0z M91 35h23v10c0 12-23 12-23 0z",
  "Flat tile": "M22 34h92v21H22z M45 34v21m23-21v21m23-21v21",
  Pantile: "M22 47q8-17 16-1t15 0t15 0t15 0t16 0t15 0",
  "Frankfurt pan tile": "M22 51h9l5-12h6l6 12h13l5-12h6l6 12h13l5-12h6l6 12h6",
  Other: "M22 49h17l8-10h10l9 15h13l9-10h26",
};

const mossSpots = [
  [36, 36, 6], [70, 50, 8], [86, 35, 7], [47, 49, 9], [99, 50, 5], [25, 45, 4], [77, 41, 5],
];

interface OptionIllustrationProps {
  cardId: CardId;
  option: string;
  className?: string;
}

/** Architectural line diagrams for devices without WebGL. */
export function OptionIllustration({ cardId, option, className = "h-20 w-full" }: OptionIllustrationProps) {
  const damaged = option === "Mediocre" || option === "Poor";
  const moss = option === "Light moss" ? mossSpots.slice(0, 3) : option === "Heavy moss" ? mossSpots : [];

  return (
    <svg viewBox="0 0 136 84" fill="none" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"
      className={`rounded-control bg-well ${className}`} aria-hidden="true">
      {cardId === "tile_type" ? (
        <g stroke="var(--color-graphite)">
          <path d="M22 65h92" stroke="var(--color-line-strong)" />
          <path d={tileProfiles[option] ?? tileProfiles.Other} />
        </g>
      ) : (
        <>
          <path d="M36 22h66l16 39H18z" fill="var(--color-paper)" stroke="var(--color-graphite)" />
          <path d="M30 35h77M24 48h88m-63-26-4 13m26-13v13m17-13 6 13M55 35l-3 13m29-13 3 13M44 48l-4 13m30-13v13m23-13 5 13"
            stroke="var(--color-line-strong)" />
          {moss.map(([x, y, r]) => <circle key={x} cx={x} cy={y} r={r} fill="var(--color-green-soft)" stroke="var(--color-green)" />)}
          {cardId === "roof_condition" && damaged && (
            <path d={option === "Poor" ? "m75 29-8 9 10 5-9 10m19-8h14l4 15H89z" : "m76 32-6 7 6 3-5 8"}
              stroke={option === "Poor" ? "var(--color-red)" : "var(--color-amber)"} />
          )}
          {cardId === "roof_condition" && option === "Excellent" && (
            <path d="m100 22 4 4 8-8" stroke="var(--color-green)" />
          )}
        </>
      )}
    </svg>
  );
}
