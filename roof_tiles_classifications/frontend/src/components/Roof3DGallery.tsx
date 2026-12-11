import React from "react";
import { Rotate3d, ArrowLeft } from "lucide-react";
import type { CardId } from "../types";
import { Roof3DGraphic } from "./Roof3DScene";
import { OPTION_HINTS } from "./RoofSvgs";

interface Roof3DGalleryProps {
  onBack: () => void;
}

const GROUPS: Array<{ title: string; subtitle: string; cardId: CardId; options: string[] }> = [
  {
    title: "1. Roof Tile Types (5 Rotating 3D Swatches)",
    subtitle: "Drag any card to inspect the front cross-section profile & timber batten overhang",
    cardId: "tile_type",
    options: ["Beaver tail", "Flat tile", "Pantile", "Frankfurt pan tile", "Other"],
  },
  {
    title: "2. Mossiness Levels (3 Flat Surface-Hugging Stages)",
    subtitle: "Clean tiles → flat seam-hugging moss → heavy velvety moss & lichen across valleys",
    cardId: "mossiness",
    options: ["Clean", "Light moss", "Heavy moss"],
  },
  {
    title: "3. Roof Condition (4 Roof-Only Degradation Stages)",
    subtitle: "Fresh intact tiles → mature patina → faded & hairline cracks → severe cracks & missing tiles",
    cardId: "roof_condition",
    options: ["Excellent", "Good", "Mediocre", "Poor"],
  },
];

export const Roof3DGallery: React.FC<Roof3DGalleryProps> = ({ onBack }) => {
  return (
    <div className="space-y-6 animate-pop-in">
      <div className="flex items-center justify-between rounded-2xl border border-slate-200 bg-white px-4 py-3 shadow-xs">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-sky-100 text-sky-700">
            <Rotate3d className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-base font-black text-slate-900">
              3D Rotating Roof Graphics Studio
            </h1>
            <p className="text-xs font-bold text-slate-500">
              Single shared WebGL renderer · Gentle turntable sway + hover/drag to orbit
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onBack}
          className="duo-btn inline-flex items-center gap-1.5 rounded-xl border-2 border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-extrabold text-slate-700 hover:bg-slate-100"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to App
        </button>
      </div>

      {GROUPS.map((group) => (
        <section
          key={group.cardId}
          className="rounded-3xl border-2 border-slate-200 bg-white p-4 shadow-sm"
        >
          <div className="mb-3">
            <h2 className="text-sm font-black text-slate-900">{group.title}</h2>
            <p className="text-xs font-semibold text-slate-500">{group.subtitle}</p>
          </div>

          <div
            className={`grid gap-3 ${
              group.options.length === 5
                ? "grid-cols-2 sm:grid-cols-3 lg:grid-cols-5"
                : group.options.length === 4
                ? "grid-cols-2 sm:grid-cols-4"
                : "grid-cols-1 sm:grid-cols-3"
            }`}
          >
            {group.options.map((opt) => (
              <div
                key={opt}
                className="flex flex-col items-center rounded-2xl border-2 border-b-4 border-slate-200 bg-white p-2.5 text-center"
              >
                <Roof3DGraphic
                  cardId={group.cardId}
                  option={opt}
                  draggable
                  className="h-36 w-full"
                />
                <span className="mt-2 text-sm font-black text-slate-900">{opt}</span>
                <span className="text-[11px] font-bold text-slate-400">
                  {OPTION_HINTS[opt]}
                </span>
              </div>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
};
