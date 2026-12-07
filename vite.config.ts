import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  // Online (GitHub Pages) staat de app in een submap, bijv. /reizenanalyse/; lokaal gewoon in de hoofdmap
  base: process.env.BASE_PATH ?? '/',
  plugins: [react()],
  // De rekenworker gebruikt dynamische imports (spoornet), daarvoor is het ES-formaat nodig
  worker: { format: 'es' },
  server: {
    // Altijd dezelfde poort: je browser bewaart je gegevens per adres (localhost:5173).
    // Zou de app op een andere poort starten, dan lijkt je data "weg" (hij staat dan onder het oude adres).
    port: 5173,
    strictPort: true,
  },
  preview: { port: 4173, strictPort: true },
})
