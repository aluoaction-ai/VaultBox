import { defineConfig } from 'electron-vite'
import react from '@vitejs/plugin-react'
import tailwind from '@tailwindcss/vite'

export default defineConfig({
  main: {},
  preload: { build: { externalizeDeps: false } },
  renderer: { plugins: [react(), tailwind()] },
})
