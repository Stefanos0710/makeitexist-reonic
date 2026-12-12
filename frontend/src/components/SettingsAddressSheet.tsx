import React, { useEffect, useId, useRef, useState } from "react";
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
  onPinAddress: (address: string) => Promise<void>;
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
  const [addrDraft, setAddrDraft] = useState(address);
  const [saving, setSaving] = useState<"contact" | "address" | null>(null);
  const [contactError, setContactError] = useState("");
  const [addressError, setAddressError] = useState("");
  const addressInput = useRef<HTMLTextAreaElement>(null);
  const compacted = useRef(false);
  const fieldId = useId();

  useEffect(() => {
    setNameDraft(customerName);
    setPhoneDraft(phone);
    setContactError("");
  }, [customerName, phone, open]);

  useEffect(() => {
    setAddrDraft(address);
    setAddressError("");
  }, [address]);

  const hasContactChanges = nameDraft.trim() !== customerName || phoneDraft.trim() !== phone;
  const normalizedAddress = addrDraft.trim().replace(/\s*\n\s*/g, " ");

  const compact = () => {
    compacted.current = true;
    onClose();
  };

  const cancel = () => {
    if (!saving) {
      setAddrDraft(address);
      setAddressError("");
    }
    compact();
  };

  const save = async (pin: boolean) => {
    if (saving) return;
    compacted.current = false;
    setSaving(pin ? "address" : "contact");
    setContactError("");
    if (pin) setAddressError("");

    try {
      if (hasContactChanges) {
        try {
          await onSaveMetadata({ name: nameDraft.trim() || customerName, phone: phoneDraft.trim() });
        } catch (err) {
          setContactError(err instanceof Error ? err.message : "Could not save customer information.");
          return;
        }
      }

      if (pin) {
        try {
          await onPinAddress(normalizedAddress);
        } catch (err) {
          setAddressError(err instanceof Error ? err.message : "Could not verify the address. Try again.");
          if (!compacted.current) addressInput.current?.focus();
          return;
        }
      }

      if (!compacted.current) onClose();
    } finally {
      setSaving(null);
    }
  };

  return (
    <ReviewSheet
      open={open}
      title="Customer & address"
      onCompactToToast={compact}
      footer={
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Button variant="outline" size="sm" onClick={cancel}>
            {saving ? "Close" : "Cancel"}
          </Button>
          <Button
            variant="primary"
            size="sm"
            disabled={Boolean(saving) || normalizedAddress.length < 3}
            leftIcon={<MapPin size={16} weight="regular" />}
            onClick={() => void save(true)}
          >
            {saving === "address" ? "Checking address…" : "Pin & analyze"}
          </Button>
        </div>
      }
    >
      {contactError && <p role="alert" className="wrap-anywhere text-sm text-red">{contactError}</p>}
      {/* Metadata */}
      <div className="rounded-2xl border border-line bg-white p-3">
        <p className="mb-2 text-sm font-semibold text-ink">
          Customer Info
        </p>
        <div className="grid grid-cols-1 gap-2.5 min-[420px]:grid-cols-2">
          <div className="min-w-0">
            <label htmlFor={`${fieldId}-name`} className="mb-1 block text-xs font-bold text-muted">Family name</label>
            <input
              id={`${fieldId}-name`}
              autoComplete="family-name"
              value={nameDraft}
              readOnly={Boolean(saving)}
              onChange={(e) => setNameDraft(e.target.value)}
              className="h-11 w-full rounded-xl border border-line bg-canvas px-2.5 text-base font-semibold text-ink outline-none focus:border-action"
            />
          </div>
          <div className="min-w-0">
            <label htmlFor={`${fieldId}-phone`} className="mb-1 block text-xs font-bold text-muted">Phone (optional)</label>
            <input
              id={`${fieldId}-phone`}
              value={phoneDraft}
              readOnly={Boolean(saving)}
              type="tel"
              autoComplete="tel"
              onChange={(e) => setPhoneDraft(e.target.value)}
              className="h-11 w-full rounded-xl border border-line bg-canvas px-2.5 text-base font-semibold text-ink outline-none focus:border-action"
            />
          </div>
        </div>
        <Button size="sm" variant="outline" className="mt-3" disabled={Boolean(saving) || !hasContactChanges}
          onClick={() => void save(false)}>
          {saving === "contact" ? "Saving…" : "Save customer details"}
        </Button>
      </div>

      <div className="rounded-2xl border border-line bg-white p-3">
        <label htmlFor={`${fieldId}-address`} className="mb-2 block text-sm font-semibold text-ink">
          Building address
        </label>
        <textarea
          ref={addressInput}
          id={`${fieldId}-address`}
          value={addrDraft}
          readOnly={Boolean(saving)}
          autoComplete="street-address"
          aria-invalid={Boolean(addressError)}
          aria-describedby={addressError ? `${fieldId}-address-error` : undefined}
          rows={2}
          onChange={(e) => {
            setAddrDraft(e.target.value);
            setAddressError("");
          }}
          placeholder="Street, number, postcode and city"
          className="block w-full resize-y rounded-xl border border-line bg-white px-2.5 py-2 text-base font-semibold text-ink outline-none focus:border-action"
        />
        {addressError && (
          <p id={`${fieldId}-address-error`} role="alert" className="mt-2 text-sm text-red">
            {addressError}
          </p>
        )}
        {live && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="mt-2"
            disabled={Boolean(saving)}
            onClick={() => {
              setAddrDraft("Preysingstraße 64, 81667 München");
              setAddressError("");
            }}
          >
            Use demo: Preysingstraße 64
          </Button>
        )}
        <p className="mt-2 text-xs font-semibold text-muted">
          Roof, solar and monument findings appear in the review queue.
        </p>
      </div>
    </ReviewSheet>
  );
};
