import React from "react";
import { Button, ReviewSheet } from "../design-system";
import type { SiteDossierSummary } from "../api/copilotApi";
import { buildView3dSrc, SiteRoof3DCard } from "./SiteRoof3DCard";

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
  const embedSrc = dossier
    ? buildView3dSrc(projectId, dossier, {
        mode: dossier.has_roof3d ? "model" : "faces",
        compact: false,
      })
    : fullViewerHref;

  return (
    <ReviewSheet
      compact
      open={open}
      title="Roof measurements"
      subtitle={dossier?.formatted || dossier?.address}
      onCompactToToast={onClose}
      footer={
        <div className="flex items-center justify-end gap-2">
          <Button variant="primary" size="sm" onClick={onClose}>
            Done
          </Button>
        </div>
      }
    >
      {dossier && (
        <SiteRoof3DCard projectId={projectId} dossier={dossier} hideIframe />
      )}
      {embedSrc ? <div className="overflow-hidden rounded-2xl border border-line bg-white">
        <iframe
          key={dossier?.address}
          title="3D Building Solar Viewer"
          src={embedSrc}
          className="block h-[clamp(16rem,60dvh,34rem)] w-full"
        />
      </div> : <p className="text-sm text-muted">No 3D model is available for this offline address.</p>}
    </ReviewSheet>
  );
};
