import { useLayoutEffect, useRef } from "react";
import { PairPhone } from "./components/PairPhone";
import { phoneContentParam } from "./visitWindow";
import "./phone-preview.css";

export function PhonePreview() {
  const previewRef = useRef<HTMLDivElement>(null);
  const phoneRef = useRef<HTMLDivElement>(null);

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
      {canPair && <PairPhone />}
    </div>
  );
}
