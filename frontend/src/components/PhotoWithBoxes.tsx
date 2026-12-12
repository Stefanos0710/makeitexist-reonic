import React from "react";
import { photoUrl, type Evidence } from "../api/copilotApi";

interface PhotoWithBoxesProps {
  file: string;
  evidence?: Evidence[];
  tone?: "red" | "gold" | "green";
  caption?: string;
}

/**
 * Displays an ingested field photo with proportional bounding-box annotations (copilot/annotate.py schema).
 * Uses natural aspect ratio (never object-cover) so normalized 0..1 box coordinates align 100% accurately.
 */
export const PhotoWithBoxes: React.FC<PhotoWithBoxesProps> = ({
  file,
  evidence = [],
  tone = "red",
  caption,
}) => {
  const color = { red: "#DC2626", gold: "#D4920E", green: "#16A34A" }[tone];
  const markerStyle = { background: color, color: tone === "red" ? "#FFFFFF" : "#04104A" };
  const seen = new Set<string>();
  const boxes = evidence.filter((e) => {
    if (e.file !== file || !e.box || e.box.length < 4) return false;
    const key = `${e.region ?? ""}:${e.box.join(",")}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  const regions = boxes.flatMap((e, index) => e.region
    ? [{ number: index + 1, label: e.region.replace(/_/g, " ") }]
    : []);

  return (
    <figure className="min-w-0 max-w-full overflow-hidden rounded-xl border-2 border-[#C7D4F5] bg-[#04104A]/5 sm:rounded-2xl">
      <div className="relative mx-auto w-full max-w-[320px] overflow-hidden">
        <img src={photoUrl(file)} alt={caption || file} className="block h-auto w-full" />
        {boxes.map((e, idx) => {
          const [x0, y0, x1, y1] = e.box!;
          return (
            <React.Fragment key={idx}>
              <div
                aria-hidden="true"
                className="pointer-events-none absolute rounded-sm border-2"
                style={{
                  left: `${x0 * 100}%`,
                  top: `${y0 * 100}%`,
                  width: `${(x1 - x0) * 100}%`,
                  height: `${(y1 - y0) * 100}%`,
                  borderColor: color,
                }}
              />
              {e.region && (
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute z-10 inline-flex size-4 items-center justify-center rounded-sm text-[10px] leading-none font-extrabold"
                  style={{
                    ...markerStyle,
                    left: `clamp(0px, ${x0 * 100}%, calc(100% - 1rem))`,
                    top: `clamp(0px, ${y0 * 100}%, calc(100% - 1rem))`,
                  }}
                >
                  {idx + 1}
                </span>
              )}
            </React.Fragment>
          );
        })}
      </div>
      {(caption || regions.length > 0) && (
        <figcaption className="space-y-1 bg-white px-2.5 py-1.5 text-[11px] leading-snug font-bold wrap-anywhere text-[#394B82]">
          {caption && <p>{caption}</p>}
          {regions.length > 0 && (
            <ul className="flex flex-wrap gap-1.5">
              {regions.map(({ number, label }) => (
                <li key={number} className="flex min-w-0 items-start gap-1">
                  <span className="inline-flex size-4 shrink-0 items-center justify-center rounded-sm text-[10px] leading-none" style={markerStyle}>
                    {number}
                  </span>
                  <span className="min-w-0">{label}</span>
                </li>
              ))}
            </ul>
          )}
        </figcaption>
      )}
    </figure>
  );
};
