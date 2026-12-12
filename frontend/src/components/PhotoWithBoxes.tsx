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
  const seen = new Set<string>();
  const boxes = evidence.filter((e) => {
    if (e.file !== file || !e.box || e.box.length < 4) return false;
    const key = `${e.region ?? ""}:${e.box.join(",")}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });

  return (
    <figure className="overflow-hidden rounded-2xl border-2 border-[#C7D4F5] bg-[#04104A]/5">
      <div className="relative mx-auto w-full max-w-[320px] overflow-hidden">
        <img src={photoUrl(file)} alt={caption || file} className="block h-auto w-full" />
        {boxes.map((e, idx) => {
          const [x0, y0, x1, y1] = e.box!;
          return (
            <div
              key={idx}
              className="pointer-events-none absolute rounded-md border-[3px]"
              style={{
                left: `${x0 * 100}%`,
                top: `${y0 * 100}%`,
                width: `${(x1 - x0) * 100}%`,
                height: `${(y1 - y0) * 100}%`,
                borderColor: color,
              }}
            >
              {e.region && (
                <span
                  className="absolute -top-[3px] -left-[3px] max-w-full truncate rounded-br-md px-1.5 py-0.5 text-[10px] font-extrabold text-white"
                  style={{ background: color }}
                >
                  {e.region.replace(/_/g, " ")}
                </span>
              )}
            </div>
          );
        })}
      </div>
      {caption && (
        <figcaption className="bg-white px-3 py-1.5 text-[11px] font-bold text-[#394B82]">
          {caption}
        </figcaption>
      )}
    </figure>
  );
};
