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
  compactPreview?: boolean;
}

function directionDotColor(dir: string, az?: number | null): string {
  if (dir === "Flat" || az == null) return "var(--color-muted)";
  const diffSouth = Math.abs((((az - 180 + 540) % 360) - 180));
  if (diffSouth <= 45) return "var(--color-green)";
  if (diffSouth <= 115) return "var(--color-amber)";
  return "var(--color-action)";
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
  compactPreview = false,
}) => {
  const defaultMode = compactPreview ? "photo" : dossier.has_roof3d ? "model" : "faces";
  const embedSrc = buildView3dSrc(projectId, dossier, { mode: defaultMode, compact: true });
  const kwp =
    dossier.panel_kwp != null
      ? dossier.panel_kwp
      : dossier.max_panels != null
      ? Number((dossier.max_panels * 0.4).toFixed(1))
      : null;

  return (
    <div className="min-w-0 space-y-2.5 rounded-2xl border border-line bg-canvas p-2.5 [overflow-wrap:anywhere] sm:p-3">
      {/* Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
          {compactPreview ? (
            <h2 className="inline-flex items-center gap-1.5 text-sm font-semibold text-ink">
              <CubeFocus size={17} className="text-link" />
              Property in 3D
            </h2>
          ) : (
            <span className="inline-flex items-center gap-1 rounded-full bg-blue-soft px-2.5 py-1 text-xs font-semibold text-link">
              <CubeFocus size={13} weight="regular" className="text-link" />
              {dossier.has_lod2
                ? dossier.has_roof3d
                  ? "LoD2 + 3D PV"
                  : "LoD2 3D"
                : dossier.has_3d_viewer
                ? "Solar 3D"
                : embedSrc ? "OSM 3D" : "Measurements"}
            </span>
          )}
          {dossier.roof_form && (
            <span className="rounded-lg border border-line bg-white px-2.5 py-1 text-xs font-semibold text-ink">
              {dossier.roof_form}
            </span>
          )}
          {dossier.listed_building && (
            <span className="inline-flex items-center gap-1 rounded-lg border border-red bg-red-soft px-2.5 py-1 text-xs font-semibold text-red">
              <ShieldWarning size={13} weight="regular" />
              Listed Monument
            </span>
          )}
        </div>
        {onExpand && (
          <Button
            size="sm"
            variant={compactPreview ? "secondary" : "primary"}
            leftIcon={<CubeFocus size={15} weight="regular" />}
            onClick={onExpand}
          >
            {compactPreview ? "Expand" : embedSrc ? "Full 3D + Table" : "View measurements"}
          </Button>
        )}
      </div>

      {/* Embedded Interactive Three.js 3D Roof Render */}
      {!hideIframe && embedSrc && (
        <div className="overflow-hidden rounded-2xl border border-line bg-white">
          <iframe
            key={embedSrc}
            title="3D Roof & Solar Model"
            src={embedSrc}
            loading={compactPreview ? "lazy" : undefined}
            className={`block w-full ${compactPreview ? "h-[clamp(16rem,37dvh,22rem)]" : "h-[clamp(12rem,44dvh,20rem)]"}`}
          />
        </div>
      )}
      {!hideIframe && !embedSrc && (
        <p className="text-xs font-semibold text-ink">No 3D model is available for this address.</p>
      )}

      {!compactPreview && <div className="grid grid-cols-2 gap-1.5 sm:gap-2">
        {kwp != null && (
          <div className="rounded-control bg-amber-soft px-3 py-2.5">
            <p className="flex items-center gap-1 text-xs font-medium text-amber">
              <Sun size={12} weight="regular" /> Max PV
            </p>
            <p className="mt-1 text-[15px] font-semibold tabular-nums text-ink">
              {kwp} kWp
              {dossier.max_panels ? (
                <span className="ml-1 text-[11px] font-bold text-muted">
                  ({dossier.max_panels} modules)
                </span>
              ) : null}
            </p>
          </div>
        )}

        {(dossier.total_roof_area_m2 != null || dossier.footprint_m2 != null) && (
          <div className="rounded-control bg-blue-soft px-3 py-2.5">
            <p className="flex items-center gap-1 text-xs font-medium text-muted">
              <Compass size={12} weight="regular" /> Area
            </p>
            <p className="mt-1 text-[15px] font-semibold tabular-nums text-ink">
              {dossier.total_roof_area_m2 != null
                ? `${Math.round(dossier.total_roof_area_m2)} m² roof`
                : `${Math.round(dossier.footprint_m2!)} m² foot.`}
              {dossier.south_share_pct != null ? (
                <span className="ml-1 text-[11px] font-bold text-green">
                  · {dossier.south_share_pct}% S
                </span>
              ) : null}
            </p>
          </div>
        )}

        {(dossier.eave_height_m != null || dossier.building_height_m != null) && (
          <div className="rounded-control bg-green-soft px-3 py-2.5">
            <p className="flex items-center gap-1 text-xs font-medium text-muted">
              <Ruler size={12} weight="regular" /> Heights
            </p>
            <p className="mt-1 text-[15px] font-semibold tabular-nums text-ink">
              {dossier.eave_height_m != null && dossier.ridge_height_m != null
                ? `${dossier.eave_height_m} / ${dossier.ridge_height_m} m`
                : `${dossier.building_height_m} m`}
              {dossier.storeys ? (
                <span className="ml-1 text-[11px] font-bold text-muted">
                  ({dossier.storeys} fl)
                </span>
              ) : null}
            </p>
          </div>
        )}

        {(dossier.grid_operator || (dossier.obstacles_count ?? 0) > 0 || (dossier.trees_count ?? 0) > 0) && (
          <div className="rounded-control bg-well px-3 py-2.5">
            <p className="flex items-center gap-1 text-xs font-medium text-muted">
              <Lightning size={12} weight="regular" /> Site & VNB
            </p>
            <p className="mt-0.5 text-xs font-semibold text-ink">
              {dossier.grid_operator || "Grid VNB"}
            </p>
            {((dossier.obstacles_count ?? 0) > 0 || (dossier.trees_count ?? 0) > 0) && (
              <p className="text-[10.5px] font-bold text-muted">
                {dossier.obstacles_count ?? 0} roof obst · {dossier.trees_count ?? 0} trees
              </p>
            )}
          </div>
        )}
      </div>}

      {/* Colored Roof Faces & Pitch / Direction Breakdown */}
      {!compactPreview && dossier.faces && dossier.faces.length > 0 && (
        <div className="space-y-1.5">
          <p className="text-[10.5px] font-semibold uppercase tracking-wider text-muted">
            Roof faces ({dossier.faces.length})
          </p>
          <div className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-paper">
            {dossier.faces.map((f) => (
              <div
                key={f.id}
                className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 px-3 py-2.5 text-sm"
              >
                <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                  <span
                    className="h-3 w-3 shrink-0 rounded-full border border-black/15"
                    style={{ backgroundColor: directionDotColor(f.direction, f.azimuth_deg) }}
                  />
                  <span className="font-semibold text-ink">
                    {f.direction}
                    {f.azimuth_deg != null ? ` ${Math.round(f.azimuth_deg)}°` : ""}
                  </span>
                  <span className="font-bold text-subtle">{Math.round(f.pitch_deg)}° pitch</span>
                </div>
                <div className="flex min-w-0 flex-wrap items-center gap-1.5 text-[11px] font-bold text-muted">
                  <span className="font-semibold text-ink">{Math.round(f.area_m2)} m²</span>
                  {f.eave_m ? <span>{f.eave_m}×{f.rafter_m ?? "?"}m</span> : null}
                  {f.sun_kwh_kw ? <span className="text-amber">{f.sun_kwh_kw} kWh</span> : null}
                  {f.pv_n ? (
                    <span className="rounded bg-blue-soft px-1.5 py-0.5 text-[10px] font-semibold text-ink">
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
