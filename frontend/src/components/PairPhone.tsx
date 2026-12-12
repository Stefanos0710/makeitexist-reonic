import { useCallback, useEffect, useRef, useState } from "react";
import { CaretDown, LinkSimple, QrCode } from "@phosphor-icons/react";
import { QRCodeSVG } from "qrcode.react";
import { Button, ReviewSheet } from "../design-system";

type PairState = { networks: { name: string; address: string; usb: boolean }[] } & (
  { state: "idle" | "connected" } | { state: "waiting"; address: string; url: string }
);

export function PairPhone() {
  const [open, setOpen] = useState(false);
  const [pair, setPair] = useState<PairState>({ state: "idle", networks: [] });
  const [loading, setLoading] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState("");
  const activeRequest = useRef<AbortController | null>(null);

  const update = useCallback(async (method: "GET" | "POST" | "DELETE", address?: string) => {
    if (method === "GET" && activeRequest.current) return;
    activeRequest.current?.abort();
    const request = new AbortController();
    activeRequest.current = request;
    if (method !== "GET") {
      setLoading(true);
      setError("");
      setCopied(false);
    }
    try {
      const params = new URLSearchParams();
      if (method === "POST") params.set("visit", location.hash);
      if (address) params.set("address", address);
      const response = await fetch(`/__phone_pair?${params}`, { method, cache: "no-store", signal: request.signal });
      if (!response.headers.get("content-type")?.includes("application/json")) {
        throw new Error("Pairing is available when the app is served by the local Vite server.");
      }
      const body = await response.json();
      if (!response.ok) throw new Error(body.message || "Could not update pairing.");
      setPair(body);
    } catch (reason) {
      if (method !== "GET" && !request.signal.aborted) {
        setError(reason instanceof Error ? reason.message : "Could not update pairing.");
      }
    } finally {
      if (activeRequest.current === request) {
        activeRequest.current = null;
        if (method !== "GET") setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    const poll = window.setInterval(() => void update("GET"), 1500);
    return () => window.clearInterval(poll);
  }, [open, update]);

  async function copyLink(url: string) {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setError("");
    } catch {
      setError("Select the pairing link to copy it.");
    }
  }

  const usingUsb = pair.state === "waiting" && pair.networks.some((network) => network.address === pair.address && network.usb);

  return (
    <>
      <Button className="phone-pair-trigger size-11 border-transparent! bg-transparent! p-0!" size="sm" variant="ghost"
        aria-label="Pair phone" title="Pair phone" aria-haspopup="dialog" onClick={() => {
          setOpen(true);
          void update("POST");
        }}>
        <span className="phone-pair-icon" aria-hidden="true"><QrCode size={17} /></span>
      </Button>
      <ReviewSheet open={open} compact title="Pair phone" onCompactToToast={() => setOpen(false)}>
        {error && <p role="alert" className="text-sm text-red-deep">{error}</p>}
        {pair.state !== "connected" && (
          <details className="group rounded-control border border-line bg-well px-3 text-sm text-muted">
            <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 font-semibold text-ink [&::-webkit-details-marker]:hidden">
              Use a USB cable
              <CaretDown size={16} className="shrink-0 group-open:rotate-180" aria-hidden="true" />
            </summary>
            <div className="mb-3 space-y-2">
              <p><strong className="text-ink">iPhone</strong> · Connect a USB data cable, turn on Personal Hotspot, and tap Trust if asked. If Windows needs the USB driver, install Apple Devices or iTunes.</p>
              <p><strong className="text-ink">Android</strong> · Connect a USB data cable, then turn on USB tethering in your phone’s Hotspot &amp; tethering settings.</p>
              <p>Under Connection, choose USB tethering or the Ethernet adapter that appeared when you plugged in. Scan the QR code with the cable connected.</p>
            </div>
          </details>
        )}
        {pair.state === "connected" ? (
          <div className="space-y-2 pb-2">
            <p role="status" className="text-sm font-semibold text-green-deep">Phone connected</p>
            <p className="text-sm text-muted">The phone is using the same visits as this computer.</p>
            <Button size="sm" variant="outline" disabled={loading} onClick={() => void update("DELETE")}>Disconnect phone</Button>
          </div>
        ) : pair.state === "waiting" ? (
          <div className="grid justify-items-center gap-2 pb-2 text-center">
            <div className="grid w-full max-w-96 gap-1 text-left text-sm">
              <label htmlFor="phone-pair-connection" className="font-semibold">Connection</label>
              <select id="phone-pair-connection" value={pair.address} disabled={loading}
                onChange={(event) => void update("POST", event.target.value)}
                className="min-h-11 w-full rounded-control border border-line bg-paper px-2.5 text-sm font-normal">
                {pair.networks.map(({ address, name, usb }) => (
                  <option value={address} key={address}>{usb ? `USB tethering · ${name}` : name} — {address}</option>
                ))}
              </select>
            </div>
            <p className="text-sm text-muted">{usingUsb ? "Keep the USB cable connected, then scan with your phone’s camera."
              : "Connect to the same network, then scan with your phone’s camera."}</p>
            <QRCodeSVG value={pair.url} size={212} marginSize={4} level="M" className="max-w-full rounded-control border border-line" />
            <label className="sr-only" htmlFor="phone-pair-link">Pairing link</label>
            <input id="phone-pair-link" value={pair.url} readOnly onFocus={(event) => event.currentTarget.select()}
              className="min-h-11 w-full max-w-96 rounded-control border border-line bg-well px-3 text-sm" />
            <div className="flex flex-wrap justify-center gap-2">
              <Button size="sm" variant="secondary" leftIcon={<LinkSimple size={17} />}
                onClick={() => void copyLink(pair.url)}>{copied ? "Copied" : "Copy link"}</Button>
              <Button size="sm" variant="ghost" disabled={loading} onClick={() => void update("DELETE")}>Cancel code</Button>
            </div>
            <p className="text-xs text-muted">The code works once and expires after 10 minutes.</p>
          </div>
        ) : (
          <div className="space-y-2 pb-2">
            {loading ? <p role="status" className="text-sm text-muted">Preparing QR code…</p>
              : <Button size="sm" onClick={() => void update("POST")}>Get a QR code</Button>}
          </div>
        )}
      </ReviewSheet>
    </>
  );
}
