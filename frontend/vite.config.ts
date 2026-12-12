import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5174,
    host: "127.0.0.1",
    proxy: {
      "/api": { target: "http://127.0.0.1:8000", changeOrigin: true },
      "/viewer3d.js": { target: "http://127.0.0.1:8000", changeOrigin: true },
      "/maps-viewer": { target: "http://127.0.0.1:8000", changeOrigin: true },
      "/map3d.html": { target: "http://127.0.0.1:8000", changeOrigin: true },
      "/maps": { target: "http://127.0.0.1:8000", changeOrigin: true },
    },
  },
});
