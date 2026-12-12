import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import App from "./App";
import { PhonePreview } from "./PhonePreview";
import { phoneContentParam } from "./visitWindow";

const showPhone = !new URLSearchParams(location.search).has(phoneContentParam)
  && window.top === window && !matchMedia("(hover: none) and (pointer: coarse)").matches;

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    {showPhone ? <PhonePreview /> : <App />}
  </StrictMode>
);
