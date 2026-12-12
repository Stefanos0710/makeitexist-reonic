import React from "react";
import { Compass, Sun, Lightning, ArrowSquareOut, CubeFocus } from "@phosphor-icons/react";
import { Button, ReviewSheet } from "../design-system";
import type { SiteDossierSummary } from "../api/copilotApi";

interface Lod2ViewerModalProps {
  open: boolean;
  projectId: string;
  dossier: SiteDossierSummary | null | undefined;
  onClose: () => void;
}

export const Lod2ViewerModal: React.FC<Lod2ViewerModalProps> = ({
  open,
  projectId,
  dossier,
  onClose,
}) => {
  const addrParam = dossier?.address ? `?address=${encodeURIComponent(dossier.address)}` : "";
  const fullViewerHref = `/maps-viewer${addrParam}`;

  // Use Stefano's focused 3D Roof Solar viewer (/view3d) when Solar DSM / LoD2 mesh exists;
  // otherwise fall back cleanly to the free 3D MapLibre building map!
  const embedSrc =
    dossier?.has_3d_viewer
      ? `/api/projects/${projectId}/view3d`
      : dossier?.lat && dossier?.lng
      ? `/map3d.html?lat=${dossier.lat}&lon=${dossier.lng}&colour=%23FFC043&title=${encodeURIComponent(
          dossier.formatted || dossier.address
        )}`
      : fullViewerHref;

  return (
    <ReviewSheet
      open={open}
      eyebrow="Maps + 3D Roof Model"
      title={dossier?.formatted || dossier?.address || "3D Solar & LoD2 Overview"}
      onCompactToToast={onClose}
      footer={
        <div className="flex items-center justify-between gap-2">
          <Button variant="outline" size="md" onClick={onClose}>
            Close
          </Button>
          <a
            href={fullViewerHref}
            target="_blank"
            rel="noreferrer"
            className="reonic-tactile inline-flex h-12 items-center gap-2 rounded-2xl border-2 border-[#D4920E] border-b-[4px] bg-[#FFC043] px-4 text-sm font-extrabold text-[#071B71]"
          >
            <span>Open Full Dossier</span>
            <ArrowSquareOut size={18} weight="bold" />
          </a>
        </div>
      }
    >
      <div className="overflow-hidden rounded-2xl border-2 border-[#1C36AD] bg-white">
        <iframe
          title="3D Building Solar Viewer"
          src={embedSrc}
          className="h-[385px] w-full"
        />
      </div>

      {dossier && (
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
          {dossier.max_panels != null && (
            <div className="rounded-2xl border-2 border-[#C7D4F5] bg-white p-3">
              <p className="text-[11px] font-extrabold text-[#586A9C] uppercase">Max PV Size</p>
              <p className="mt-1 text-base font-extrabold text-[#071B71]">
                ~{Math.round(dossier.max_panels * 0.4)} kWp
              </p>
            </div>
          )}
          {dossier.sunshine_hours_yr != null && (
            <div className="rounded-2xl border-2 border-[#C7D4F5] bg-white p-3">
              <p className="flex items-center gap-1 text-[11px] font-extrabold text-[#586A9C] uppercase">
                <Sun size={13} weight="bold" className="text-[#D4920E]" /> Sun / yr
              </p>
              <p className="mt-1 text-base font-extrabold text-[#071B71]">
                {Math.round(dossier.sunshine_hours_yr)} hrs
              </p>
            </div>
          )}
          {dossier.footprint_m2 != null && (
            <div className="rounded-2xl border-2 border-[#C7D4F5] bg-white p-3">
              <p className="flex items-center gap-1 text-[11px] font-extrabold text-[#586A9C] uppercase">
                <Compass size={13} weight="bold" /> Footprint
              </p>
              <p className="mt-1 text-base font-extrabold text-[#071B71]">
                {Math.round(dossier.footprint_m2)} m²
              </p>
            </div>
          )}
          {dossier.roof_form && (
            <div className="rounded-2xl border-2 border-[#C7D4F5] bg-white p-3">
              <p className="flex items-center gap-1 text-[11px] font-extrabold text-[#586A9C] uppercase">
                <CubeFocus size={13} weight="bold" /> Roof Form
              </p>
              <p className="mt-1 text-base font-extrabold text-[#071B71]">
                {dossier.roof_form}
              </p>
            </div>
          )}
          {dossier.grid_operator && (
            <div className="col-span-2 rounded-2xl border-2 border-[#C7D4F5] bg-white p-3">
              <p className="flex items-center gap-1 text-[11px] font-extrabold text-[#586A9C] uppercase">
                <Lightning size={13} weight="bold" className="text-[#D4920E]" /> Grid Operator (VNB)
              </p>
              <p className="mt-1 truncate text-sm font-extrabold text-[#071B71]">
                {dossier.grid_operator}
              </p>
            </div>
          )}
        </div>
      )}
    </ReviewSheet>
  );
};
