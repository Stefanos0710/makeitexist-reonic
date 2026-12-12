import React, { useEffect, useId, useState } from "react";
import { MapPin } from "@phosphor-icons/react";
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
  const fieldId = useId();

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
      if (pin) onPinAddress(addrDraft.trim().replace(/\s*\n\s*/g, " "));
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
      title="Customer & address"
      onCompactToToast={onClose}
      footer={
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Button variant="outline" size="sm" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="gold"
            size="sm"
            disabled={saving || addrDraft.trim().length < 3}
            leftIcon={<MapPin size={16} weight="bold" />}
            onClick={() => void save(true)}
          >
            Pin & analyze
          </Button>
        </div>
      }
    >
      {error && <p role="alert" className="[overflow-wrap:anywhere] text-sm text-[var(--status-danger)]">{error}</p>}
      {/* Metadata */}
      <div className="rounded-2xl border-2 border-[#C7D4F5] bg-white p-3">
        <p className="mb-2 text-xs font-extrabold tracking-wider text-[#13288A] uppercase">
          Customer Info
        </p>
        <div className="grid grid-cols-1 gap-2.5 min-[420px]:grid-cols-2">
          <div className="min-w-0">
            <label htmlFor={`${fieldId}-name`} className="mb-1 block text-xs font-bold text-[#586A9C]">Family name</label>
            <input
              id={`${fieldId}-name`}
              autoComplete="family-name"
              value={nameDraft}
              onChange={(e) => setNameDraft(e.target.value)}
              className="h-11 w-full rounded-xl border-2 border-[#C7D4F5] bg-[#F8FAFF] px-2.5 text-base font-semibold text-[#071B71] outline-none focus:border-[#071B71]"
            />
          </div>
          <div className="min-w-0">
            <label htmlFor={`${fieldId}-phone`} className="mb-1 block text-xs font-bold text-[#586A9C]">Phone (optional)</label>
            <input
              id={`${fieldId}-phone`}
              value={phoneDraft}
              type="tel"
              autoComplete="tel"
              onChange={(e) => setPhoneDraft(e.target.value)}
              className="h-11 w-full rounded-xl border-2 border-[#C7D4F5] bg-[#F8FAFF] px-2.5 text-base font-semibold text-[#071B71] outline-none focus:border-[#071B71]"
            />
          </div>
        </div>
        <Button size="sm" variant="outline" className="mt-3" disabled={saving || !hasContactChanges}
          onClick={() => void save(false)}>
          {saving ? "Saving…" : "Save customer details"}
        </Button>
      </div>

      <div className="rounded-2xl border-2 border-[#C7D4F5] bg-white p-3">
        <label htmlFor={`${fieldId}-address`} className="mb-2 block text-xs font-extrabold tracking-wider text-[#13288A] uppercase">
          Building address
        </label>
        <textarea
          id={`${fieldId}-address`}
          value={addrDraft}
          autoComplete="street-address"
          rows={2}
          onChange={(e) => setAddrDraft(e.target.value)}
          placeholder="Street, number, postcode and city"
          className="block w-full resize-y rounded-xl border-2 border-[#C7D4F5] bg-white px-2.5 py-2 text-base font-semibold text-[#071B71] outline-none focus:border-[#071B71]"
        />
        {live && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="mt-2"
            onClick={() => setAddrDraft("Preysingstraße 64, 81667 München")}
          >
            Use demo: Preysingstraße 64
          </Button>
        )}
        <p className="mt-2 text-xs font-semibold text-[#586A9C]">
          Roof, solar and monument findings appear in the review queue.
        </p>
      </div>
    </ReviewSheet>
  );
};
