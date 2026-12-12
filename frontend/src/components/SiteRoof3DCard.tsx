import React from "react";
import {
  Compass,
  CubeFocus,
  Lightning,
  Ruler,
  ShieldWarning,
  Sun,
} from "@phosphor-icons/react";
import { Button } from "../design-system";
import type { SiteDossierSummary } from "../api/copilotApi";

interface SiteRoof3DCardProps {
  projectId: string;
  dossier: SiteDossierSummary;
  onExpand?: () => void;
  hideIframe?: boolean;
}

function directionDotColor(dir: string, az?: number | null): string {
  if (dir === "Flat" || az == null) return "#6E82B5";
  const diffSouth = Math.abs((((az - 180 + 540) % 360) - 180));
  if (diffSouth <= 45) return "#16844A";
  if (diffSouth <= 115) return "#D9820B";
  return "#567096";
}

export function buildView3dSrc(
  projectId: string,
  dossier: SiteDossierSummary,
  opts?: { mode?: string; compact?: boolean }
): string | undefined {
  const mode = opts?.mode ?? "faces";
  const compact = opts?.compact ?? true ? 1 : 0;
  if (dossier.has_3d_viewer) {
    return `/api/projects/${projectId}/view3d?mode=${encodeURIComponent(mode)}&compact=${compact}&address=${encodeURIComponent(dossier.address)}`;
  }
  if (dossier.mode === "mock") return undefined;
  if (dossier.lat && dossier.lng) {
    return `/map3d.html?lat=${dossier.lat}&lon=${dossier.lng}&colour=%23FFC043&title=${encodeURIComponent(
      dossier.formatted || dossier.address
    )}`;
  }
  return `/maps-viewer?address=${encodeURIComponent(dossier.address)}`;
}

/**
 * Inline Geo/3D Roof Render + Parameters Card (shared between Section 02 & Address ReviewSheet).
 */
export const SiteRoof3DCard: React.FC<SiteRoof3DCardProps> = ({
  projectId,
  dossier,
  onExpand,
  hideIframe = false,
}) => {
  const defaultMode = dossier.has_roof3d ? "model" : "faces";
  const embedSrc = buildView3dSrc(projectId, dossier, { mode: defaultMode, compact: true });
  const kwp =
    dossier.panel_kwp != null
      ? dossier.panel_kwp
      : dossier.max_panels != null
      ? Number((dossier.max_panels * 0.4).toFixed(1))
      : null;

  return (
    <div className="min-w-0 space-y-2.5 rounded-2xl border-2 border-[#C7D4F5] bg-[#F2F5FC] p-2.5 [overflow-wrap:anywhere] sm:p-3">
      {/* Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
          <span className="inline-flex items-center gap-1 rounded-lg bg-[#071B71] px-2.5 py-1 text-[11px] font-extrabold uppercase tracking-wide text-white">
            <CubeFocus size={13} weight="bold" className="text-[#FFC043]" />
            {dossier.has_lod2
              ? dossier.has_roof3d
                ? "LoD2 + 3D PV"
                : "LoD2 3D"
              : dossier.has_3d_viewer
              ? "Solar 3D"
              : embedSrc ? "OSM 3D" : "Measurements"}
          </span>
          {dossier.roof_form && (
            <span className="rounded-lg border-2 border-[#C7D4F5] bg-white px-2.5 py-1 text-xs font-extrabold text-[#071B71]">
              {dossier.roof_form}
            </span>
          )}
          {dossier.listed_building && (
            <span className="inline-flex items-center gap-1 rounded-lg border-2 border-[#DF2B2B] bg-[#FFF0F0] px-2.5 py-1 text-xs font-extrabold text-[#B41E1E]">
              <ShieldWarning size={13} weight="bold" />
              Listed Monument
            </span>
          )}
        </div>
        {onExpand && (
          <Button
            size="sm"
            variant="primary"
            leftIcon={<CubeFocus size={15} weight="bold" />}
            onClick={onExpand}
          >
            {embedSrc ? "Full 3D + Table" : "View measurements"}
          </Button>
        )}
      </div>

      {/* Embedded Interactive Three.js 3D Roof Render */}
      {!hideIframe && embedSrc && (
        <div className="overflow-hidden rounded-2xl border-2 border-[#1C36AD] bg-white">
          <iframe
            key={dossier.address}
            title="3D Roof & Solar Model"
            src={embedSrc}
            className="block h-[clamp(12rem,44dvh,20rem)] w-full"
          />
        </div>
      )}
      {!hideIframe && !embedSrc && (
        <p className="text-xs font-semibold text-[var(--reonic-navy)]">No 3D model is available for this address.</p>
      )}

      {/* Key Roof & PV Measurements Grid */}
      <div className="grid grid-cols-2 gap-1.5 sm:gap-2">
        {kwp != null && (
          <div className="rounded-xl border-2 border-[#F3C85C] bg-[#FFF6DC] px-3 py-2">
            <p className="flex items-center gap-1 text-[10px] font-extrabold uppercase tracking-wide text-[#8A5A00]">
              <Sun size={12} weight="bold" /> Max PV
            </p>
            <p className="mt-0.5 text-sm font-extrabold text-[#071B71]">
              {kwp} kWp
              {dossier.max_panels ? (
                <span className="ml-1 text-[11px] font-bold text-[#586A9C]">
                  ({dossier.max_panels} mod.)
                </span>
              ) : null}
            </p>
          </div>
        )}

        {(dossier.total_roof_area_m2 != null || dossier.footprint_m2 != null) && (
          <div className="rounded-xl border-2 border-[#C7D4F5] bg-white px-3 py-2">
            <p className="flex items-center gap-1 text-[10px] font-extrabold uppercase tracking-wide text-[#586A9C]">
              <Compass size={12} weight="bold" /> Area
            </p>
            <p className="mt-0.5 text-sm font-extrabold text-[#071B71]">
              {dossier.total_roof_area_m2 != null
                ? `${Math.round(dossier.total_roof_area_m2)} m² roof`
                : `${Math.round(dossier.footprint_m2!)} m² foot.`}
              {dossier.south_share_pct != null ? (
                <span className="ml-1 text-[11px] font-bold text-[#16844A]">
                  · {dossier.south_share_pct}% S
                </span>
              ) : null}
            </p>
          </div>
        )}

        {(dossier.eave_height_m != null || dossier.building_height_m != null) && (
          <div className="rounded-xl border-2 border-[#C7D4F5] bg-white px-3 py-2">
            <p className="flex items-center gap-1 text-[10px] font-extrabold uppercase tracking-wide text-[#586A9C]">
              <Ruler size={12} weight="bold" /> Heights
            </p>
            <p className="mt-0.5 text-sm font-extrabold text-[#071B71]">
              {dossier.eave_height_m != null && dossier.ridge_height_m != null
                ? `${dossier.eave_height_m} / ${dossier.ridge_height_m} m`
                : `${dossier.building_height_m} m`}
              {dossier.storeys ? (
                <span className="ml-1 text-[11px] font-bold text-[#586A9C]">
                  ({dossier.storeys} fl)
                </span>
              ) : null}
            </p>
          </div>
        )}

        {(dossier.grid_operator || (dossier.obstacles_count ?? 0) > 0 || (dossier.trees_count ?? 0) > 0) && (
          <div className="rounded-xl border-2 border-[#C7D4F5] bg-white px-3 py-2">
            <p className="flex items-center gap-1 text-[10px] font-extrabold uppercase tracking-wide text-[#586A9C]">
              <Lightning size={12} weight="bold" /> Site & VNB
            </p>
            <p className="mt-0.5 text-xs font-extrabold text-[#071B71]">
              {dossier.grid_operator || "Grid VNB"}
            </p>
            {((dossier.obstacles_count ?? 0) > 0 || (dossier.trees_count ?? 0) > 0) && (
              <p className="text-[10.5px] font-bold text-[#586A9C]">
                {dossier.obstacles_count ?? 0} roof obst · {dossier.trees_count ?? 0} trees
              </p>
            )}
          </div>
        )}
      </div>

      {/* Colored Roof Faces & Pitch / Direction Breakdown */}
      {dossier.faces && dossier.faces.length > 0 && (
        <div className="space-y-1.5">
          <p className="text-[10.5px] font-extrabold uppercase tracking-wider text-[#586A9C]">
            Roof faces ({dossier.faces.length})
          </p>
          <div className="grid grid-cols-1 gap-1.5">
            {dossier.faces.map((f) => (
              <div
                key={f.id}
                className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 rounded-xl border border-[#C7D4F5] bg-white px-2.5 py-1.5 text-xs"
              >
                <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                  <span
                    className="h-3 w-3 shrink-0 rounded-full border border-black/15"
                    style={{ backgroundColor: directionDotColor(f.direction, f.azimuth_deg) }}
                  />
                  <span className="font-extrabold text-[#071B71]">
                    {f.direction}
                    {f.azimuth_deg != null ? ` ${Math.round(f.azimuth_deg)}°` : ""}
                  </span>
                  <span className="font-bold text-[#394B82]">{Math.round(f.pitch_deg)}° pitch</span>
                </div>
                <div className="flex min-w-0 flex-wrap items-center gap-1.5 text-[11px] font-bold text-[#586A9C]">
                  <span className="font-extrabold text-[#071B71]">{Math.round(f.area_m2)} m²</span>
                  {f.eave_m ? <span>{f.eave_m}×{f.rafter_m ?? "?"}m</span> : null}
                  {f.sun_kwh_kw ? <span className="text-[#B76B00]">{f.sun_kwh_kw} kWh</span> : null}
                  {f.pv_n ? (
                    <span className="rounded bg-[#E9F0FF] px-1.5 py-0.5 text-[10px] font-extrabold text-[#071B71]">
                      {f.pv_n} PV
                    </span>
                  ) : null}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
