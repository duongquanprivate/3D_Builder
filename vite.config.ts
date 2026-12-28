import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  // .env holds server-only API keys. Keep Vite from reading it or restarting when Settings saves it.
  envDir: 'vite-env',
  server: {
    port: 5173,
    proxy: {
      '/api': 'http://127.0.0.1:8787',
      '/uploads': 'http://127.0.0.1:8787',
      '/files': 'http://127.0.0.1:8787',
      '/library': 'http://127.0.0.1:8787',
      // Thumbnails and models of the object collections (collections/<id>/<object>/thumb.png, model.glb).
      '/collections': 'http://127.0.0.1:8787',
    },
  },
})
