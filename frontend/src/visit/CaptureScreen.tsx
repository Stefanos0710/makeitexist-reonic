import React, { useEffect, useMemo, useRef, useState } from "react";
import { Camera, X, ImageSquare, ArrowsClockwise } from "@phosphor-icons/react";
import { Button } from "../design-system";
import { api, photoUrl, type DemoPhoto } from "./api";

const GROUPS: Record<string, string[]> = {
  Electrical: ["meter_cabinet_open", "meter_reading", "service_connection_box", "existing_wallbox"],
  "Heating & HP": [
    "heating_system", "heating_nameplate", "hot_water_tank", "hot_water_heater", "hp_outdoor_location",
    "hp_indoor_location", "wall_penetration_inside", "wall_penetration_outside", "solar_thermal", "passage_door_stairs",
  ],
  Roof: ["roof_overview", "roof_tile", "roof_asbestos_fibre_cement", "existing_pv", "scaffolding_area"],
};

interface Props {
  open: boolean;
  retakeOf?: string;
  onClose: () => void;
  onShot: (shot: { files?: File[]; demo?: string[] }) => void;
}

/**
 * The take-picture screen: the only full-screen view (Golden Rule). Shooting returns to the checklist at once.
 * On a phone the button opens the camera; on a laptop it opens a file picker. The demo tray shoots one of the
 * existing site-visit photos instead.
 */
export const CaptureScreen: React.FC<Props> = ({ open, retakeOf, onClose, onShot }) => {
  const [photos, setPhotos] = useState<DemoPhoto[]>([]);
  const [group, setGroup] = useState("Electrical");
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open && !photos.length) api.demoPhotos().then(setPhotos).catch(() => setPhotos([]));
  }, [open, photos.length]);

  const shown = useMemo(
    () => photos.filter((p) => group === "All" || (GROUPS[group] ?? []).includes(p.category)),
    [photos, group]
  );

  if (!open) return null;
  return (
    <div className="fixed inset-0 z-[60] flex flex-col bg-[#050B24] text-white">
      <div className="mx-auto flex w-full max-w-xl items-center justify-between px-4 pt-4">
        <div>
          <p className="text-[11px] font-extrabold tracking-wider text-[#FFC043] uppercase">
            {retakeOf ? "Retake" : "Camera"}
          </p>
          <p className="text-lg font-extrabold tracking-tight">{retakeOf ? "Retake the photo" : "Take a photo"}</p>
        </div>
        <Button size="sm" variant="onNavyOutline" leftIcon={<X size={16} weight="bold" />} onClick={onClose}>
          Close
        </Button>
      </div>

      <div className="mx-auto flex w-full max-w-xl flex-1 flex-col gap-4 overflow-y-auto px-4 py-4">
        <div className="relative flex aspect-[4/3] items-center justify-center overflow-hidden rounded-[22px] border-2 border-[#1C36AD] bg-[#0B1640]">
          {retakeOf ? (
            <>
              <img src={photoUrl(retakeOf)} className="absolute inset-0 h-full w-full object-cover opacity-35" />
              <div className="relative rounded-xl bg-black/60 px-3 py-2 text-center text-xs font-bold">
                <ArrowsClockwise size={18} weight="bold" className="mx-auto mb-1 text-[#FFC043]" />
                Tilt the phone slightly to avoid glare, no flash
              </div>
            </>
          ) : (
            <div className="text-center text-sm font-semibold text-[#B7C6F5]">
              <Camera size={40} weight="bold" className="mx-auto mb-2 text-[#FFC043]" />
              Point at the meter, cabinet, heating or roof
            </div>
          )}
          <div className="pointer-events-none absolute inset-6 rounded-2xl border-2 border-dashed border-white/25" />
        </div>

        <Button
          variant="gold"
          size="lg"
          fullWidth
          leftIcon={<Camera size={22} weight="bold" />}
          onClick={() => input.current?.click()}
        >
          Shutter (camera / file)
        </Button>
        <input
          ref={input}
          type="file"
          accept="image/jpeg,image/png"
          capture="environment"
          multiple
          hidden
          onChange={(e) => {
            const files = Array.from(e.target.files ?? []);
            e.target.value = "";
            if (files.length) onShot({ files });
          }}
        />

        <div>
          <div className="mb-2 flex items-center justify-between">
            <p className="flex items-center gap-1.5 text-xs font-extrabold tracking-wider text-[#FFC043] uppercase">
              <ImageSquare size={16} weight="bold" /> Demo photos · tap to shoot
            </p>
          </div>
          <div className="mb-3 flex flex-wrap gap-2">
            {["Electrical", "Heating & HP", "Roof", "All"].map((g) => (
              <button
                key={g}
                onClick={() => setGroup(g)}
                className={`cursor-pointer rounded-full border-2 px-3 py-1 text-xs font-extrabold ${
                  group === g ? "border-[#FFC043] bg-[#FFC043] text-[#071B71]" : "border-[#2D48C4] text-[#DCE5FF]"
                }`}
              >
                {g}
              </button>
            ))}
          </div>
          <div className="grid grid-cols-3 gap-2">
            {shown.map((p) => (
              <button
                key={p.file}
                title={p.description}
                onClick={() => onShot({ demo: [p.file] })}
                className="group relative aspect-[4/3] cursor-pointer overflow-hidden rounded-xl border-2 border-[#1C36AD] hover:border-[#FFC043]"
              >
                <img src={photoUrl(p.file)} loading="lazy" className="h-full w-full object-cover" />
                {p.generated && (
                  <span className="absolute top-1 left-1 rounded-md bg-[#FFC043] px-1.5 py-0.5 text-[9px] font-extrabold text-[#071B71] uppercase">
                    Test
                  </span>
                )}
                <span className="absolute inset-x-0 bottom-0 truncate bg-black/65 px-1.5 py-0.5 text-[10px] font-bold">
                  {p.description || p.category}
                </span>
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
