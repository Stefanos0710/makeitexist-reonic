import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5174,
    host: "127.0.0.1",
    proxy: {
      // voice agent API (copilot/agents/voice/api.py): Mia, transcript analysis, house view + its static pages
      "/api/voice": { target: "http://127.0.0.1:8001", changeOrigin: true },
      "/app/static": { target: "http://127.0.0.1:8001", changeOrigin: true },
      "/api": {
        target: "http://127.0.0.1:8000",
        changeOrigin: true,
      },
      "/samples": {
        target: "http://127.0.0.1:8000",
        changeOrigin: true,
      },
    },
  },
});
