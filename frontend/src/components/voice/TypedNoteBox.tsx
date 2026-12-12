import React, { useState } from "react";
import { PaperPlaneRight, X } from "@phosphor-icons/react";
import { Button } from "../../design-system";

interface TypedNoteBoxProps {
  busy: boolean;
  onSend: (text: string) => void;
  onClose: () => void;
}

/** Type instead of speaking: same checklist path as a voice note (evidence "Typed note"). Enter sends, Shift+Enter = new line. */
export const TypedNoteBox: React.FC<TypedNoteBoxProps> = ({ busy, onSend, onClose }) => {
  const [text, setText] = useState("");
  const send = () => {
    const t = text.trim();
    if (!t || busy) return;
    onSend(t);
    setText("");
  };
  return (
    <div className="space-y-2 rounded-xl border-2 border-[#C7D4F5] bg-white p-2.5">
      <label htmlFor="typed-note" className="block text-xs font-extrabold text-[#071B71]">
        Type a note
      </label>
      <textarea
        id="typed-note"
        rows={3}
        maxLength={2000}
        value={text}
        autoFocus
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            send();
          }
        }}
        placeholder="e.g. No competing offer for this house. Meter cabinet is in the hallway."
        className="w-full resize-none rounded-xl border-2 border-[#C7D4F5] bg-[#F2F5FC] px-3 py-2 text-sm font-bold text-[#071B71] placeholder:text-[#586A9C] focus:border-[#13288A] focus:outline-none"
      />
      <div className="flex gap-2">
        <Button size="sm" variant="primary" leftIcon={<PaperPlaneRight size={16} weight="bold" />} onClick={send} disabled={busy || !text.trim()}>
          {busy ? "Reading note…" : "Add to checklist"}
        </Button>
        <Button size="sm" variant="ghost" leftIcon={<X size={16} weight="bold" />} onClick={onClose}>
          Close
        </Button>
      </div>
    </div>
  );
};
