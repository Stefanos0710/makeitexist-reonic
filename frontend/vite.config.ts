import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { phonePairing } from "./phonePairing";

const API = process.env.API_TARGET || "http://127.0.0.1:8010";   // copilot API (uvicorn copilot.api.app:app)
const proxy = Object.fromEntries(
  ["/api", "/vendor/three", "/viewer3d.js", "/maps-viewer", "/map3d.html", "/maps"].map((path) => [
    path,
    { target: API, changeOrigin: true },
  ]),
);

export default defineConfig({
  plugins: [phonePairing(), react(), tailwindcss()],
  server: {
    port: 5174,
    host: "0.0.0.0",
    proxy,
  },
  preview: { host: "0.0.0.0", proxy },
});
