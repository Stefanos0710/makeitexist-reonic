import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5174,
    host: "127.0.0.1",
    // site visit flow (#/visit) talks to the Project Store API: uvicorn copilot.api.app:app --port 8000
    proxy: { "/api": "http://127.0.0.1:8000" },
  },
});
