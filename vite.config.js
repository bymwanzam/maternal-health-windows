import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// The app has its fonts inside (src/mobile/fonts.css): no web fonts to fetch.
const noWebFonts = { name: 'no-web-fonts', transformIndexHtml: html => html.replace(/\s*<link[^>]*fonts\.(googleapis|gstatic)\.com[^>]*>/g, '') }

// Always built with --mode desktop (npm run build): that switches on the offline engine in src/main.jsx.
export default defineConfig({
  plugins: [react(), noWebFonts],
  build: { outDir: 'desktop/www', chunkSizeWarningLimit: 1800 },
})
