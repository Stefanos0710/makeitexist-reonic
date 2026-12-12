import React, { useEffect, useState } from "react";
import { MapPin, Compass, Crosshair } from "@phosphor-icons/react";
import { Button, ReviewSheet } from "../design-system";
import { copilotApi, type DemoAddress } from "../api/copilotApi";

interface SettingsAddressSheetProps {
  open: boolean;
  customerName: string;
  phone: string;
  address: string;
  onClose: () => void;
  onSaveMetadata: (next: { name: string; phone: string }) => void;
  onPinAddress: (address: string) => void;
}

export const SettingsAddressSheet: React.FC<SettingsAddressSheetProps> = ({
  open,
  customerName,
  phone,
  address,
  onClose,
  onSaveMetadata,
  onPinAddress,
}) => {
  const [nameDraft, setNameDraft] = useState(customerName);
  const [phoneDraft, setPhoneDraft] = useState(phone);
  const [addrDraft, setAddrDraft] = useState(address || "Prinzregentenstraße 60, 81675 München");
  const [presets, setPresets] = useState<DemoAddress[]>([]);

  useEffect(() => {
    setNameDraft(customerName);
    setPhoneDraft(phone);
    if (address) setAddrDraft(address);
  }, [customerName, phone, address, open]);

  useEffect(() => {
    if (!open) return;
    copilotApi
      .demoAddresses()
      .then(setPresets)
      .catch(() =>
        setPresets([
          { address: "Marienplatz 8, 80331 München", fixture: true },
          { address: "Prinzregentenstraße 60, 81675 München", fixture: true },
          { address: "Werner-Heisenberg-Allee 25, 80939 München", fixture: true },
        ])
      );
  }, [open]);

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
            disabled={addrDraft.trim().length < 3}
            leftIcon={<MapPin size={18} weight="bold" />}
            onClick={() => {
              onSaveMetadata({ name: nameDraft.trim() || customerName, phone: phoneDraft });
              onPinAddress(addrDraft.trim());
              onClose();
            }}
          >
            Pin & Run Maps AI
          </Button>
        </div>
      }
    >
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
              onChange={(e) => setPhoneDraft(e.target.value)}
              className="h-11 w-full rounded-xl border-2 border-[#C7D4F5] bg-[#F8FAFF] px-3 text-sm font-extrabold text-[#071B71] outline-none focus:border-[#071B71]"
            />
          </div>
        </div>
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
          placeholder="Street number, postcode city…"
          className="h-11 w-full rounded-xl border-2 border-[#071B71] bg-white px-3 text-sm font-extrabold text-[#071B71] outline-none"
        />

        {presets.length > 0 && (
          <div className="mt-2 flex flex-wrap gap-1.5">
            {presets.map((p) => (
              <button
                key={p.address}
                type="button"
                onClick={() => setAddrDraft(p.address)}
                className={`reonic-tactile cursor-pointer rounded-xl border-2 border-b-[3px] px-2.5 py-1 text-xs font-extrabold active:border-b-2 ${
                  addrDraft === p.address
                    ? "border-[#04104A] bg-[#071B71] text-white"
                    : "border-[#C7D4F5] bg-[#F2F5FC] text-[#071B71] hover:bg-[#E6ECFF]"
                }`}
              >
                {p.address.split(",")[0]}
              </button>
            ))}
          </div>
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
