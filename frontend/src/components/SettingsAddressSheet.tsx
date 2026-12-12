import React, { useState } from "react";
import { MapPin, Check, Compass, Crosshair } from "@phosphor-icons/react";
import { Button, ReviewSheet } from "../design-system";
import { SAMPLE_ADDRESSES } from "../data/mockVisit";

interface SettingsAddressSheetProps {
  open: boolean;
  customerName: string;
  phone: string;
  address: string;
  onClose: () => void;
  onSaveMetadata: (next: { customerName: string; phone: string }) => void;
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
  const [addrDraft, setAddrDraft] = useState(address || SAMPLE_ADDRESSES[0]);

  return (
    <ReviewSheet
      open={open}
      eyebrow="Project Settings & Site Location"
      title="Metadata & Address Pin"
      subtitle="Pinning the house triggers automatic Google Maps solar, roof-area & subsidy lookup."
      onCompactToToast={onClose}
      footer={
        <div className="flex items-center justify-between gap-2">
          <Button variant="outline" size="md" onClick={onClose}>
            Close
          </Button>
          <Button
            variant="gold"
            size="md"
            leftIcon={<MapPin size={18} weight="bold" />}
            onClick={() => {
              onSaveMetadata({ customerName: nameDraft, phone: phoneDraft });
              onPinAddress(addrDraft);
              onClose();
            }}
          >
            Pin Address & Analyze
          </Button>
        </div>
      }
    >
      {/* Customer Metadata */}
      <div className="rounded-2xl border-2 border-[#C7D4F5] bg-white p-3.5">
        <p className="mb-2.5 text-xs font-extrabold tracking-wider text-[#13288A] uppercase">
          Customer Metadata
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

      {/* Google-Maps-Style Pin Picker */}
      <div className="rounded-2xl border-2 border-[#C7D4F5] bg-white p-3.5">
        <div className="mb-2.5 flex items-center justify-between">
          <p className="text-xs font-extrabold tracking-wider text-[#13288A] uppercase">
            Pin House on Map (Google Maps Agent)
          </p>
          <span className="inline-flex items-center gap-1 rounded-full bg-[#E6ECFF] px-2 py-0.5 text-[11px] font-extrabold text-[#071B71]">
            <Compass size={13} weight="bold" />
            Solar API
          </span>
        </div>

        <input
          value={addrDraft}
          onChange={(e) => setAddrDraft(e.target.value)}
          placeholder="Search street, postal code, city…"
          className="h-11 w-full rounded-xl border-2 border-[#071B71] bg-white px-3 text-sm font-extrabold text-[#071B71] outline-none"
        />

        {/* Quick presets */}
        <div className="mt-2 flex flex-wrap gap-1.5">
          {SAMPLE_ADDRESSES.map((preset) => (
            <button
              key={preset}
              type="button"
              onClick={() => setAddrDraft(preset)}
              className={`cursor-pointer rounded-xl border-2 px-2.5 py-1 text-xs font-extrabold transition ${
                addrDraft === preset
                  ? "border-[#071B71] bg-[#071B71] text-white"
                  : "border-[#C7D4F5] bg-[#F2F5FC] text-[#071B71] hover:bg-[#E6ECFF]"
              }`}
            >
              {preset.split(",")[0]}
            </button>
          ))}
        </div>

        {/* Stylized Map Canvas */}
        <div className="relative mt-3 h-40 overflow-hidden rounded-2xl border-2 border-[#C7D4F5] bg-[#DCE7FF]">
          {/* Subtle street grid */}
          <div
            className="absolute inset-0 opacity-45"
            style={{
              backgroundImage:
                "linear-gradient(to right, #FFFFFF 2px, transparent 2px), linear-gradient(to bottom, #FFFFFF 2px, transparent 2px)",
              backgroundSize: "34px 34px",
            }}
          />
          {/* Stylized House Roof Polygon */}
          <div className="absolute top-1/2 left-1/2 flex -translate-x-1/2 -translate-y-1/2 flex-col items-center">
            <div className="flex h-12 w-12 items-center justify-center rounded-full border-3 border-white bg-[#071B71] text-[#FFC043] shadow-lg">
              <MapPin size={24} weight="bold" />
            </div>
            <span className="mt-1.5 rounded-full border-2 border-[#071B71] bg-white px-2.5 py-0.5 text-[11px] font-extrabold text-[#071B71] shadow-xs">
              {addrDraft}
            </span>
          </div>
          <span className="absolute right-2.5 bottom-2.5 inline-flex items-center gap-1 rounded-xl border-2 border-[#C7D4F5] bg-white/95 px-2 py-1 text-[11px] font-extrabold text-[#071B71]">
            <Crosshair size={14} weight="bold" />
            Roof locked
          </span>
        </div>

        <p className="mt-2.5 flex items-center gap-1.5 text-xs font-semibold text-[#586A9C]">
          <Check size={14} weight="bold" className="text-[#16A34A]" />
          Closing immediately runs background lookup & populates Site & Solar items.
        </p>
      </div>
    </ReviewSheet>
  );
};
