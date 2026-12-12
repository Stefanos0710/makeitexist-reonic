import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { apiPlugin } from './server/api.mjs'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), apiPlugin()],
})
