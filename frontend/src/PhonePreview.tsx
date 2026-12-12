import { useLayoutEffect, useRef, useState } from "react";
import { CaretLeft, Palette } from "@phosphor-icons/react";
import { PairPhone } from "./components/PairPhone";
import { Button } from "./design-system";
import { DesignSystemShowcase } from "./design-system/DesignSystemShowcase";
import { phoneContentParam } from "./visitWindow";
import "./phone-preview.css";

export function PhonePreview() {
  const previewRef = useRef<HTMLDivElement>(null);
  const phoneRef = useRef<HTMLDivElement>(null);
  const kitDialogRef = useRef<HTMLDialogElement>(null);
  const [kitOpen, setKitOpen] = useState(false);

  useLayoutEffect(() => {
    const preview = previewRef.current;
    const phone = phoneRef.current;
    if (!preview || !phone) return;

    const observer = new ResizeObserver(([{ contentRect }]) => {
      const scale = Math.min(contentRect.width / phone.offsetWidth, contentRect.height / phone.offsetHeight);
      preview.style.setProperty("--phone-scale", String(scale));
    });
    observer.observe(preview);
    return () => observer.disconnect();
  }, []);

  const screenUrl = new URL(location.href);
  screenUrl.searchParams.set(phoneContentParam, "1");
  screenUrl.hash = "";
  const canPair = ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname);

  return (
    <div ref={previewRef} className="phone-preview">
      <div className="phone-preview-actions">
        <Button size="sm" variant="outline" aria-haspopup="dialog"
          leftIcon={<Palette size={17} aria-hidden="true" />} onClick={() => {
            kitDialogRef.current?.showModal();
            setKitOpen(true);
          }}>
          UI Kit
        </Button>
        {canPair && <PairPhone />}
      </div>
      <div ref={phoneRef} className="phone-shell">
        <span className="phone-antenna" aria-hidden="true" />
        <span className="phone-side-buttons" aria-hidden="true" />
        <div className="phone-display">
          <div className="phone-status" aria-hidden="true">
            <span className="phone-time">9:41</span>
            <span className="phone-island" />
            <span className="phone-indicators">
              <span className="phone-signal"><i /><i /><i /><i /></span>
              <span className="phone-wifi" />
              <span className="phone-battery" />
            </span>
          </div>
          <iframe
            className="phone-viewport"
            title="Site Visit Copilot"
            src={screenUrl.href}
            allow="camera 'self'; microphone 'self'; autoplay 'self'; clipboard-write 'self'"
          />
          <div className="phone-gesture-area" aria-hidden="true">
            <span />
          </div>
        </div>
      </div>
      <dialog ref={kitDialogRef} aria-label="UI Kit" onClose={() => setKitOpen(false)}
        className="fixed inset-0 m-0 h-dvh max-h-none w-full max-w-none overflow-y-auto bg-canvas p-0 text-ink">
        <header className="sticky top-0 z-30 border-b border-line bg-paper">
          <div className="mx-auto flex min-h-12 max-w-[var(--app-width)] items-center px-[var(--app-gutter)]">
            <Button size="sm" variant="ghost" leftIcon={<CaretLeft size={18} aria-hidden="true" />}
              onClick={() => kitDialogRef.current?.close()}>
              Back to app
            </Button>
          </div>
        </header>
        {kitOpen && <DesignSystemShowcase />}
      </dialog>
    </div>
  );
}
