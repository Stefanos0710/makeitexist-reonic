import React, { useState } from "react";
import { DownloadSimple, PhoneCall, Microphone } from "@phosphor-icons/react";
import { Button, CalloutBanner } from "../../design-system";
import { miaLink } from "../../api/voiceApi";

interface MiaCardProps {
  visitKey: string;
  openCount: number;
  busy: boolean;
  onPull: () => void;
}

/**
 * "Before you leave" voice agent (ElevenLabs, EN/DE). The live call opens on its own page because browsers only
 * grant the microphone to top-level pages; "Add to checklist" there returns here with ?mia=<conversation id>.
 */
export const MiaCard: React.FC<MiaCardProps> = ({ visitKey, openCount, busy, onPull }) => {
  const [error, setError] = useState<string | null>(null);

  const call = async () => {
    setError(null);
    try {
      const { url } = await miaLink(visitKey);
      window.open(url, "_blank", "noopener");
    } catch (e) {
      setError("Mia is not reachable — start the voice API (port 8001) and check ELEVENLABS_AGENT_ID.");
    }
  };

  return (
    <div className="space-y-2.5 rounded-2xl border-2 border-[#C7D4F5] bg-[#F2F5FC] p-3">
      <div className="flex items-center gap-2 text-[#071B71]">
        <Microphone size={20} weight="bold" />
        <span className="text-sm font-extrabold">Mia · voice agent</span>
        <span className="ml-auto text-xs font-extrabold text-[#586A9C]">
          {openCount > 0 ? `${openCount} open` : "nothing open"} · EN / DE
        </span>
      </div>
      <p className="text-xs font-bold text-[#586A9C]">
        Before you leave, Mia calls and asks only what is still open — conflicts first. Answers come back with the
        caller's own words as evidence.
      </p>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="primary" leftIcon={<PhoneCall size={16} weight="bold" />} onClick={call}>
          Talk to Mia
        </Button>
        <Button
          size="sm"
          variant="outline"
          leftIcon={<DownloadSimple size={16} weight="bold" />}
          onClick={onPull}
          disabled={busy}
        >
          {busy ? "Pulling in…" : "Pull in Mia's call"}
        </Button>
      </div>
      {error && <CalloutBanner tone="danger" title="Voice agent offline" summary={error} details={error} />}
    </div>
  );
};
