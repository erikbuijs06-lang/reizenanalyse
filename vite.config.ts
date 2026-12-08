import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { execSync } from 'node:child_process'

// Versie onderin de app: datum en tijd van bouwen plus de commit, zodat je ziet welke versie je hebt
const commit = (() => { try { return execSync('git rev-parse --short HEAD').toString().trim() } catch { return 'lokaal' } })()
const built = new Date().toLocaleString('nl-NL', { timeZone: 'Europe/Amsterdam', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })

// https://vite.dev/config/
export default defineConfig({
  // Online (GitHub Pages) staat de app in een submap, bijv. /reizenanalyse/; lokaal gewoon in de hoofdmap
  base: process.env.BASE_PATH ?? '/',
  plugins: [react()],
  define: { __APP_VERSION__: JSON.stringify(`${built} · ${commit}`) },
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
