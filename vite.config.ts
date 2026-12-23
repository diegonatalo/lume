import { resolve } from 'node:path'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

// The page of the app; Tauri puts out/ inside the executable (src-tauri/tauri.conf.json).
export default defineConfig({
  root: resolve(import.meta.dirname, 'src/renderer'),
  // keeps the output of the Rust side on the terminal
  clearScreen: false,
  server: { port: 5193, strictPort: true },
  build: {
    outDir: resolve(import.meta.dirname, 'out'),
    emptyOutDir: true,
    // WebView2 is always a current Chromium
    target: 'esnext'
  },
  plugins: [react(), tailwindcss()]
})
