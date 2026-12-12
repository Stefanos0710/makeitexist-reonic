import React, { useState } from "react";
import { DownloadSimple, PhoneCall, Microphone, TextT } from "@phosphor-icons/react";
import { Button } from "../../design-system";
import { VoiceNoteButton } from "./VoiceNoteButton";
import { TypedNoteBox } from "./TypedNoteBox";

interface VoiceAgentCardProps {
  name: string;
  openCount: number;
  busy: boolean;
  onTalk: () => void;
  onPull: () => void;
  /** inline outcome of the last pull (errors / nothing new) */
  note?: string | null;
  noteBusy: boolean;
  onVoiceNote: (audio: Blob) => void;
  onNoteError: (message: string) => void;
  onTypedNote: (text: string) => void;
}

/** Section 05 entry point for the in-app voice agent (same call as the microphone button next to the camera). */
export const VoiceAgentCard: React.FC<VoiceAgentCardProps> = ({ name, openCount, busy, onTalk, onPull, note, noteBusy, onVoiceNote, onNoteError, onTypedNote }) => {
  const [typing, setTyping] = useState(false);
  return (
  <div className="space-y-2.5 rounded-2xl border-2 border-[#C7D4F5] bg-[#F2F5FC] p-3">
    <div className="flex items-center gap-2 text-[#071B71]">
      <Microphone size={20} weight="bold" />
      <span className="text-sm font-extrabold">{name} · voice agent</span>
      <span className="ml-auto text-xs font-extrabold text-[#586A9C]">
        {openCount > 0 ? `${openCount} open` : "nothing open"} · EN / DE
      </span>
    </div>
    <p className="text-xs font-bold text-[#586A9C]">
      Before you leave, {name} asks only what is still open — conflicts first. Or record a quick voice note yourself. Answers come back with
      the speaker's own words as evidence.
    </p>
    <div className="flex flex-wrap gap-2">
      <Button size="sm" variant="primary" leftIcon={<PhoneCall size={16} weight="bold" />} onClick={onTalk}>
        Talk to {name}
      </Button>
      <Button size="sm" variant="outline" leftIcon={<DownloadSimple size={16} weight="bold" />} onClick={onPull} disabled={busy}>
        {busy ? "Adding answers…" : "Pull in last call"}
      </Button>
      <VoiceNoteButton busy={noteBusy} onRecorded={onVoiceNote} onError={onNoteError} />
      <Button size="sm" variant={typing ? "primary" : "outline"} leftIcon={<TextT size={16} weight="bold" />} onClick={() => setTyping((t) => !t)}>
        Type a note
      </Button>
    </div>
    {typing && <TypedNoteBox busy={noteBusy} onSend={onTypedNote} onClose={() => setTyping(false)} />}
    {note && <p className="rounded-xl border-2 border-[#C7D4F5] bg-white px-3 py-2 text-xs font-extrabold text-[#13288A]">{note}</p>}
  </div>
);
};
