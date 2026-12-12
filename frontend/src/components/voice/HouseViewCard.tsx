import React, { useEffect, useState } from "react";
import { ArrowsOut, Cube, FilmSlate, SplitHorizontal } from "@phosphor-icons/react";
import { Button, SectionCard } from "../../design-system";
import { houseLinks, type HouseLinks } from "../../api/voiceApi";

type HouseMode = "video" | "before_after" | "model3d";

/**
 * House view from the conversation: narrated house video (stock footage + sample photos + this visit's specs,
 * ElevenLabs voice-over), before/after drag compare and the data-driven 3D model. Illustrations, not evidence.
 */
export const HouseViewCard: React.FC<{ visitKey: string }> = ({ visitKey }) => {
  const [links, setLinks] = useState<HouseLinks | null>(null);
  const [mode, setMode] = useState<HouseMode>("video");
  const [error, setError] = useState(false);

  useEffect(() => {
    setLinks(null);
    setError(false);
    houseLinks(visitKey).then(setLinks).catch(() => setError(true));
  }, [visitKey]);

  const src = links ? (mode === "before_after" ? links.before_after : mode === "model3d" ? links.model3d : links.video) : null;
  const tabs: { id: HouseMode; label: string; icon: React.ReactNode; show: boolean }[] = [
    { id: "video", label: "House video", icon: <FilmSlate size={16} weight="bold" />, show: true },
    { id: "before_after", label: "Before / after", icon: <SplitHorizontal size={16} weight="bold" />, show: !!links?.before_after },
    { id: "model3d", label: "3D model", icon: <Cube size={16} weight="bold" />, show: true },
  ];

  return (
    <SectionCard
      eyebrow="House view · from the conversation"
      title="The House"
      subtitle="Narrated video · before / after · 3D model"
      icon={<FilmSlate size={22} weight="bold" />}
      iconTone="royal"
      collapsible
      headerRight={
        links ? (
          <Button
            size="sm"
            variant="outline"
            aria-label="Open the house video full screen"
            onClick={() => window.open(mode === "video" ? links.video_fullscreen : src ?? links.video_fullscreen, "_blank", "noopener")}
          >
            <ArrowsOut size={18} weight="bold" />
          </Button>
        ) : undefined
      }
    >
      <div className="space-y-3">
        <div className="flex flex-wrap gap-2">
          {tabs.filter((t) => t.show).map((t) => (
            <Button
              key={t.id}
              size="sm"
              variant={mode === t.id ? "primary" : "secondary"}
              leftIcon={t.icon}
              onClick={() => setMode(t.id)}
            >
              {t.label}
            </Button>
          ))}
        </div>
        <div className="overflow-hidden rounded-2xl border-2 border-[#C7D4F5] bg-[#071B71]">
          {error ? (
            <p className="p-4 text-sm font-extrabold text-white">House view needs the voice API (port 8001).</p>
          ) : src ? (
            <iframe
              key={src}
              title="House view"
              src={src}
              className="block aspect-[4/5] w-full sm:aspect-[16/10]"
              allow="autoplay; fullscreen"
              allowFullScreen
            />
          ) : (
            <p className="p-4 text-sm font-extrabold text-white">Building the house view from the conversation…</p>
          )}
        </div>
        <p className="text-xs font-bold text-[#586A9C]">
          Stock footage, sample photos and ElevenLabs renders are illustrations — evidence stays the quotes and photos
          in the checklist.
        </p>
      </div>
    </SectionCard>
  );
};
