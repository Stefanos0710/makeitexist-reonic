import React, { useEffect, useState } from "react";
import { MapPin, Compass, Crosshair } from "@phosphor-icons/react";
import { Button, ReviewSheet } from "../design-system";

interface SettingsAddressSheetProps {
  open: boolean;
  customerName: string;
  phone: string;
  address: string;
  live: boolean;
  onClose: () => void;
  onSaveMetadata: (next: { name: string; phone: string }) => Promise<void>;
  onPinAddress: (address: string) => void;
}

export const SettingsAddressSheet: React.FC<SettingsAddressSheetProps> = ({
  open,
  customerName,
  phone,
  address,
  live,
  onClose,
  onSaveMetadata,
  onPinAddress,
}) => {
  const [nameDraft, setNameDraft] = useState(customerName);
  const [phoneDraft, setPhoneDraft] = useState(phone);
  const [addrDraft, setAddrDraft] = useState(address || "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    setNameDraft(customerName);
    setPhoneDraft(phone);
    setAddrDraft(address || "");
    setError("");
  }, [customerName, phone, address, open]);

  const hasContactChanges = nameDraft.trim() !== customerName || phoneDraft.trim() !== phone;
  const save = async (pin: boolean) => {
    setSaving(true);
    setError("");
    try {
      if (hasContactChanges) await onSaveMetadata({ name: nameDraft.trim() || customerName, phone: phoneDraft.trim() });
      if (pin) onPinAddress(addrDraft.trim());
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save customer information");
    } finally {
      setSaving(false);
    }
  };

  return (
    <ReviewSheet
      open={open}
      eyebrow="Site & Maps Agent"
      title="Customer & Address Pin"
      onCompactToToast={onClose}
      footer={
        <div className="flex items-center justify-between gap-2">
          <Button variant="outline" size="md" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="gold"
            size="md"
            disabled={saving || addrDraft.trim().length < 3}
            leftIcon={<MapPin size={18} weight="bold" />}
            onClick={() => void save(true)}
          >
            Pin & Run Maps AI
          </Button>
        </div>
      }
    >
      {error && <p role="alert" className="text-sm text-[var(--status-danger)]">{error}</p>}
      {/* Metadata */}
      <div className="rounded-2xl border-2 border-[#C7D4F5] bg-white p-3.5">
        <p className="mb-2 text-xs font-extrabold tracking-wider text-[#13288A] uppercase">
          Customer Info
        </p>
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-bold text-[#586A9C]">Family Name</label>
            <input
              value={nameDraft}
              onChange={(e) => setNameDraft(e.target.value)}
              className="h-11 w-full rounded-xl border-2 border-[#C7D4F5] bg-[#F8FAFF] px-3 text-sm font-extrabold text-[#071B71] outline-none focus:border-[#071B71]"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-bold text-[#586A9C]">Phone</label>
            <input
              value={phoneDraft}
              type="tel"
              placeholder="Optional phone number"
              onChange={(e) => setPhoneDraft(e.target.value)}
              className="h-11 w-full rounded-xl border-2 border-[#C7D4F5] bg-[#F8FAFF] px-3 text-sm font-extrabold text-[#071B71] outline-none focus:border-[#071B71]"
            />
          </div>
        </div>
        <Button size="sm" variant="outline" className="mt-3" disabled={saving || !hasContactChanges}
          onClick={() => void save(false)}>
          {saving ? "Saving…" : "Save customer details"}
        </Button>
      </div>

      {/* Address Pin Picker */}
      <div className="rounded-2xl border-2 border-[#C7D4F5] bg-white p-3.5">
        <div className="mb-2 flex items-center justify-between">
          <p className="text-xs font-extrabold tracking-wider text-[#13288A] uppercase">
            Building Address
          </p>
          <span className="inline-flex items-center gap-1 rounded-full bg-[#E6ECFF] px-2 py-0.5 text-[11px] font-extrabold text-[#071B71]">
            <Compass size={13} weight="bold" />
            Solar + LoD2 + BLfD
          </span>
        </div>

        <input
          value={addrDraft}
          onChange={(e) => setAddrDraft(e.target.value)}
          placeholder="Street name & number, postcode city…"
          className="h-11 w-full rounded-xl border-2 border-[#071B71] bg-white px-3 text-sm font-extrabold text-[#071B71] outline-none"
        />

        {live && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="mt-2"
            onClick={() => setAddrDraft("Preysingstra\u00dfe 64, 81667 M\u00fcnchen")}
          >
            Use demo: Preysingstra&szlig;e 64
          </Button>
        )}

        {/* Map Pin Visual */}
        <div className="relative mt-3 h-32 overflow-hidden rounded-2xl border-2 border-[#C7D4F5] bg-[#DCE7FF]">
          <div
            className="absolute inset-0 opacity-45"
            style={{
              backgroundImage:
                "linear-gradient(to right, #FFFFFF 2px, transparent 2px), linear-gradient(to bottom, #FFFFFF 2px, transparent 2px)",
              backgroundSize: "30px 30px",
            }}
          />
          <div className="absolute top-1/2 left-1/2 flex -translate-x-1/2 -translate-y-1/2 flex-col items-center">
            <div className="flex h-11 w-11 items-center justify-center rounded-full border-3 border-white bg-[#071B71] text-[#FFC043] shadow-lg">
              <MapPin size={22} weight="bold" />
            </div>
            <span className="mt-1 max-w-[260px] truncate rounded-full border-2 border-[#071B71] bg-white px-2.5 py-0.5 text-[11px] font-extrabold text-[#071B71]">
              {addrDraft}
            </span>
          </div>
          <span className="absolute right-2.5 bottom-2 inline-flex items-center gap-1 rounded-xl border-2 border-[#C7D4F5] bg-white/95 px-2 py-0.5 text-[10px] font-extrabold text-[#071B71]">
            <Crosshair size={13} weight="bold" />
            Runs in Toast Queue
          </span>
        </div>
      </div>
    </ReviewSheet>
  );
};
